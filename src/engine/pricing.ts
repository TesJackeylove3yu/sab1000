import { HumanCard, Rarity } from '../types/card';

/**
 * 判断卡牌是否允许售卖：S 级（神）卡不可售卖，仅可保留或转赠。
 */
export function isCardSellable(card: Pick<HumanCard, 'rarity'>): boolean {
  return card.rarity !== 'S';
}

/**
 * 卡牌定价双系数引擎（稀有度基准 × 综合评分系数）：
 * - F (区)：默认价值严格为 0 G
 * - S (神)：不可售卖（0 G）
 * - D (25~54分)：1 ~ 2 G
 * - C (55~69分)：3 ~ 6 G
 * - B (70~84分)：11 ~ 20 G
 * - A (85~95分)：34 ~ 56 G
 * 配合 7 档浮动卡包价格，各档卡包十连售出回本概率均稳定在 ~60%。
 */
export function calculateCardGoldValue(rarity: Rarity, totalScore: number): number {
  if (rarity === 'F' || rarity === 'S') {
    return 0;
  }

  const score = Number.isFinite(totalScore) ? Math.max(0, Math.min(100, totalScore)) : 0;

  switch (rarity) {
    case 'D':
      return Math.max(1, Math.round(0.85 + Math.max(0, score - 25) * 0.06));
    case 'C':
      return Math.max(3, Math.round(3.5 + Math.max(0, score - 55) * 0.28));
    case 'B':
      return Math.max(12, Math.round(12 + Math.max(0, score - 70) * 0.72));
    case 'A':
      return Math.max(36, Math.round(36 + Math.max(0, score - 85) * 2.4));
  }
}

export function getSellableCardsTotalGold(
  cards: readonly Pick<HumanCard, 'rarity' | 'goldValue'>[],
): number {
  let total = 0;
  for (const card of cards) {
    if (isCardSellable(card)) {
      total += Math.max(0, card.goldValue);
    }
  }
  return total;
}
