import { describe, expect, it } from 'vitest';
import { PACK_CONFIG_MAP, PACK_CONFIGS } from '../data/packs';
import { calculateCardGoldValue, isCardSellable } from '../engine/pricing';

describe('V1.5.0 integer card pricing & 7-tier pack pricing', () => {
  it('sets exact integer pack prices: 10 / 15 / 25 / 40 / 60 / 80 / 100 G', () => {
    expect(PACK_CONFIG_MAP.white.priceGold).toBe(10);
    expect(PACK_CONFIG_MAP.green.priceGold).toBe(15);
    expect(PACK_CONFIG_MAP.blue.priceGold).toBe(25);
    expect(PACK_CONFIG_MAP.purple.priceGold).toBe(40);
    expect(PACK_CONFIG_MAP.gold.priceGold).toBe(60);
    expect(PACK_CONFIG_MAP.orange.priceGold).toBe(80);
    expect(PACK_CONFIG_MAP.prismatic.priceGold).toBe(100);
    expect(PACK_CONFIGS.map((c) => c.priceGold)).toEqual([10, 15, 25, 40, 60, 80, 100]);
  });

  it('produces strictly integer G values across all 6 rarities (F=0, D=1, C=1~3, B=7~14, A=17~34, S=80~160)', () => {
    expect(calculateCardGoldValue('F', 99)).toBe(0);
    expect(calculateCardGoldValue('D', 25)).toBe(1);
    expect(calculateCardGoldValue('D', 54)).toBe(1);
    expect(calculateCardGoldValue('C', 55)).toBe(1);
    expect(calculateCardGoldValue('C', 62)).toBe(2);
    expect(calculateCardGoldValue('C', 69)).toBe(3);
    expect(calculateCardGoldValue('B', 70)).toBe(7);
    expect(calculateCardGoldValue('B', 84)).toBe(14);
    expect(calculateCardGoldValue('A', 85)).toBe(17);
    expect(calculateCardGoldValue('A', 95)).toBe(34);
    expect(calculateCardGoldValue('S', 67)).toBe(80);
    expect(calculateCardGoldValue('S', 100)).toBe(160);

    expect(isCardSellable({ rarity: 'S' })).toBe(true);
    expect(isCardSellable({ rarity: 'F' })).toBe(true);
    expect(isCardSellable({ rarity: 'D' })).toBe(true);

    for (const rarity of ['F', 'D', 'C', 'B', 'A', 'S'] as const) {
      for (let score = 0; score <= 100; score += 1) {
        const val = calculateCardGoldValue(rarity, score);
        expect(Number.isInteger(val)).toBe(true);
        expect(val).toBeGreaterThanOrEqual(rarity === 'F' ? 0 : 1);
      }
    }
  });
});
