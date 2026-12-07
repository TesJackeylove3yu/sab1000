import { getUnlockedPackTiers, PACK_CONFIG_MAP } from '../data/packs';
import { PackTier } from '../types/card';
import { ShopSlot, ShopState } from '../types/shop';

export const SHOP_FREE_REFRESH_MAX = 5;
export const SHOP_FREE_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * 控制是否在 5 分钟免费刷新次数回满时同步重置本轮付费刷新加价（true 防止死锁；改为 false 即刻切换为永久递增）。
 */
export const RESET_PAID_REFRESH_ON_FREE_REFILL = true;

export const SHOP_WHITE_MIN_WEIGHT = 0.12;
export const SHOP_PRISMATIC_BASE_WEIGHT = 0.01;
export const SHOP_PRISMATIC_PER_LEVEL_BONUS = 0.0008;
export const SHOP_PRISMATIC_MAX_WEIGHT = 0.05;

export function getShopSlotCount(level: number): 2 | 3 | 4 {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= 49) return 2;
  if (safeLevel <= 100) return 3;
  return 4;
}

/**
 * 计算商店卡包刷新权重：
 * - 仅包含当前等级已解锁的卡包；
 * - 白色卡包在任何等级下保底 >= 12%；
 * - 炫彩卡包在 Lv 100 时为 1.0%，每升 1 级 +0.08%，封顶 5.0%。
 */
export function getShopTierWeights(level: number): Partial<Record<PackTier, number>> {
  const safeLevel = Math.max(1, Math.floor(level));
  const unlocked = getUnlockedPackTiers(safeLevel);
  if (unlocked.length === 0) {
    return { white: 1 };
  }

  const hasPrismatic = unlocked.includes('prismatic');
  const prismaticWeight = hasPrismatic
    ? Math.min(
        SHOP_PRISMATIC_MAX_WEIGHT,
        SHOP_PRISMATIC_BASE_WEIGHT + (safeLevel - 100) * SHOP_PRISMATIC_PER_LEVEL_BONUS,
      )
    : 0;

  // 白包权重随等级平缓下降，但严格保留 12% 保底
  const whiteWeight = Math.max(SHOP_WHITE_MIN_WEIGHT, 0.6 - (safeLevel - 1) * 0.005);

  const middleTiers = unlocked.filter((tier) => tier !== 'white' && tier !== 'prismatic');
  if (middleTiers.length === 0) {
    return { white: 1 };
  }

  const remainingBudget = Math.max(0, 1 - whiteWeight - prismaticWeight);
  const exponent = 1 + Math.min(2, (safeLevel - 1) / 50);
  const rawMiddle = middleTiers.map((tier, idx) => ({
    tier,
    raw: Math.pow(idx + 1, exponent),
  }));
  const rawSum = rawMiddle.reduce((sum, item) => sum + item.raw, 0);

  const weights: Partial<Record<PackTier, number>> = {
    white: whiteWeight,
  };
  for (const item of rawMiddle) {
    weights[item.tier] = rawSum > 0 ? (item.raw / rawSum) * remainingBudget : remainingBudget / middleTiers.length;
  }
  if (hasPrismatic) {
    weights.prismatic = prismaticWeight;
  }

  return weights;
}

export function rollShopPackTier(level: number, rng: () => number = Math.random): PackTier {
  const weights = getShopTierWeights(level);
  const entries = Object.entries(weights) as [PackTier, number][];
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let cursor = rng() * total;
  for (const [tier, weight] of entries) {
    cursor -= weight;
    if (cursor <= 0) {
      return tier;
    }
  }
  return entries[0]?.[0] ?? 'white';
}

export function rollShopPackPrice(tier: PackTier, rng: () => number = Math.random): number {
  const cfg = PACK_CONFIG_MAP[tier];
  const variance = cfg.priceVarianceRatio;
  const factor = 1 + (rng() * 2 - 1) * variance;
  return Math.max(5, Math.round(cfg.priceGold * factor));
}

function buildShopSlot(slotIndex: number, level: number, rng: () => number): ShopSlot {
  const tier = rollShopPackTier(level, rng);
  return {
    slotIndex,
    tier,
    priceGold: rollShopPackPrice(tier, rng),
    locked: false,
    soldOut: false,
  };
}

export function createInitialShopState(
  level: number,
  now: number = Date.now(),
  rng: () => number = Math.random,
): ShopState {
  const slotCount = getShopSlotCount(level);
  const slots: ShopSlot[] = [];
  for (let i = 0; i < slotCount; i += 1) {
    slots.push(buildShopSlot(i, level, rng));
  }
  void now;
  return {
    slots,
    freeRefreshesLeft: SHOP_FREE_REFRESH_MAX,
    maxFreeRefreshes: SHOP_FREE_REFRESH_MAX,
    nextFreeRefreshAt: null,
    paidRefreshCount: 0,
  };
}

export function syncShopFreeRefreshes(state: ShopState, now: number = Date.now()): ShopState {
  if (
    state.freeRefreshesLeft < state.maxFreeRefreshes &&
    state.nextFreeRefreshAt !== null &&
    now >= state.nextFreeRefreshAt
  ) {
    return {
      ...state,
      freeRefreshesLeft: state.maxFreeRefreshes,
      nextFreeRefreshAt: null,
      paidRefreshCount: RESET_PAID_REFRESH_ON_FREE_REFILL ? 0 : state.paidRefreshCount,
    };
  }
  return state;
}

export function getNextRefreshCost(state: ShopState, now: number = Date.now()): number {
  const synced = syncShopFreeRefreshes(state, now);
  if (synced.freeRefreshesLeft > 0) {
    return 0;
  }
  return 1 + synced.paidRefreshCount;
}

export interface RefreshShopResult {
  success: boolean;
  reason?: 'insufficient_gold';
  shop: ShopState;
  gold: number;
  goldSpent: number;
  usedFreeRefresh: boolean;
}

export function refreshShop(
  state: ShopState,
  level: number,
  gold: number,
  now: number = Date.now(),
  rng: () => number = Math.random,
): RefreshShopResult {
  const synced = syncShopFreeRefreshes(state, now);
  const useFree = synced.freeRefreshesLeft > 0;
  const cost = useFree ? 0 : 1 + synced.paidRefreshCount;

  if (gold < cost) {
    return {
      success: false,
      reason: 'insufficient_gold',
      shop: synced,
      gold,
      goldSpent: 0,
      usedFreeRefresh: false,
    };
  }

  const targetCount = getShopSlotCount(level);
  const nextSlots: ShopSlot[] = [];

  for (let i = 0; i < targetCount; i += 1) {
    const existing = synced.slots[i];
    if (existing && existing.locked && !existing.soldOut) {
      nextSlots.push({ ...existing, slotIndex: i });
    } else {
      nextSlots.push(buildShopSlot(i, level, rng));
    }
  }

  const nextFreeLeft = useFree ? synced.freeRefreshesLeft - 1 : synced.freeRefreshesLeft;
  const nextRefreshAt =
    nextFreeLeft < synced.maxFreeRefreshes
      ? (synced.nextFreeRefreshAt ?? now + SHOP_FREE_REFRESH_COOLDOWN_MS)
      : null;

  return {
    success: true,
    shop: {
      ...synced,
      slots: nextSlots,
      freeRefreshesLeft: nextFreeLeft,
      nextFreeRefreshAt: nextRefreshAt,
      paidRefreshCount: useFree ? synced.paidRefreshCount : synced.paidRefreshCount + 1,
    },
    gold: gold - cost,
    goldSpent: cost,
    usedFreeRefresh: useFree,
  };
}

export function toggleShopSlotLock(state: ShopState, slotIndex: number): ShopState {
  return {
    ...state,
    slots: state.slots.map((slot) =>
      slot.slotIndex === slotIndex && !slot.soldOut
        ? { ...slot, locked: !slot.locked }
        : slot,
    ),
  };
}

export interface BuyShopSlotResult {
  success: boolean;
  reason?: 'invalid_slot' | 'sold_out' | 'insufficient_gold';
  shop: ShopState;
  gold: number;
  purchasedTier?: PackTier;
}

export function buyShopSlot(
  state: ShopState,
  slotIndex: number,
  gold: number,
): BuyShopSlotResult {
  const target = state.slots.find((s) => s.slotIndex === slotIndex);
  if (!target) {
    return { success: false, reason: 'invalid_slot', shop: state, gold };
  }
  if (target.soldOut) {
    return { success: false, reason: 'sold_out', shop: state, gold };
  }
  if (gold < target.priceGold) {
    return { success: false, reason: 'insufficient_gold', shop: state, gold };
  }

  return {
    success: true,
    shop: {
      ...state,
      slots: state.slots.map((slot) =>
        slot.slotIndex === slotIndex ? { ...slot, soldOut: true, locked: false } : slot,
      ),
    },
    gold: gold - target.priceGold,
    purchasedTier: target.tier,
  };
}

export interface BuyAllShopSlotsSummary {
  unsoldCount: number;
  totalCost: number;
  tiers: PackTier[];
}

export function computeBuyAllShopSlotsSummary(state: ShopState): BuyAllShopSlotsSummary {
  const tiers: PackTier[] = [];
  let totalCost = 0;
  for (const slot of state.slots) {
    if (!slot.soldOut) {
      tiers.push(slot.tier);
      totalCost += Math.max(0, slot.priceGold);
    }
  }
  return {
    unsoldCount: tiers.length,
    totalCost,
    tiers,
  };
}

export interface BuyAllShopSlotsResult {
  success: boolean;
  reason?: 'all_sold_out' | 'insufficient_gold';
  shop: ShopState;
  gold: number;
  totalCost: number;
  purchasedCount: number;
  purchasedTiers: PackTier[];
}

export function buyAllShopSlots(state: ShopState, gold: number): BuyAllShopSlotsResult {
  const { unsoldCount, totalCost, tiers } = computeBuyAllShopSlotsSummary(state);
  if (unsoldCount === 0) {
    return {
      success: false,
      reason: 'all_sold_out',
      shop: state,
      gold,
      totalCost: 0,
      purchasedCount: 0,
      purchasedTiers: [],
    };
  }
  if (gold < totalCost) {
    return {
      success: false,
      reason: 'insufficient_gold',
      shop: state,
      gold,
      totalCost,
      purchasedCount: 0,
      purchasedTiers: [],
    };
  }

  return {
    success: true,
    shop: {
      ...state,
      slots: state.slots.map((slot) =>
        slot.soldOut ? slot : { ...slot, soldOut: true, locked: false },
      ),
    },
    gold: gold - totalCost,
    totalCost,
    purchasedCount: unsoldCount,
    purchasedTiers: tiers,
  };
}
