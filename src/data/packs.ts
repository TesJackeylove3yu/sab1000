import { PackTier } from '../types/card';
import { PackInventory, PackTierConfig } from '../types/shop';

export const PACK_TIER_ORDER: readonly PackTier[] = [
  'white',
  'green',
  'blue',
  'purple',
  'gold',
  'orange',
  'prismatic',
] as const;

export const PACK_CONFIGS: readonly PackTierConfig[] = [
  {
    tier: 'white',
    label: '白色卡包',
    unlockLevel: 1,
    priceGold: 10,
    priceVarianceRatio: 0.15,
    baseSRate: 0.0008,
    baseFRate: 0.0008,
    baseARate: 0.006,
    baseBRate: 0.035,
    baseCRate: 0.16,
    accentColor: '#cbd5e1',
    description: '基础十连卡包，经典入门之选',
  },
  {
    tier: 'green',
    label: '绿色卡包',
    unlockLevel: 1,
    priceGold: 15,
    priceVarianceRatio: 0.15,
    baseSRate: 0.0015,
    baseFRate: 0.0015,
    baseARate: 0.01,
    baseBRate: 0.05,
    baseCRate: 0.2,
    accentColor: '#22c55e',
    description: '入门进阶卡包，发掘更多人才与传奇名人',
  },
  {
    tier: 'blue',
    label: '蓝色卡包',
    unlockLevel: 20,
    priceGold: 25,
    priceVarianceRatio: 0.15,
    baseSRate: 0.0025,
    baseFRate: 0.0025,
    baseARate: 0.016,
    baseBRate: 0.07,
    baseCRate: 0.24,
    accentColor: '#3b82f6',
    description: '20 级解锁，中坚人才与稀有名人汇聚之选',
  },
  {
    tier: 'purple',
    label: '紫色卡包',
    unlockLevel: 40,
    priceGold: 40,
    priceVarianceRatio: 0.15,
    baseSRate: 0.004,
    baseFRate: 0.004,
    baseARate: 0.023,
    baseBRate: 0.09,
    baseCRate: 0.27,
    accentColor: '#a855f7',
    description: '40 级解锁，精英才俊与传说名人青睐之选',
  },
  {
    tier: 'gold',
    label: '金色卡包',
    unlockLevel: 60,
    priceGold: 60,
    priceVarianceRatio: 0.15,
    baseSRate: 0.006,
    baseFRate: 0.006,
    baseARate: 0.03,
    baseBRate: 0.11,
    baseCRate: 0.3,
    accentColor: '#eab308',
    description: '60 级解锁，高阶精英与史册名人聚光之选',
  },
  {
    tier: 'orange',
    label: '橘色卡包',
    unlockLevel: 80,
    priceGold: 80,
    priceVarianceRatio: 0.15,
    baseSRate: 0.0076,
    baseFRate: 0.0076,
    baseARate: 0.036,
    baseBRate: 0.125,
    baseCRate: 0.32,
    accentColor: '#f97316',
    description: '80 级解锁，直逼巅峰的名人呼唤之选',
  },
  {
    tier: 'prismatic',
    label: '炫彩卡包',
    unlockLevel: 100,
    priceGold: 100,
    priceVarianceRatio: 0.15,
    baseSRate: 0.00845,
    baseFRate: 0.00845,
    baseARate: 0.042,
    baseBRate: 0.14,
    baseCRate: 0.34,
    accentColor: '#38bdf8',
    description: '100 级解锁，最高规格典藏十连卡包',
  },
] as const;

export const PACK_CONFIG_MAP: Readonly<Record<PackTier, PackTierConfig>> = {
  white: PACK_CONFIGS[0]!,
  green: PACK_CONFIGS[1]!,
  blue: PACK_CONFIGS[2]!,
  purple: PACK_CONFIGS[3]!,
  gold: PACK_CONFIGS[4]!,
  orange: PACK_CONFIGS[5]!,
  prismatic: PACK_CONFIGS[6]!,
};

export const INITIAL_GOLD = 30;

export function createInitialPackInventory(): PackInventory {
  return {
    white: 1,
    green: 0,
    blue: 0,
    purple: 0,
    gold: 0,
    orange: 0,
    prismatic: 0,
  };
}

export function getUnlockedPackTiers(level: number): PackTier[] {
  const safeLevel = Math.max(1, Math.floor(level));
  return PACK_CONFIGS.filter((cfg) => safeLevel >= cfg.unlockLevel).map((cfg) => cfg.tier);
}
