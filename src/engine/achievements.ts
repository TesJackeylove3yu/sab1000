import { ACHIEVEMENT_MAP, ACHIEVEMENTS } from '../data/achievements';
import { getUnlockedPackTiers, PACK_CONFIG_MAP, PACK_TIER_ORDER } from '../data/packs';
import { templateToHumanCard } from '../services/celebrityLoader';
import { specialCardToHumanCard } from '../services/specialLoader';
import {
  AchievementDefinition,
  AchievementMetaState,
  AchievementProgressContext,
  AchievementReward,
  AchievementStats,
} from '../types/achievement';
import { CelebrityTemplate, HumanCard, PackTier } from '../types/card';
import { PackInventory } from '../types/shop';
import { SpecialCardRuntime } from '../types/specialCard';
import { generateOrdinaryCard } from './ordinaryGenerator';
import { createCardUid, generateUniqueSerialNumber, pickRandom } from './randomUtils';

export function createDefaultAchievementStats(): AchievementStats {
  return {
    packsOpenedTotal: 0,
    emptiedPacksAfterOpen: false,
    maxPacksHeld: 0,
    maxGoldHeld: 0,
    maxPaidRefreshCost: 0,
    synthSuccessCount: 0,
    synthFailCount: 0,
    synthCurrentWinStreak: 0,
    synthCurrentLoseStreak: 0,
    synthMaxWinStreak: 0,
    synthMaxLoseStreak: 0,
    soldSCount: 0,
    lockedCardOnce: false,
    hadZeroAgeSpecial: false,
    hadGeniusOrdinary: false,
    hadSFInOnePack: false,
    hadTwoSInOnePack: false,
    hadTwoFInOnePack: false,
  };
}

export function createDefaultAchievementMeta(): AchievementMetaState {
  return {
    stats: createDefaultAchievementStats(),
    claimedIds: [],
  };
}

export function getTotalPackCount(inventory: PackInventory): number {
  let sum = 0;
  for (const tier of PACK_TIER_ORDER) {
    sum += Math.max(0, Math.floor(inventory[tier] ?? 0));
  }
  return sum;
}

export function isZeroAgeSpecialCard(card: Pick<HumanCard, 'isCelebrity' | 'snapshotAge' | 'ageDisplay'>): boolean {
  if (!card.isCelebrity) return false;
  return card.snapshotAge === 0 || card.ageDisplay.trim() === '0岁';
}

export function isGeniusOrdinaryCard(card: Pick<HumanCard, 'isCelebrity' | 'stats'>): boolean {
  if (card.isCelebrity) return false;
  const s = card.stats;
  return (
    s.physique >= 98 ||
    s.intellect >= 98 ||
    s.appearance >= 98 ||
    s.wealth >= 98 ||
    s.fame >= 98 ||
    s.luck >= 98
  );
}

/**
 * 在预览与领取卡包奖励瞬间，强制钳制卡包档位 <= 当前等级最高已解锁档位。
 */
export function resolveCappedPackRewardTier(targetTier: PackTier, playerLevel: number): PackTier {
  const unlocked = getUnlockedPackTiers(playerLevel);
  const highestUnlocked = unlocked[unlocked.length - 1] ?? 'white';
  const targetIdx = PACK_TIER_ORDER.indexOf(targetTier);
  const highestIdx = PACK_TIER_ORDER.indexOf(highestUnlocked);
  if (targetIdx <= highestIdx) {
    return targetTier;
  }
  return highestUnlocked;
}

export function formatAchievementRewardLabel(
  reward: AchievementReward,
  playerLevel: number,
): string {
  switch (reward.type) {
    case 'pack': {
      const cappedTier = resolveCappedPackRewardTier(reward.targetTier, playerLevel);
      const label = PACK_CONFIG_MAP[cappedTier].label;
      return `${label} ×${reward.count}`;
    }
    case 'gold':
      return `${reward.amount.toLocaleString()} G`;
    case 'random_A':
      return '随机 A 卡';
    case 'random_S':
      return '随机 S 卡';
    case 'special_card':
      return reward.label;
  }
}

export function getHighestUnlockedPackLabel(playerLevel: number): string {
  const unlocked = getUnlockedPackTiers(playerLevel);
  const highest = unlocked[unlocked.length - 1] ?? 'white';
  return PACK_CONFIG_MAP[highest].label;
}

export function sanitizeAchievementMeta(raw: unknown): AchievementMetaState {
  const defaults = createDefaultAchievementMeta();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;
  const rawStats = (obj.stats && typeof obj.stats === 'object'
    ? obj.stats
    : {}) as Record<string, unknown>;

  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  const bool = (v: unknown) => v === true;

  const stats: AchievementStats = {
    packsOpenedTotal: num(rawStats.packsOpenedTotal),
    emptiedPacksAfterOpen: bool(rawStats.emptiedPacksAfterOpen),
    maxPacksHeld: num(rawStats.maxPacksHeld),
    maxGoldHeld: num(rawStats.maxGoldHeld),
    maxPaidRefreshCost: num(rawStats.maxPaidRefreshCost),
    synthSuccessCount: num(rawStats.synthSuccessCount),
    synthFailCount: num(rawStats.synthFailCount),
    synthCurrentWinStreak: num(rawStats.synthCurrentWinStreak),
    synthCurrentLoseStreak: num(rawStats.synthCurrentLoseStreak),
    synthMaxWinStreak: num(rawStats.synthMaxWinStreak),
    synthMaxLoseStreak: num(rawStats.synthMaxLoseStreak),
    soldSCount: num(rawStats.soldSCount),
    lockedCardOnce: bool(rawStats.lockedCardOnce),
    hadZeroAgeSpecial: bool(rawStats.hadZeroAgeSpecial),
    hadGeniusOrdinary: bool(rawStats.hadGeniusOrdinary),
    hadSFInOnePack: bool(rawStats.hadSFInOnePack),
    hadTwoSInOnePack: bool(rawStats.hadTwoSInOnePack),
    hadTwoFInOnePack: bool(rawStats.hadTwoFInOnePack),
  };

  const claimedIds: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(obj.claimedIds)) {
    for (const id of obj.claimedIds) {
      if (typeof id === 'string' && id in ACHIEVEMENT_MAP && !seen.has(id)) {
        seen.add(id);
        claimedIds.push(id);
      }
    }
  }

  return { stats, claimedIds };
}

/**
 * 老玩家回溯点亮与日常状态同步：
 * 依据当前持有金币、当前卡包数、等级、库存卡牌特征及商店刷新记录无损回溯补全成就统计。
 */
export function syncAchievementStatsSnapshot(
  prev: AchievementMetaState,
  snapshot: {
    gold: number;
    packInventory: PackInventory;
    collection: readonly HumanCard[];
    paidRefreshCount?: number;
  },
): AchievementMetaState {
  const totalPacks = getTotalPackCount(snapshot.packInventory);
  let lockedCardOnce = prev.stats.lockedCardOnce;
  let hadZeroAgeSpecial = prev.stats.hadZeroAgeSpecial;
  let hadGeniusOrdinary = prev.stats.hadGeniusOrdinary;

  for (let i = 0; i < snapshot.collection.length; i += 1) {
    const c = snapshot.collection[i]!;
    if (!lockedCardOnce && c.isLocked) lockedCardOnce = true;
    if (!hadZeroAgeSpecial && isZeroAgeSpecialCard(c)) hadZeroAgeSpecial = true;
    if (!hadGeniusOrdinary && isGeniusOrdinaryCard(c)) hadGeniusOrdinary = true;
    if (lockedCardOnce && hadZeroAgeSpecial && hadGeniusOrdinary) break;
  }

  const maxGoldHeld = Math.max(prev.stats.maxGoldHeld, Math.max(0, Math.floor(snapshot.gold)));
  const maxPacksHeld = Math.max(prev.stats.maxPacksHeld, totalPacks);
  const maxPaidRefreshCost = Math.max(
    prev.stats.maxPaidRefreshCost,
    Math.max(0, Math.floor(snapshot.paidRefreshCount ?? 0)),
  );
  const emptiedPacksAfterOpen =
    prev.stats.emptiedPacksAfterOpen || (prev.stats.packsOpenedTotal >= 1 && totalPacks === 0);

  if (
    maxGoldHeld === prev.stats.maxGoldHeld &&
    maxPacksHeld === prev.stats.maxPacksHeld &&
    maxPaidRefreshCost === prev.stats.maxPaidRefreshCost &&
    emptiedPacksAfterOpen === prev.stats.emptiedPacksAfterOpen &&
    lockedCardOnce === prev.stats.lockedCardOnce &&
    hadZeroAgeSpecial === prev.stats.hadZeroAgeSpecial &&
    hadGeniusOrdinary === prev.stats.hadGeniusOrdinary
  ) {
    return prev;
  }

  return {
    ...prev,
    stats: {
      ...prev.stats,
      maxGoldHeld,
      maxPacksHeld,
      maxPaidRefreshCost,
      emptiedPacksAfterOpen,
      lockedCardOnce,
      hadZeroAgeSpecial,
      hadGeniusOrdinary,
    },
  };
}

export interface AchievementStatusEntry {
  definition: AchievementDefinition;
  progress: number;
  unlocked: boolean;
  claimed: boolean;
  claimable: boolean;
  rewardLabel: string;
}

export function evaluateAchievements(
  meta: AchievementMetaState,
  level: number,
  discoveredSpecialIds: readonly string[],
): {
  entries: AchievementStatusEntry[];
  unlockedCount: number;
  claimedCount: number;
  unclaimedCount: number;
  totalCount: number;
  allClaimed: boolean;
} {
  const claimedSet = new Set(meta.claimedIds);
  const ctx: AchievementProgressContext = {
    stats: meta.stats,
    level,
    discoveredSpecialIds,
  };

  let unlockedCount = 0;
  let claimedCount = 0;
  const entries: AchievementStatusEntry[] = ACHIEVEMENTS.map((def) => {
    const rawProgress = Math.max(0, Math.floor(def.getProgress(ctx)));
    const progress = Math.min(def.target, rawProgress);
    const unlocked = rawProgress >= def.target;
    const claimed = claimedSet.has(def.id);
    const claimable = unlocked && !claimed;
    if (unlocked) unlockedCount += 1;
    if (claimed) claimedCount += 1;
    return {
      definition: def,
      progress,
      unlocked,
      claimed,
      claimable,
      rewardLabel: formatAchievementRewardLabel(def.reward, level),
    };
  });

  // 排序：可领取置顶 -> 未达成 -> 已领取
  entries.sort((a, b) => {
    const rank = (e: AchievementStatusEntry) => (e.claimable ? 0 : !e.claimed ? 1 : 2);
    return rank(a) - rank(b);
  });

  const totalCount = ACHIEVEMENTS.length;
  const unclaimedCount = entries.filter((e) => e.claimable).length;
  const allClaimed = totalCount > 0 && claimedCount === totalCount;

  return {
    entries,
    unlockedCount,
    claimedCount,
    unclaimedCount,
    totalCount,
    allClaimed,
  };
}

export interface ClaimAchievementRewardInput {
  achievementId: string;
  meta: AchievementMetaState;
  level: number;
  discoveredSpecialIds: readonly string[];
  specialCards: readonly SpecialCardRuntime[];
  celebrities?: readonly CelebrityTemplate[];
  usedSerials?: Set<string>;
  rng?: () => number;
  now?: number;
}

export type ClaimAchievementRewardResult =
  | { ok: false; error: string }
  | {
      ok: true;
      achievement: AchievementDefinition;
      nextClaimedIds: string[];
      grantedGold: number;
      grantedPack?: { tier: PackTier; count: number };
      grantedCard?: HumanCard;
      isNewSpecial: boolean;
      canonicalSpecialId?: string;
    };

export function resolveClaimAchievementReward(
  input: ClaimAchievementRewardInput,
): ClaimAchievementRewardResult {
  const def = ACHIEVEMENT_MAP[input.achievementId];
  if (!def) {
    return { ok: false, error: '未找到对应成就条目' };
  }
  if (input.meta.claimedIds.includes(def.id)) {
    return { ok: false, error: '该成就奖励已领取' };
  }

  const progress = def.getProgress({
    stats: input.meta.stats,
    level: input.level,
    discoveredSpecialIds: input.discoveredSpecialIds,
  });
  if (progress < def.target) {
    return { ok: false, error: '尚未达成该成就条件' };
  }

  const rng = input.rng ?? Math.random;
  const now = input.now ?? Date.now();
  const nextClaimedIds = [...input.meta.claimedIds, def.id];

  switch (def.reward.type) {
    case 'gold':
      return {
        ok: true,
        achievement: def,
        nextClaimedIds,
        grantedGold: def.reward.amount,
        isNewSpecial: false,
      };
    case 'pack': {
      const cappedTier = resolveCappedPackRewardTier(def.reward.targetTier, input.level);
      return {
        ok: true,
        achievement: def,
        nextClaimedIds,
        grantedGold: 0,
        grantedPack: { tier: cappedTier, count: def.reward.count },
        isNewSpecial: false,
      };
    }
    case 'random_A': {
      const card = generateOrdinaryCard('A', {
        rng,
        now,
        usedSerials: input.usedSerials,
      });
      return {
        ok: true,
        achievement: def,
        nextClaimedIds,
        grantedGold: 0,
        grantedCard: card,
        isNewSpecial: false,
      };
    }
    case 'random_S': {
      const sPool = input.specialCards.filter(
        (c) => c.rarity === 'S' && c.drawable !== false,
      );
      if (sPool.length > 0) {
        const picked = pickRandom(sPool, rng);
        const serialNumber = generateUniqueSerialNumber(rng, input.usedSerials);
        const uid = createCardUid(`ach-${picked.id}`, rng, now);
        const isNewSpecial = !input.discoveredSpecialIds.includes(picked.id);
        const card = {
          ...specialCardToHumanCard(picked, {
            serialNumber,
            uid,
            quality: 'full',
            rng,
            obtainedAt: now,
          }),
          ...(isNewSpecial ? { isNew: true } : {}),
        };
        return {
          ok: true,
          achievement: def,
          nextClaimedIds,
          grantedGold: 0,
          grantedCard: card,
          isNewSpecial,
          canonicalSpecialId: picked.id,
        };
      }
      const legacyS = (input.celebrities ?? []).filter((c) => c.rarity === 'S');
      if (legacyS.length === 0) {
        return { ok: false, error: '特殊卡库尚未加载完成，请稍后再试' };
      }
      const picked = pickRandom(legacyS, rng);
      const serialNumber = generateUniqueSerialNumber(rng, input.usedSerials);
      const uid = createCardUid(`ach-${picked.id}`, rng, now);
      const isNewSpecial = !input.discoveredSpecialIds.includes(picked.id);
      const card: HumanCard = {
        ...templateToHumanCard(picked, serialNumber, uid),
        obtainedAt: now,
        ...(isNewSpecial ? { isNew: true } : {}),
      };
      return {
        ok: true,
        achievement: def,
        nextClaimedIds,
        grantedGold: 0,
        grantedCard: card,
        isNewSpecial,
        canonicalSpecialId: picked.id,
      };
    }
    case 'special_card': {
      const targetId = def.reward.templateId;
      const tpl = input.specialCards.find((c) => c.id === targetId);
      if (tpl) {
        const serialNumber = generateUniqueSerialNumber(rng, input.usedSerials);
        const uid = createCardUid(`ach-${tpl.id}`, rng, now);
        const isNewSpecial = !input.discoveredSpecialIds.includes(tpl.id);
        const card = {
          ...specialCardToHumanCard(tpl, {
            serialNumber,
            uid,
            quality: 'full',
            rng,
            obtainedAt: now,
          }),
          ...(isNewSpecial ? { isNew: true } : {}),
        };
        return {
          ok: true,
          achievement: def,
          nextClaimedIds,
          grantedGold: 0,
          grantedCard: card,
          isNewSpecial,
          canonicalSpecialId: tpl.id,
        };
      }
      const legacyTpl = (input.celebrities ?? []).find((c) => c.id === targetId);
      if (!legacyTpl) {
        return { ok: false, error: `特殊卡模板 ${targetId} 尚未加载完成，请稍后再试` };
      }
      const serialNumber = generateUniqueSerialNumber(rng, input.usedSerials);
      const uid = createCardUid(`ach-${legacyTpl.id}`, rng, now);
      const isNewSpecial = !input.discoveredSpecialIds.includes(legacyTpl.id);
      const card: HumanCard = {
        ...templateToHumanCard(legacyTpl, serialNumber, uid),
        obtainedAt: now,
        ...(isNewSpecial ? { isNew: true } : {}),
      };
      return {
        ok: true,
        achievement: def,
        nextClaimedIds,
        grantedGold: 0,
        grantedCard: card,
        isNewSpecial,
        canonicalSpecialId: legacyTpl.id,
      };
    }
  }
}
