import { resolveCanonicalCelebrityId, templateToHumanCard } from '../services/celebrityLoader';
import { specialCardToHumanCard } from '../services/specialLoader';
import { CelebrityTemplate, HumanCard } from '../types/card';
import { SpecialCardRuntime } from '../types/specialCard';
import { generateOrdinaryCard } from './ordinaryGenerator';
import { createCardUid, generateUniqueSerialNumber, pickRandom } from './randomUtils';

export const SYNTHESIS_MIN_CARDS = 2;
export const SYNTHESIS_MAX_CARDS = 4;
export const SYNTHESIS_MAX_RATE = 0.8;
export const SYNTHESIS_MAX_COST = 1500;

const SYNTHESIS_COST_PROFILE: Readonly<
  Record<2 | 3 | 4, { base: number; swing: number }>
> = {
  2: { base: 250, swing: 150 },
  3: { base: 500, swing: 175 },
  4: { base: 1000, swing: 200 },
};

export type SynthesisRarity = 'S' | 'F';

/**
 * 各稀有度实际评分区间归一化边界：
 * - S 卡：[67, 100]（当前 cards-S.json 实测最低 67、最高 99，理论上限 100）
 * - F 卡：[0, 102]（当前 cards-F.json 实测最低 0、最高 102）
 * 低分精确贴近 20%/40%/60% 底线，高分最高精确不超过 80%。
 */
export const SYNTHESIS_SCORE_BANDS: Readonly<
  Record<SynthesisRarity, { min: number; max: number }>
> = {
  S: { min: 67, max: 100 },
  F: { min: 0, max: 102 },
};

export interface SynthesisValidationResult {
  valid: boolean;
  rarity: SynthesisRarity | null;
  reason?: string;
}

export interface ExecuteSynthesisInput {
  selectedCards: readonly HumanCard[];
  playerGold?: number;
  specialCards?: readonly SpecialCardRuntime[];
  celebrities?: readonly CelebrityTemplate[];
  discoveredSpecialIds?: ReadonlySet<string> | readonly string[];
  rng?: () => number;
  now?: number;
  usedSerials?: Set<string>;
}

export type ExecuteSynthesisResult =
  | {
      ok: false;
      error: string;
    }
  | {
      ok: true;
      succeeded: true;
      rarity: SynthesisRarity;
      consumedUids: string[];
      costGold: number;
      resultCard: HumanCard;
      rewardedType: 'new-special' | 'completed-fallback-d';
    }
  | {
      ok: true;
      succeeded: false;
      rarity: SynthesisRarity;
      consumedUids: string[];
      costGold: number;
    };

export function validateSynthesisSelection(
  cards: readonly HumanCard[],
): SynthesisValidationResult {
  if (cards.length < SYNTHESIS_MIN_CARDS || cards.length > SYNTHESIS_MAX_CARDS) {
    return {
      valid: false,
      rarity: null,
      reason: `请放入 ${SYNTHESIS_MIN_CARDS}~${SYNTHESIS_MAX_CARDS} 张同档「神」或「区」卡`,
    };
  }

  const seenUids = new Set<string>();
  let lockedRarity: SynthesisRarity | null = null;

  for (const card of cards) {
    if (seenUids.has(card.uid)) {
      return { valid: false, rarity: null, reason: '不能重复投入同一张卡牌' };
    }
    seenUids.add(card.uid);

    if (card.isLocked) {
      return { valid: false, rarity: null, reason: '已锁定的卡牌不可投入合成' };
    }
    if (card.rarity !== 'S' && card.rarity !== 'F') {
      return { valid: false, rarity: null, reason: '仅支持「神」或「区」级卡牌参与合成' };
    }
    if (lockedRarity === null) {
      lockedRarity = card.rarity;
    } else if (card.rarity !== lockedRarity) {
      return { valid: false, rarity: null, reason: '神卡与区卡不可混放合成' };
    }
  }

  return { valid: true, rarity: lockedRarity };
}

/**
 * 后台合成成功率计算（绝不在前端 UI 展示任何数字或百分比）：
 * - 投入 2 张底线 20%、3 张底线 40%、4 张底线 60%；
 * - 按各稀有度实际评分区间线性归一化附加 +0% ~ +20% 评分浮动；
 * - 严格钳制最终成功率不超过 80%。
 */
export function computeSynthesisSuccessRate(
  cards: readonly Pick<HumanCard, 'rarity' | 'totalScore'>[],
): number {
  const count = cards.length;
  if (count < SYNTHESIS_MIN_CARDS || count > SYNTHESIS_MAX_CARDS) {
    return 0;
  }
  const firstRarity: SynthesisRarity = cards[0]?.rarity === 'F' ? 'F' : 'S';
  const baseRate = count === 2 ? 0.2 : count === 3 ? 0.4 : 0.6;
  const avgScore =
    cards.reduce((sum, c) => sum + (Number.isFinite(c.totalScore) ? c.totalScore : 0), 0) /
    count;
  const band = SYNTHESIS_SCORE_BANDS[firstRarity];
  const span = Math.max(1, band.max - band.min);
  const normalized = Math.max(0, Math.min(1, (avgScore - band.min) / span));
  const scoreBonus = normalized * 0.2;
  return Math.min(SYNTHESIS_MAX_RATE, baseRate + scoreBonus);
}

/**
 * 合成手续费计算：
 * - 2 张基准 250G（±150G）、3 张基准 500G（±175G）、4 张基准 1000G（±200G）；
 * - 投入卡牌总评分越高，对应档位内的花费越高，严格上限 1500G。
 */
export function computeSynthesisCost(
  cards: readonly Pick<HumanCard, 'rarity' | 'totalScore'>[],
): number {
  const count = cards.length;
  if (count !== 2 && count !== 3 && count !== 4) {
    return 0;
  }
  const firstRarity: SynthesisRarity = cards[0]?.rarity === 'F' ? 'F' : 'S';
  const profile = SYNTHESIS_COST_PROFILE[count];
  const avgScore =
    cards.reduce((sum, c) => sum + (Number.isFinite(c.totalScore) ? c.totalScore : 0), 0) /
    count;
  const band = SYNTHESIS_SCORE_BANDS[firstRarity];
  const span = Math.max(1, band.max - band.min);
  const normalized = Math.max(0, Math.min(1, (avgScore - band.min) / span));
  const rawCost = profile.base + (normalized - 0.5) * 2 * profile.swing;
  return Math.max(0, Math.min(SYNTHESIS_MAX_COST, Math.round(rawCost)));
}

export function executeSynthesis(input: ExecuteSynthesisInput): ExecuteSynthesisResult {
  const rng = input.rng ?? Math.random;
  const now = input.now ?? Date.now();
  const validation = validateSynthesisSelection(input.selectedCards);
  if (!validation.valid || !validation.rarity) {
    return {
      ok: false,
      error: validation.reason ?? '合成卡牌选择不合法',
    };
  }

  const rarity = validation.rarity;
  const costGold = computeSynthesisCost(input.selectedCards);
  if (typeof input.playerGold === 'number' && input.playerGold < costGold) {
    const shortfall = costGold - Math.max(0, input.playerGold);
    return {
      ok: false,
      error: `金币不足，还差 ${shortfall} G`,
    };
  }

  const consumedUids = input.selectedCards.map((c) => c.uid);
  const successRate = computeSynthesisSuccessRate(input.selectedCards);

  if (rng() >= successRate) {
    return {
      ok: true,
      succeeded: false,
      rarity,
      consumedUids,
      costGold,
    };
  }

  const discoveredSet = new Set<string>(input.discoveredSpecialIds ?? []);
  const activeSpecials = (input.specialCards ?? []).filter(
    (c) => c.rarity === rarity && c.drawable !== false,
  );

  if (activeSpecials.length > 0) {
    const undiscovered = activeSpecials.filter((c) => !discoveredSet.has(c.id));
    if (undiscovered.length > 0) {
      const picked = pickRandom(undiscovered, rng);
      const serialNumber = generateUniqueSerialNumber(rng, input.usedSerials);
      const uid = createCardUid(`synth-${picked.id}`, rng, now);
      const card = {
        ...specialCardToHumanCard(picked, {
          serialNumber,
          uid,
          quality: 'full',
          rng,
          obtainedAt: now,
        }),
        isNew: true,
      };
      return {
        ok: true,
        succeeded: true,
        rarity,
        consumedUids,
        costGold,
        resultCard: card,
        rewardedType: 'new-special',
      };
    }

    // 全图鉴彩蛋：对应稀有度可抽取特殊卡已 100% 集齐 -> 产出 1 张全新故事驱动普通 D 卡
    const fallbackD = generateOrdinaryCard('D', {
      rng,
      now,
      usedSerials: input.usedSerials,
    });
    return {
      ok: true,
      succeeded: true,
      rarity,
      consumedUids,
      costGold,
      resultCard: fallbackD,
      rewardedType: 'completed-fallback-d',
    };
  }

  // 未加载外置分片时兜底使用 legacy celebrities
  const legacyPool = (input.celebrities ?? []).filter((c) => c.rarity === rarity);
  const undiscoveredLegacy = legacyPool.filter(
    (c) => !discoveredSet.has(resolveCanonicalCelebrityId(c.id, input.celebrities ?? [])),
  );
  if (undiscoveredLegacy.length > 0) {
    const picked = pickRandom(undiscoveredLegacy, rng);
    const serialNumber = generateUniqueSerialNumber(rng, input.usedSerials);
    const uid = createCardUid(`synth-${picked.id}`, rng, now);
    const card: HumanCard = {
      ...templateToHumanCard(picked, serialNumber, uid),
      obtainedAt: now,
      isNew: true,
    };
    return {
      ok: true,
      succeeded: true,
      rarity,
      consumedUids,
      costGold,
      resultCard: card,
      rewardedType: 'new-special',
    };
  }

  const fallbackD = generateOrdinaryCard('D', {
    rng,
    now,
    usedSerials: input.usedSerials,
  });
  return {
    ok: true,
    succeeded: true,
    rarity,
    consumedUids,
    costGold,
    resultCard: fallbackD,
    rewardedType: 'completed-fallback-d',
  };
}
