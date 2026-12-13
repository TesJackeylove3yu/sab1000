import { PackTier } from './card';

export type AchievementSeries =
  | 'packs_opened'
  | 'pack_stock'
  | 'special_collection'
  | 'special_specific'
  | 'pull_highlight'
  | 'level_milestone'
  | 'shop_refresh'
  | 'synthesis'
  | 'wealth'
  | 'easter_egg';

export type AchievementReward =
  | { type: 'pack'; targetTier: PackTier; count: number }
  | { type: 'gold'; amount: number }
  | { type: 'random_A' }
  | { type: 'random_S' }
  | { type: 'special_card'; templateId: string; label: string };

export interface AchievementStats {
  packsOpenedTotal: number;
  emptiedPacksAfterOpen: boolean;
  maxPacksHeld: number;
  maxGoldHeld: number;
  maxPaidRefreshCost: number;
  synthSuccessCount: number;
  synthFailCount: number;
  synthCurrentWinStreak: number;
  synthCurrentLoseStreak: number;
  synthMaxWinStreak: number;
  synthMaxLoseStreak: number;
  soldSCount: number;
  lockedCardOnce: boolean;
  hadZeroAgeSpecial: boolean;
  hadGeniusOrdinary: boolean;
  hadSFInOnePack: boolean;
  hadTwoSInOnePack: boolean;
  hadTwoFInOnePack: boolean;
}

export interface AchievementMetaState {
  stats: AchievementStats;
  claimedIds: string[];
}

export interface AchievementProgressContext {
  stats: AchievementStats;
  level: number;
  discoveredSpecialIds: readonly string[];
}

export interface AchievementDefinition {
  id: string;
  series: AchievementSeries;
  title: string;
  description: string;
  target: number;
  reward: AchievementReward;
  getProgress: (ctx: AchievementProgressContext) => number;
}
