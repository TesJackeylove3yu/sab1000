import { describe, expect, it } from 'vitest';
import { PACK_CONFIGS } from '../data/packs';
import { openPackTenPull } from '../engine/gacha';
import { calculateCardGoldValue, isCardSellable } from '../engine/pricing';
import { rollShopPackPrice } from '../engine/shop';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('card pricing & ~60% pack cost recovery economy', () => {
  it('sets F default value to 0, prices S in 47~94G (67G base), and scales D/C/B/A strictly by rarity & score', () => {
    expect(calculateCardGoldValue('F', 99)).toBe(0);
    expect(calculateCardGoldValue('S', 67)).toBe(47);
    expect(calculateCardGoldValue('S', 100)).toBe(94);
    expect(isCardSellable({ rarity: 'S' })).toBe(true);
    expect(isCardSellable({ rarity: 'F' })).toBe(true);
    expect(isCardSellable({ rarity: 'D' })).toBe(true);

    const dLow = calculateCardGoldValue('D', 25);
    const dHigh = calculateCardGoldValue('D', 54);
    const cLow = calculateCardGoldValue('C', 55);
    const cHigh = calculateCardGoldValue('C', 69);
    const bLow = calculateCardGoldValue('B', 70);
    const bHigh = calculateCardGoldValue('B', 84);
    const aLow = calculateCardGoldValue('A', 85);
    const aHigh = calculateCardGoldValue('A', 95);

    expect(dLow).toBeGreaterThanOrEqual(1);
    expect(dLow).toBeLessThanOrEqual(dHigh);
    expect(dHigh).toBeLessThan(cLow);
    expect(cLow).toBeLessThanOrEqual(cHigh);
    expect(cHigh).toBeLessThan(bLow);
    expect(bLow).toBeLessThanOrEqual(bHigh);
    expect(bHigh).toBeLessThan(aLow);
    expect(aLow).toBeLessThanOrEqual(aHigh);
  });

  it('maintains ~60% pack-cost recovery rate across all 7 pack tiers under floating shop prices', () => {
    const rng = createSeededRng(20261204);
    const trialsPerTier = 4000;

    for (const cfg of PACK_CONFIGS) {
      let recovered = 0;
      let pity = 0;

      for (let i = 0; i < trialsPerTier; i += 1) {
        const packCost = rollShopPackPrice(cfg.tier, rng);
        const pull = openPackTenPull({
          packTier: cfg.tier,
          level: cfg.unlockLevel,
          pityCounter: pity,
          rng,
        });
        pity = pull.nextPityCounter;
        if (pull.totalGold >= packCost) {
          recovered += 1;
        }
      }

      const recoveryRate = recovered / trialsPerTier;
      expect(recoveryRate).toBeGreaterThanOrEqual(0.54);
      expect(recoveryRate).toBeLessThanOrEqual(0.66);
    }
  }, 15_000);
});
