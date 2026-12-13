import { PACK_CONFIG_MAP } from '../data/packs';
import { templateToHumanCard } from '../services/celebrityLoader';
import { specialCardToHumanCard } from '../services/specialLoader';
import { CelebrityTemplate, HumanCard, PackTier, Rarity } from '../types/card';
import { SpecialCardRuntime, SpecialRarity } from '../types/specialCard';
import { generateOrdinaryCard } from './ordinaryGenerator';
import { isCardSellable } from './pricing';
import { createCardUid, generateUniqueSerialNumber, pickRandom } from './randomUtils';

export const HARD_PITY_LIMIT = 1000;
export const SF_PROBABILITY_CAP = 0.01;
export const TEN_PULL_SIZE = 10;
export const ANTI_DUP_ATTEMPT_THRESHOLD = 4;
export const ANTI_DUP_HARD_THRESHOLD = 10;
export const ANTI_DUP_NEW_RATES = [0.2, 0.32, 0.45, 0.58, 0.72, 0.86] as const;

const FALLBACK_CELEBRITY_S: CelebrityTemplate = {
  id: 'isaac-newton',
  rarity: 'S',
  name: '艾萨克·牛顿',
  originalName: 'Isaac Newton',
  gender: '男',
  era: '近代',
  civilization: '英国',
  occupation: '物理学家',
  shortBio: '用微积分与万有引力重写宇宙法则的人',
  domainName: '物理学',
  domainRank: 1,
  birthDate: '1643年1月',
  deathDate: '1727年3月',
  ageDisplay: '44岁',
  remainingLifespan: '剩余40年',
  stats: { physique: 68, intellect: 100, appearance: 64, wealth: 78, fame: 100, luck: 74 },
  talents: [
    { name: '万有引力', grade: 'S' },
    { name: '微积分奠基', grade: 'S' },
    { name: '经典力学', grade: 'A' },
    { name: '光学先驱', grade: 'A' },
  ],
  totalScore: 99,
  customXp: 600,
  customGold: 0,
};

const FALLBACK_CELEBRITY_F: CelebrityTemplate = {
  id: 'ea-nasir',
  rarity: 'F',
  name: '埃阿·纳西尔',
  originalName: 'Ea-nāṣir',
  gender: '男',
  era: '上古',
  civilization: '乌尔城邦',
  occupation: '铜锭商人',
  shortBio: '人类史上首位被泥板差评千年的奸商',
  birthDate: '公元前1780年',
  deathDate: '公元前1725年',
  ageDisplay: '40岁',
  remainingLifespan: '剩余15年',
  stats: { physique: 46, intellect: 54, appearance: 38, wealth: 62, fame: 82, luck: 41 },
  talents: [
    { name: '以次充好', grade: 'F' },
    { name: '差评收藏', grade: 'B' },
    { name: '拖延敷衍', grade: 'F' },
  ],
  totalScore: 14,
  customXp: 320,
  customGold: 0,
};

export type RarityProbabilities = Readonly<Record<Rarity, number>>;

export interface DrawSingleCardInput {
  packTier: PackTier;
  level: number;
  pityCounter: number;
  pityNewSCounter?: number;
  specialDupStreak?: number;
  discoveredSpecialIds?: ReadonlySet<string> | readonly string[];
  celebrities?: readonly CelebrityTemplate[];
  specialCards?: readonly SpecialCardRuntime[];
  rng?: () => number;
  now?: number;
  usedSerials?: Set<string>;
}

export interface DrawSingleCardResult {
  card: HumanCard;
  nextPityCounter: number;
  nextPityNewSCounter: number;
  nextSpecialDupStreak: number;
  isNewSpecial: boolean;
  triggeredPity: boolean;
}

export interface TenPullResult {
  cards: HumanCard[];
  nextPityCounter: number;
  nextPityNewSCounter: number;
  nextSpecialDupStreak: number;
  totalXp: number;
  totalGold: number;
  pityTriggeredCount: number;
}

/**
 * V1.5.0 严格「一级一算」单抽六档概率分布：
 * - 保留 7 档卡包大体爆率分布锚点，取消 20 级跳变，全部等级 L >= 1 逐级连续平滑微升；
 * - S 与 F 各自严格施加 Math.min(rate, 0.01) 硬上限，绝不超过 1.00%；
 * - 随等级每升 1 级，轻微从 D 权重平滑转移至 C/B/A，总概率恒为 1。
 */
export function computePullProbabilities(packTier: PackTier, level: number): RarityProbabilities {
  const cfg = PACK_CONFIG_MAP[packTier];
  const safeLevel = Math.max(1, Math.floor(level));
  const lvOffset = safeLevel - 1;

  // 逐级连续平滑递增，即使在 80~150 级区间内也无平台停滞，并严格封顶 1.00%
  const sfMultiplier =
    1 +
    0.22 * (1 - Math.exp(-lvOffset / 85)) +
    0.04 * (1 - Math.exp(-lvOffset / 220));
  const sRate = Math.min(SF_PROBABILITY_CAP, cfg.baseSRate * sfMultiplier);
  const fRate = Math.min(SF_PROBABILITY_CAP, cfg.baseFRate * sfMultiplier);

  const cbaMultiplier =
    1 +
    0.25 * (1 - Math.exp(-lvOffset / 65)) +
    0.03 * (1 - Math.exp(-lvOffset / 220));
  let aRate = cfg.baseARate * cbaMultiplier;
  let bRate = cfg.baseBRate * cbaMultiplier;
  let cRate = cfg.baseCRate * cbaMultiplier;

  const maxNonSFBudget = 1 - sRate - fRate;
  const cbaSum = aRate + bRate + cRate;
  if (cbaSum > maxNonSFBudget && cbaSum > 0) {
    const scale = maxNonSFBudget / cbaSum;
    aRate *= scale;
    bRate *= scale;
    cRate *= scale;
  }

  const dRate = Math.max(0, 1 - (sRate + fRate + aRate + bRate + cRate));

  return {
    S: sRate,
    F: fRate,
    A: aRate,
    B: bRate,
    C: cRate,
    D: dRate,
  };
}

const specialDrawablePoolCache = new WeakMap<
  readonly SpecialCardRuntime[],
  Map<SpecialRarity, SpecialCardRuntime[]>
>();

function getDrawableSpecialPool(
  specialCards: readonly SpecialCardRuntime[] | undefined,
  rarity: SpecialRarity,
): SpecialCardRuntime[] {
  if (!specialCards || specialCards.length === 0) {
    return [];
  }
  let byRarity = specialDrawablePoolCache.get(specialCards);
  if (!byRarity) {
    byRarity = new Map<SpecialRarity, SpecialCardRuntime[]>();
    for (const r of ['S', 'A', 'B', 'C', 'D', 'F'] as const) {
      byRarity.set(r, []);
    }
    for (const card of specialCards) {
      if (card.drawable !== false) {
        byRarity.get(card.rarity)?.push(card);
      }
    }
    specialDrawablePoolCache.set(specialCards, byRarity);
  }
  return byRarity.get(rarity) ?? [];
}

const legacyCelebrityPoolCache = new WeakMap<
  readonly CelebrityTemplate[],
  { S: CelebrityTemplate[]; F: CelebrityTemplate[] }
>();

function getLegacyCelebrityPool(
  celebrities: readonly CelebrityTemplate[],
  rarity: 'S' | 'F',
): CelebrityTemplate[] {
  let entry = legacyCelebrityPoolCache.get(celebrities);
  if (!entry) {
    entry = { S: [], F: [] };
    for (const c of celebrities) {
      if (c.rarity === 'S') entry.S.push(c);
      else if (c.rarity === 'F') entry.F.push(c);
    }
    legacyCelebrityPoolCache.set(celebrities, entry);
  }
  return entry[rarity];
}

function toDiscoveredSet(
  input?: ReadonlySet<string> | readonly string[],
): Set<string> {
  if (!input) return new Set<string>();
  return new Set<string>(input);
}

function pickFromAntiDupPool<T extends { id: string }>(
  pool: readonly T[],
  discoveredSet: ReadonlySet<string>,
  streak: number,
  rng: () => number,
  isHardPity: boolean,
): { chosen: T; isNew: boolean } {
  const undiscovered: T[] = [];
  const discovered: T[] = [];
  for (let i = 0; i < pool.length; i += 1) {
    const item = pool[i]!;
    if (discoveredSet.has(item.id)) {
      discovered.push(item);
    } else {
      undiscovered.push(item);
    }
  }

  if (isHardPity) {
    if (undiscovered.length > 0) {
      return { chosen: pickRandom(undiscovered, rng), isNew: true };
    }
    const chosen = pickRandom(pool, rng);
    return { chosen, isNew: !discoveredSet.has(chosen.id) };
  }

  if (undiscovered.length === 0) {
    const chosen = pickRandom(pool, rng);
    return { chosen, isNew: false };
  }

  const attempt = streak + 1;
  if (attempt >= ANTI_DUP_HARD_THRESHOLD) {
    return { chosen: pickRandom(undiscovered, rng), isNew: true };
  }

  if (attempt >= ANTI_DUP_ATTEMPT_THRESHOLD) {
    const curveRate =
      ANTI_DUP_NEW_RATES[
        Math.min(ANTI_DUP_NEW_RATES.length - 1, attempt - ANTI_DUP_ATTEMPT_THRESHOLD)
      ]!;
    const naturalRate = undiscovered.length / pool.length;
    const targetNewRate = Math.max(curveRate, naturalRate);
    if (discovered.length === 0 || rng() < targetNewRate) {
      return { chosen: pickRandom(undiscovered, rng), isNew: true };
    }
    return { chosen: pickRandom(discovered, rng), isNew: false };
  }

  const chosen = pickRandom(pool, rng);
  return { chosen, isNew: !discoveredSet.has(chosen.id) };
}

function resolveSpecialCardWithAntiDup(
  rarity: SpecialRarity,
  specialCards: readonly SpecialCardRuntime[] | undefined,
  celebrities: readonly CelebrityTemplate[],
  discoveredSet: ReadonlySet<string>,
  streak: number,
  rng: () => number,
  now: number,
  usedSerials: Set<string> | undefined,
  isHardPity: boolean,
): { card: HumanCard; isNew: boolean } {
  const activePool = getDrawableSpecialPool(specialCards, rarity);
  if (activePool.length > 0) {
    const { chosen, isNew } = pickFromAntiDupPool(
      activePool,
      discoveredSet,
      streak,
      rng,
      isHardPity,
    );
    const serialNumber = generateUniqueSerialNumber(rng, usedSerials);
    const uid = createCardUid(`special-${chosen.id}`, rng, now);
    return {
      card: specialCardToHumanCard(chosen, {
        serialNumber,
        uid,
        quality: 'full',
        rng,
        obtainedAt: now,
      }),
      isNew,
    };
  }

  const fallbackRarity: 'S' | 'F' = rarity === 'F' ? 'F' : 'S';
  const legacyPool = getLegacyCelebrityPool(celebrities, fallbackRarity);
  const poolToUse: readonly CelebrityTemplate[] =
    legacyPool.length > 0
      ? legacyPool
      : [fallbackRarity === 'S' ? FALLBACK_CELEBRITY_S : FALLBACK_CELEBRITY_F];
  const { chosen, isNew } = pickFromAntiDupPool(
    poolToUse,
    discoveredSet,
    streak,
    rng,
    isHardPity,
  );
  const serialNumber = generateUniqueSerialNumber(rng, usedSerials);
  const uid = createCardUid(`celeb-${chosen.id}`, rng, now);
  return {
    card: {
      ...templateToHumanCard(chosen, serialNumber, uid),
      obtainedAt: now,
    },
    isNew,
  };
}

function rollRarityFromDistribution(probs: RarityProbabilities, rng: () => number): Rarity {
  const roll = rng();
  let acc = probs.S;
  if (roll < acc) return 'S';
  acc += probs.F;
  if (roll < acc) return 'F';
  acc += probs.A;
  if (roll < acc) return 'A';
  acc += probs.B;
  if (roll < acc) return 'B';
  acc += probs.C;
  if (roll < acc) return 'C';
  return 'D';
}

function drawSingleCardInternal(
  input: DrawSingleCardInput,
  discoveredSet: Set<string>,
  mutateDiscovered: boolean,
): DrawSingleCardResult {
  const rng = input.rng ?? Math.random;
  const now = input.now ?? Date.now();
  const celebrities = input.celebrities ?? [];
  const safePity = Math.max(0, Math.floor(input.pityNewSCounter ?? input.pityCounter));
  const safeStreak = Math.max(0, Math.floor(input.specialDupStreak ?? 0));
  const probs = computePullProbabilities(input.packTier, input.level);

  // 1000 抽硬保底：必出全新 S 卡（全 S 集齐则降级为随机可抽 S 卡），重置双保底计数
  if (safePity + 1 >= HARD_PITY_LIMIT) {
    const resolved = resolveSpecialCardWithAntiDup(
      'S',
      input.specialCards,
      celebrities,
      discoveredSet,
      safeStreak,
      rng,
      now,
      input.usedSerials,
      true,
    );
    if (mutateDiscovered && resolved.card.templateId) {
      discoveredSet.add(resolved.card.templateId);
    }
    return {
      card: resolved.card,
      nextPityCounter: 0,
      nextPityNewSCounter: 0,
      nextSpecialDupStreak: 0,
      isNewSpecial: resolved.isNew,
      triggeredPity: true,
    };
  }

  const rarity = rollRarityFromDistribution(probs, rng);

  // 基础稀有度为 S / F：直接出对应稀有度特殊卡，适用 4~10 次防重复递增保底
  if (rarity === 'S' || rarity === 'F') {
    const resolved = resolveSpecialCardWithAntiDup(
      rarity,
      input.specialCards,
      celebrities,
      discoveredSet,
      safeStreak,
      rng,
      now,
      input.usedSerials,
      false,
    );
    if (mutateDiscovered && resolved.card.templateId) {
      discoveredSet.add(resolved.card.templateId);
    }
    const nextPityNewS = rarity === 'S' && resolved.isNew ? 0 : safePity + 1;
    const nextStreak = resolved.isNew ? 0 : safeStreak + 1;
    return {
      card: resolved.card,
      nextPityCounter: nextPityNewS,
      nextPityNewSCounter: nextPityNewS,
      nextSpecialDupStreak: nextStreak,
      isNewSpecial: resolved.isNew,
      triggeredPity: false,
    };
  }

  // 基础稀有度为 A / B / C / D：若该档位存在可抽特殊卡，按当前 S 卡概率 pS 进行二次判定
  const subSpecialPool = getDrawableSpecialPool(input.specialCards, rarity);
  if (subSpecialPool.length > 0 && rng() < probs.S) {
    const resolved = resolveSpecialCardWithAntiDup(
      rarity,
      input.specialCards,
      celebrities,
      discoveredSet,
      safeStreak,
      rng,
      now,
      input.usedSerials,
      false,
    );
    if (mutateDiscovered && resolved.card.templateId) {
      discoveredSet.add(resolved.card.templateId);
    }
    const nextStreak = resolved.isNew ? 0 : safeStreak + 1;
    return {
      card: resolved.card,
      nextPityCounter: safePity + 1,
      nextPityNewSCounter: safePity + 1,
      nextSpecialDupStreak: nextStreak,
      isNewSpecial: resolved.isNew,
      triggeredPity: false,
    };
  }

  // 常规普通卡
  const ordinaryCard = generateOrdinaryCard(rarity, {
    rng,
    now,
    usedSerials: input.usedSerials,
  });
  return {
    card: ordinaryCard,
    nextPityCounter: safePity + 1,
    nextPityNewSCounter: safePity + 1,
    nextSpecialDupStreak: safeStreak,
    isNewSpecial: false,
    triggeredPity: false,
  };
}

export function drawSingleCard(input: DrawSingleCardInput): DrawSingleCardResult {
  const discoveredSet = toDiscoveredSet(input.discoveredSpecialIds);
  return drawSingleCardInternal(input, discoveredSet, false);
}

export function openPackTenPull(input: DrawSingleCardInput): TenPullResult {
  const rng = input.rng ?? Math.random;
  const now = input.now ?? Date.now();
  let pityNewSCounter = Math.max(0, Math.floor(input.pityNewSCounter ?? input.pityCounter));
  let specialDupStreak = Math.max(0, Math.floor(input.specialDupStreak ?? 0));
  const discoveredSet = toDiscoveredSet(input.discoveredSpecialIds);

  const cards: HumanCard[] = [];
  let totalXp = 0;
  let totalGold = 0;
  let pityTriggeredCount = 0;

  for (let i = 0; i < TEN_PULL_SIZE; i += 1) {
    const draw = drawSingleCardInternal(
      {
        packTier: input.packTier,
        level: input.level,
        pityCounter: pityNewSCounter,
        pityNewSCounter,
        specialDupStreak,
        celebrities: input.celebrities,
        specialCards: input.specialCards,
        rng,
        now: now + i,
        usedSerials: input.usedSerials,
      },
      discoveredSet,
      true,
    );
    cards.push(draw.card);
    pityNewSCounter = draw.nextPityNewSCounter;
    specialDupStreak = draw.nextSpecialDupStreak;
    totalXp += draw.card.xpValue;
    totalGold += isCardSellable(draw.card) ? draw.card.goldValue : 0;
    if (draw.triggeredPity) {
      pityTriggeredCount += 1;
    }
  }

  return {
    cards,
    nextPityCounter: pityNewSCounter,
    nextPityNewSCounter: pityNewSCounter,
    nextSpecialDupStreak: specialDupStreak,
    totalXp,
    totalGold,
    pityTriggeredCount,
  };
}
