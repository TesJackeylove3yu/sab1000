import { HumanCard, Rarity } from '../types/card';

/**
 * 判断卡牌是否允许售卖：V1.4 起全稀有度（含 S 级）均允许售卖。
 */
export function isCardSellable(_card: Pick<HumanCard, 'rarity'>): boolean {
  return true;
}

/**
 * V1.5.0 六档卡牌全整数售价引擎（严禁小数 G）：
 * - F (区)：默认严格为 0 G（除非 special customGold 指定）
 * - D (NPC)：固定 1 G（绝不出现 0 G 或小数，杜绝白包死档）
 * - C (人上人)：基准 2 G，按 totalScore [55, 69] 整数浮动 1 ~ 3 G
 * - B (顶级)：基准 10 G，按 totalScore [70, 84] 整数浮动 7 ~ 14 G
 * - A (超人)：基准 24 G，按 totalScore [85, 95] 整数浮动 17 ~ 34 G
 * - S (神)：基准 114 G，按 totalScore [67, 100] 线性映射 0.7x ~ 1.4x（80 ~ 160 G 整数）
 */
export function calculateCardGoldValue(rarity: Rarity, totalScore: number): number {
  if (rarity === 'F') {
    return 0;
  }
  if (rarity === 'D') {
    return 1;
  }

  const score = Number.isFinite(totalScore) ? Math.max(0, Math.min(100, totalScore)) : 0;

  switch (rarity) {
    case 'S': {
      const norm = Math.max(0, Math.min(1, (score - 67) / (100 - 67)));
      return Math.round(114 * (0.7 + 0.7 * norm));
    }
    case 'C': {
      const norm = Math.max(0, Math.min(1, (score - 55) / (69 - 55)));
      return Math.min(3, Math.max(1, Math.round(1 + norm * 2)));
    }
    case 'B': {
      const norm = Math.max(0, Math.min(1, (score - 70) / (84 - 70)));
      return Math.min(14, Math.max(7, Math.round(7 + norm * 7)));
    }
    case 'A': {
      const norm = Math.max(0, Math.min(1, (score - 85) / (95 - 85)));
      return Math.min(34, Math.max(17, Math.round(17 + norm * 17)));
    }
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
