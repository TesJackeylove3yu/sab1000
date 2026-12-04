import { PackTier } from './card';

export interface PackTierConfig {
  tier: PackTier;
  label: string;
  unlockLevel: number;
  priceGold: number;
  priceVarianceRatio: number;
  baseSRate: number;
  baseFRate: number;
  baseARate: number;
  baseBRate: number;
  baseCRate: number;
  accentColor: string;
  description: string;
}

export type PackInventory = Record<PackTier, number>;

export interface ShopSlot {
  slotIndex: number;
  tier: PackTier;
  priceGold: number;
  locked: boolean;
  soldOut: boolean;
}

export interface ShopState {
  slots: ShopSlot[];
  freeRefreshesLeft: number;
  maxFreeRefreshes: number;
  nextFreeRefreshAt: number | null;
  paidRefreshCount: number;
}
