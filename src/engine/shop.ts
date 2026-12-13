import { getUnlockedPackTiers, PACK_CONFIG_MAP } from '../data/packs';
import { PackTier } from '../types/card';
import { ShopSlot, ShopState } from '../types/shop';

export const SHOP_FREE_REFRESH_MAX = 5;
export const SHOP_FREE_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * 控制是否在 5 分钟免费刷新次数回满时同步重置本轮付费刷新加价（true 防止死锁；改为 false 即刻切换为永久递增）。
 */
export const RESET_PAID_REFRESH_ON_FREE_REFILL = true;

export const SHOP_WHITE_MIN_WEIGHT = 0.01;
export const SHOP_GEOMETRIC_DECAY = 0.56;

const TIER_INTERVAL_ANCHORS: readonly {
  unlockLevel: number;
  topTier: PackTier;
  whiteStart: number;
  whiteEnd: number;
  middleDescending: readonly PackTier[];
}[] = [
  {
    unlockLevel: 20,
    topTier: 'blue',
    whiteStart: 0.18,
    whiteEnd: 0.12,
    middleDescending: ['green'],
  },
  {
    unlockLevel: 40,
    topTier: 'purple',
    whiteStart: 0.1,
    whiteEnd: 0.07,
    middleDescending: ['blue', 'green'],
  },
  {
    unlockLevel: 60,
    topTier: 'gold',
    whiteStart: 0.06,
    whiteEnd: 0.035,
    middleDescending: ['purple', 'blue', 'green'],
  },
  {
    unlockLevel: 80,
    topTier: 'orange',
    whiteStart: 0.032,
    whiteEnd: 0.02,
    middleDescending: ['gold', 'purple', 'blue', 'green'],
  },
];

export function getShopSlotCount(level: number): 2 | 3 | 4 {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel <= 49) return 2;
  if (safeLevel <= 100) return 3;
  return 4;
}

function distributeGeometricMiddleWeights(
  tiersDesc: readonly PackTier[],
  budget: number,
  decay: number = SHOP_GEOMETRIC_DECAY,
): Partial<Record<PackTier, number>> {
  const weights: Partial<Record<PackTier, number>> = {};
  if (tiersDesc.length === 0 || budget <= 0) return weights;
  let rawSum = 0;
  const rawWeights: number[] = [];
  for (let i = 0; i < tiersDesc.length; i += 1) {
    const w = Math.pow(decay, i);
    rawWeights.push(w);
    rawSum += w;
  }
  for (let i = 0; i < tiersDesc.length; i += 1) {
    weights[tiersDesc[i]!] = (rawWeights[i]! / rawSum) * budget;
  }
  return weights;
}

/**
 * V1.5.0 严格「一级一算」商店卡包刷新权重：
 * - Lv 1 ~ 19（仅白/绿）：白 55.0% -> 37.0%，绿 45.0% -> 63.0%；
 * - Lv 20 ~ 99（每 20 级区间内按 t=(L-unlock)/19 连续插值）：
 *   当级主力 48.0% -> 52.0%，白包按区间锚点递减，中间档位按几何衰减比 r=0.56 从高到低分配；
 * - Lv 100+（u=min(1, (L-100)/20)）：炫彩 48.0% -> 55.0%，白包 1.8% -> 1.0%（永久保底 1.0%），中间 5 档按 r=0.56 分配。
 */
export function getShopTierWeights(level: number): Partial<Record<PackTier, number>> {
  const safeLevel = Math.max(1, Math.floor(level));
  const unlocked = getUnlockedPackTiers(safeLevel);
  if (unlocked.length <= 1) {
    return { white: 1 };
  }

  if (safeLevel <= 19) {
    const t = (safeLevel - 1) / 18;
    const whiteWeight = 0.55 - 0.18 * t;
    return {
      white: whiteWeight,
      green: 1 - whiteWeight,
    };
  }

  if (safeLevel <= 99) {
    const anchor =
      safeLevel < 40
        ? TIER_INTERVAL_ANCHORS[0]!
        : safeLevel < 60
          ? TIER_INTERVAL_ANCHORS[1]!
          : safeLevel < 80
            ? TIER_INTERVAL_ANCHORS[2]!
            : TIER_INTERVAL_ANCHORS[3]!;
    const t = (safeLevel - anchor.unlockLevel) / 19;
    const topWeight = 0.48 + 0.04 * t;
    const whiteWeight = anchor.whiteStart + (anchor.whiteEnd - anchor.whiteStart) * t;
    const middleBudget = Math.max(0, 1 - topWeight - whiteWeight);
    const middleWeights = distributeGeometricMiddleWeights(anchor.middleDescending, middleBudget);

    return {
      ...middleWeights,
      [anchor.topTier]: topWeight,
      white: whiteWeight,
    };
  }

  const u = Math.min(1, (safeLevel - 100) / 20);
  const prismaticWeight = 0.48 + 0.07 * u;
  const whiteWeight = Math.max(SHOP_WHITE_MIN_WEIGHT, 0.018 - 0.008 * u);
  const middleBudget = Math.max(0, 1 - prismaticWeight - whiteWeight);
  const middleWeights = distributeGeometricMiddleWeights(
    ['orange', 'gold', 'purple', 'blue', 'green'],
    middleBudget,
  );

  return {
    prismatic: prismaticWeight,
    ...middleWeights,
    white: whiteWeight,
  };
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
  return Math.max(1, Math.round(cfg.priceGold * factor));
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
