import { describe, expect, it } from 'vitest';
import {
  buyShopSlot,
  createInitialShopState,
  getNextRefreshCost,
  getShopSlotCount,
  getShopTierWeights,
  refreshShop,
  rollShopPackPrice,
  SHOP_FREE_REFRESH_COOLDOWN_MS,
  SHOP_FREE_REFRESH_MAX,
  syncShopFreeRefreshes,
  toggleShopSlotLock,
} from '../engine/shop';
import { PACK_CONFIG_MAP, PACK_TIER_ORDER } from '../data/packs';

function createSeqRng(values: readonly number[]): () => number {
  let idx = 0;
  return () => {
    const val = values[idx % values.length]!;
    idx += 1;
    return val;
  };
}

describe('shop slots, V1.5.0 per-level smooth weights, locking, and refresh economy', () => {
  it('unlocks 2 slots for Lv 1~49, 3 slots for Lv 50~100, and 4 slots for Lv 101+', () => {
    expect(getShopSlotCount(1)).toBe(2);
    expect(getShopSlotCount(49)).toBe(2);
    expect(getShopSlotCount(50)).toBe(3);
    expect(getShopSlotCount(100)).toBe(3);
    expect(getShopSlotCount(101)).toBe(4);
    expect(getShopSlotCount(200)).toBe(4);
  });

  it('computes per-level shop weights summing to 100% across Lv 1..150 with monotonic tier order and >=1.0% white floor', () => {
    const w1 = getShopTierWeights(1);
    expect(w1.white).toBeCloseTo(0.55, 6);
    expect(w1.green).toBeCloseTo(0.45, 6);

    const w19 = getShopTierWeights(19);
    expect(w19.white).toBeCloseTo(0.37, 6);
    expect(w19.green).toBeCloseTo(0.63, 6);

    const w20 = getShopTierWeights(20);
    expect(w20.blue).toBeCloseTo(0.48, 6);
    expect(w20.white).toBeCloseTo(0.18, 6);

    const w80 = getShopTierWeights(80);
    expect(w80.orange).toBeCloseTo(0.48, 6);
    expect(w80.white).toBeCloseTo(0.032, 6);

    const w99 = getShopTierWeights(99);
    expect(w99.orange).toBeCloseTo(0.52, 6);
    expect(w99.white).toBeCloseTo(0.02, 6);
    expect(w99.prismatic).toBeUndefined();

    const w100 = getShopTierWeights(100);
    expect(w100.prismatic).toBeCloseTo(0.48, 6);
    expect(w100.white).toBeCloseTo(0.018, 6);

    const w120 = getShopTierWeights(120);
    expect(w120.prismatic).toBeCloseTo(0.55, 6);
    expect(w120.white).toBeCloseTo(0.01, 6);

    for (let lv = 1; lv <= 150; lv += 1) {
      const w = getShopTierWeights(lv);
      const total = Object.values(w).reduce((acc, val) => acc + (val ?? 0), 0);
      expect(total).toBeCloseTo(1, 10);
      expect(w.white ?? 0).toBeGreaterThanOrEqual(0.01);

      if (lv >= 20) {
        const unlockedDesc = PACK_TIER_ORDER.filter((t) => (w[t] ?? 0) > 0).reverse();
        for (let i = 0; i < unlockedDesc.length - 1; i += 1) {
          expect(w[unlockedDesc[i]!]!).toBeGreaterThan(w[unlockedDesc[i + 1]!]!);
        }
      }
      if (lv < 120) {
        const nextW = getShopTierWeights(lv + 1);
        expect(nextW.white).not.toBe(w.white);
      }
    }
  });

  it('handles 5 free refreshes, escalating 1G/2G/3G paid refreshes, and 5-min reset', () => {
    const startNow = 1_764_790_000_000;
    let shop = createInitialShopState(60, startNow, createSeqRng([0.1, 0.5, 0.9]));
    let gold = 10;

    expect(shop.slots).toHaveLength(3);
    expect(shop.freeRefreshesLeft).toBe(SHOP_FREE_REFRESH_MAX);
    expect(getNextRefreshCost(shop, startNow)).toBe(0);

    for (let i = 0; i < 5; i += 1) {
      const res = refreshShop(shop, 60, gold, startNow + i * 1000, createSeqRng([0.2, 0.7, 0.95]));
      expect(res.success).toBe(true);
      expect(res.usedFreeRefresh).toBe(true);
      expect(res.goldSpent).toBe(0);
      shop = res.shop;
      gold = res.gold;
    }

    expect(shop.freeRefreshesLeft).toBe(0);
    expect(gold).toBe(10);
    expect(getNextRefreshCost(shop, startNow + 5000)).toBe(1);

    for (const expectedCost of [1, 2, 3]) {
      expect(getNextRefreshCost(shop, startNow + 6000)).toBe(expectedCost);
      const res = refreshShop(shop, 60, gold, startNow + 6000, createSeqRng([0.3, 0.6, 0.8]));
      expect(res.success).toBe(true);
      expect(res.usedFreeRefresh).toBe(false);
      expect(res.goldSpent).toBe(expectedCost);
      shop = res.shop;
      gold = res.gold;
    }

    expect(gold).toBe(4);
    expect(getNextRefreshCost(shop, startNow + 6000)).toBe(4);

    const fourth = refreshShop(shop, 60, gold, startNow + 7000);
    expect(fourth.success).toBe(true);
    expect(fourth.gold).toBe(0);
    shop = fourth.shop;
    gold = fourth.gold;

    const fifthBlocked = refreshShop(shop, 60, gold, startNow + 8000);
    expect(fifthBlocked.success).toBe(false);
    expect(fifthBlocked.reason).toBe('insufficient_gold');
    expect(fifthBlocked.gold).toBe(0);

    const afterCooldown = syncShopFreeRefreshes(shop, startNow + SHOP_FREE_REFRESH_COOLDOWN_MS);
    expect(afterCooldown.freeRefreshesLeft).toBe(5);
    expect(afterCooldown.paidRefreshCount).toBe(0);
    expect(getNextRefreshCost(afterCooldown, startNow + SHOP_FREE_REFRESH_COOLDOWN_MS)).toBe(0);
  });

  it('preserves locked slots during refresh and replaces unlocked & sold-out slots', () => {
    const startNow = 1_764_790_000_000;
    let shop = createInitialShopState(10, startNow, createSeqRng([0.01, 0.5, 0.99, 0.5]));
    expect(shop.slots[0]?.tier).toBe('white');
    expect(shop.slots[1]?.tier).toBe('green');

    shop = toggleShopSlotLock(shop, 0);
    expect(shop.slots[0]?.locked).toBe(true);

    const refreshed = refreshShop(shop, 10, 50, startNow + 1000, () => 0.99);
    expect(refreshed.shop.slots[0]?.tier).toBe('white');
    expect(refreshed.shop.slots[0]?.locked).toBe(true);
    expect(refreshed.shop.slots[1]?.tier).toBe('green');

    const slot1Price = refreshed.shop.slots[1]!.priceGold;
    const bought = buyShopSlot(refreshed.shop, 1, 100);
    expect(bought.success).toBe(true);
    expect(bought.purchasedTier).toBe('green');
    expect(bought.gold).toBe(100 - slot1Price);
    expect(bought.shop.slots[1]?.soldOut).toBe(true);

    const whiteCfg = PACK_CONFIG_MAP.white;
    const low = rollShopPackPrice('white', () => 0);
    const high = rollShopPackPrice('white', () => 1);
    expect(low).toBe(Math.round(whiteCfg.priceGold * (1 - whiteCfg.priceVarianceRatio)));
    expect(high).toBe(Math.round(whiteCfg.priceGold * (1 + whiteCfg.priceVarianceRatio)));
    expect(low).toBeLessThan(high);

    const afterBuyRefresh = refreshShop(bought.shop, 10, 0, startNow + 2000, () => 0.01);
    expect(afterBuyRefresh.shop.slots[0]?.tier).toBe('white');
    expect(afterBuyRefresh.shop.slots[1]?.soldOut).toBe(false);
    expect(afterBuyRefresh.shop.slots[1]?.tier).toBe('white');
  });
});
