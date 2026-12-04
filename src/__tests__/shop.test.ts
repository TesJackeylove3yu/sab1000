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
import { PACK_CONFIG_MAP } from '../data/packs';

function createSeqRng(values: readonly number[]): () => number {
  let idx = 0;
  return () => {
    const val = values[idx % values.length]!;
    idx += 1;
    return val;
  };
}

describe('shop slots, pack weights, locking, and refresh economy', () => {
  it('unlocks 2 slots for Lv 1~49, 3 slots for Lv 50~100, and 4 slots for Lv 101+', () => {
    expect(getShopSlotCount(1)).toBe(2);
    expect(getShopSlotCount(49)).toBe(2);
    expect(getShopSlotCount(50)).toBe(3);
    expect(getShopSlotCount(100)).toBe(3);
    expect(getShopSlotCount(101)).toBe(4);
    expect(getShopSlotCount(200)).toBe(4);
  });

  it('enforces unlocked-only tiers, >=12% white floor, and 1%~5% prismatic curve', () => {
    const wLv1 = getShopTierWeights(1);
    expect(Object.keys(wLv1).sort()).toEqual(['green', 'white']);
    expect(wLv1.white).toBeGreaterThanOrEqual(0.12);
    expect(wLv1.prismatic).toBeUndefined();

    const wLv99 = getShopTierWeights(99);
    expect(wLv99.prismatic).toBeUndefined();
    expect(wLv99.orange).toBeGreaterThan(0);
    expect(wLv99.white).toBeGreaterThanOrEqual(0.12);

    const wLv100 = getShopTierWeights(100);
    expect(wLv100.prismatic).toBeCloseTo(0.01, 6);
    expect(wLv100.white).toBeGreaterThanOrEqual(0.12);

    const wLv125 = getShopTierWeights(125);
    expect(wLv125.prismatic).toBeCloseTo(0.03, 6);
    expect(wLv125.white).toBeGreaterThanOrEqual(0.12);

    const wLv150 = getShopTierWeights(150);
    expect(wLv150.prismatic).toBeCloseTo(0.05, 6);

    const wLv250 = getShopTierWeights(250);
    expect(wLv250.prismatic).toBeCloseTo(0.05, 6);
    expect(wLv250.white).toBeGreaterThanOrEqual(0.12);

    for (const weights of [wLv1, wLv99, wLv100, wLv125, wLv150, wLv250]) {
      const total = Object.values(weights).reduce((acc, val) => acc + (val ?? 0), 0);
      expect(total).toBeCloseTo(1, 10);
    }
  });

  it('handles 5 free refreshes, escalating 1G/2G/3G paid refreshes, and 5-min reset', () => {
    const startNow = 1_764_790_000_000;
    let shop = createInitialShopState(60, startNow, createSeqRng([0.1, 0.5, 0.9]));
    let gold = 10;

    expect(shop.slots).toHaveLength(3);
    expect(shop.freeRefreshesLeft).toBe(SHOP_FREE_REFRESH_MAX);
    expect(getNextRefreshCost(shop, startNow)).toBe(0);

    // Exhaust 5 free refreshes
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

    // Paid refreshes: 1G -> 2G -> 3G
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

    // Next paid refresh costs 4G -> succeeds (gold=0)
    const fourth = refreshShop(shop, 60, gold, startNow + 7000);
    expect(fourth.success).toBe(true);
    expect(fourth.gold).toBe(0);
    shop = fourth.shop;
    gold = fourth.gold;

    // 5th paid refresh costs 5G -> blocked cleanly
    const fifthBlocked = refreshShop(shop, 60, gold, startNow + 8000);
    expect(fifthBlocked.success).toBe(false);
    expect(fifthBlocked.reason).toBe('insufficient_gold');
    expect(fifthBlocked.gold).toBe(0);

    // After 5-minute cooldown, free refreshes refill to 5 and paid price resets
    const afterCooldown = syncShopFreeRefreshes(shop, startNow + SHOP_FREE_REFRESH_COOLDOWN_MS);
    expect(afterCooldown.freeRefreshesLeft).toBe(5);
    expect(afterCooldown.paidRefreshCount).toBe(0);
    expect(getNextRefreshCost(afterCooldown, startNow + SHOP_FREE_REFRESH_COOLDOWN_MS)).toBe(0);
  });

  it('preserves locked slots during refresh and replaces unlocked & sold-out slots', () => {
    const startNow = 1_764_790_000_000;
    // Every slot consumes 2 rng values (tierRoll, priceRoll): Slot 0 -> white, Slot 1 -> green
    let shop = createInitialShopState(10, startNow, createSeqRng([0.01, 0.5, 0.99, 0.5]));
    expect(shop.slots[0]?.tier).toBe('white');
    expect(shop.slots[1]?.tier).toBe('green');

    // Lock slot 0 (white), leave slot 1 unlocked
    shop = toggleShopSlotLock(shop, 0);
    expect(shop.slots[0]?.locked).toBe(true);

    // Refresh with rng that always picks green (0.99) -> slot 0 stays white, slot 1 changes
    const refreshed = refreshShop(shop, 10, 50, startNow + 1000, () => 0.99);
    expect(refreshed.shop.slots[0]?.tier).toBe('white');
    expect(refreshed.shop.slots[0]?.locked).toBe(true);
    expect(refreshed.shop.slots[1]?.tier).toBe('green');

    // Buy slot 1 (green floating price around 24G)
    const slot1Price = refreshed.shop.slots[1]!.priceGold;
    const bought = buyShopSlot(refreshed.shop, 1, 100);
    expect(bought.success).toBe(true);
    expect(bought.purchasedTier).toBe('green');
    expect(bought.gold).toBe(100 - slot1Price);
    expect(bought.shop.slots[1]?.soldOut).toBe(true);

    // Floating pack prices stay within ±15% of base price
    const whiteCfg = PACK_CONFIG_MAP.white;
    const low = rollShopPackPrice('white', () => 0);
    const high = rollShopPackPrice('white', () => 0.9999);
    expect(low).toBe(Math.round(whiteCfg.priceGold * (1 - whiteCfg.priceVarianceRatio)));
    expect(high).toBe(Math.round(whiteCfg.priceGold * (1 + whiteCfg.priceVarianceRatio)));
    expect(low).toBeLessThan(high);

    // Refreshing replaces sold-out slot 1 while still preserving locked slot 0
    const afterBuyRefresh = refreshShop(bought.shop, 10, 0, startNow + 2000, () => 0.01);
    expect(afterBuyRefresh.shop.slots[0]?.tier).toBe('white');
    expect(afterBuyRefresh.shop.slots[1]?.soldOut).toBe(false);
    expect(afterBuyRefresh.shop.slots[1]?.tier).toBe('white');
  });
});
