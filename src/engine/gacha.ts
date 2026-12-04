import { PACK_CONFIG_MAP } from '../data/packs';
import { templateToHumanCard } from '../services/celebrityLoader';
import { CelebrityTemplate, HumanCard, PackTier, Rarity } from '../types/card';
import { generateOrdinaryCard } from './ordinaryGenerator';
import { isCardSellable } from './pricing';
import { createCardUid, generateUniqueSerialNumber, pickRandom } from './randomUtils';

export const HARD_PITY_LIMIT = 1000;
export const SF_PROBABILITY_CAP = 0.01;
export const TEN_PULL_SIZE = 10;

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
  celebrities?: readonly CelebrityTemplate[];
  rng?: () => number;
  now?: number;
  usedSerials?: Set<string>;
}

export interface DrawSingleCardResult {
  card: HumanCard;
  nextPityCounter: number;
  triggeredPity: boolean;
}

export interface TenPullResult {
  cards: HumanCard[];
  nextPityCounter: number;
  totalXp: number;
  totalGold: number;
  pityTriggeredCount: number;
}

/**
 * 计算单抽六档概率分布：
 * - 以 Lv 1 绿色包作为 C=20% / B=5% / A=1% / S=0.15% / F=0.15% 基准；
 * - 随卡包档位与玩家等级平滑乘算提升 C/B/A 与 S/F；
 * - S 与 F 各自严格施加 Math.min(rate, 0.01) 钳制，永不超过 1%；
 * - 剩余全部归入 D，保证六档之和严格等于 1。
 */
export function computePullProbabilities(packTier: PackTier, level: number): RarityProbabilities {
  const cfg = PACK_CONFIG_MAP[packTier];
  const safeLevel = Math.max(1, Math.floor(level));
  const levelProgress = (safeLevel - 1) / 99;

  // S/F 乘数最高趋近 1.24x，既可让橘包在 Lv100+ 保持 < 1% 以区分炫彩包，又对低档包提供可感知成长
  const sfMultiplier = 1 + 0.22 * Math.min(1, levelProgress) + 0.02 * (1 - Math.exp(-Math.max(0, safeLevel - 100) / 50));
  const sRate = Math.min(SF_PROBABILITY_CAP, cfg.baseSRate * sfMultiplier);
  const fRate = Math.min(SF_PROBABILITY_CAP, cfg.baseFRate * sfMultiplier);

  const cbaMultiplier = 1 + 0.25 * (1 - Math.exp(-1.8 * levelProgress));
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

function resolveCelebrityTemplate(
  rarity: 'S' | 'F',
  celebrities: readonly CelebrityTemplate[],
  rng: () => number,
): CelebrityTemplate {
  const pool = celebrities.filter((item) => item.rarity === rarity);
  if (pool.length > 0) {
    return pickRandom(pool, rng);
  }
  return rarity === 'S' ? FALLBACK_CELEBRITY_S : FALLBACK_CELEBRITY_F;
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

export function drawSingleCard(input: DrawSingleCardInput): DrawSingleCardResult {
  const rng = input.rng ?? Math.random;
  const now = input.now ?? Date.now();
  const celebrities = input.celebrities ?? [];
  const safePity = Math.max(0, Math.floor(input.pityCounter));
  const probs = computePullProbabilities(input.packTier, input.level);

  let rarity: Rarity;
  let triggeredPity = false;

  // 进入本次抽取时若已累计 >= 999 次非 S/F（即本张为第 1000 抽），100% 强制触发硬保底
  if (safePity + 1 >= HARD_PITY_LIMIT) {
    triggeredPity = true;
    const sfTotal = probs.S + probs.F;
    const sShare = sfTotal > 0 ? probs.S / sfTotal : 0.5;
    rarity = rng() < sShare ? 'S' : 'F';
  } else {
    rarity = rollRarityFromDistribution(probs, rng);
  }

  let card: HumanCard;
  if (rarity === 'S' || rarity === 'F') {
    const template = resolveCelebrityTemplate(rarity, celebrities, rng);
    const serialNumber = generateUniqueSerialNumber(rng, input.usedSerials);
    const uid = createCardUid(`celeb-${template.id}`, rng, now);
    card = {
      ...templateToHumanCard(template, serialNumber, uid),
      obtainedAt: now,
    };
  } else {
    card = generateOrdinaryCard(rarity, {
      rng,
      now,
      usedSerials: input.usedSerials,
    });
  }

  const nextPityCounter = rarity === 'S' || rarity === 'F' ? 0 : safePity + 1;

  return {
    card,
    nextPityCounter,
    triggeredPity,
  };
}

export function openPackTenPull(input: DrawSingleCardInput): TenPullResult {
  const rng = input.rng ?? Math.random;
  const now = input.now ?? Date.now();
  let pityCounter = Math.max(0, Math.floor(input.pityCounter));
  const cards: HumanCard[] = [];
  let totalXp = 0;
  let totalGold = 0;
  let pityTriggeredCount = 0;

  for (let i = 0; i < TEN_PULL_SIZE; i += 1) {
    const draw = drawSingleCard({
      packTier: input.packTier,
      level: input.level,
      pityCounter,
      celebrities: input.celebrities,
      rng,
      now: now + i,
      usedSerials: input.usedSerials,
    });
    cards.push(draw.card);
    pityCounter = draw.nextPityCounter;
    totalXp += draw.card.xpValue;
    totalGold += isCardSellable(draw.card) ? draw.card.goldValue : 0;
    if (draw.triggeredPity) {
      pityTriggeredCount += 1;
    }
  }

  return {
    cards,
    nextPityCounter: pityCounter,
    totalXp,
    totalGold,
    pityTriggeredCount,
  };
}
