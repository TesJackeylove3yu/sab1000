import { create } from 'zustand';
import { createInitialPackInventory, INITIAL_GOLD } from '../data/packs';
import {
  buildCollectionIndex,
  CollectionIndex,
  createEmptyCollectionIndex,
  prependCardsWithIndex,
  removeUidsWithIndex,
  setLockOnUidsWithIndex,
} from '../engine/collectionIndex';
import { openPackTenPull } from '../engine/gacha';
import { encodeGiftCard, decodeGiftCard, GiftCodeError } from '../engine/giftCodec';
import {
  ClaimAchievementRewardResult,
  createDefaultAchievementMeta,
  getTotalPackCount,
  isGeniusOrdinaryCard,
  isZeroAgeSpecialCard,
  resolveClaimAchievementReward,
  sanitizeAchievementMeta,
  syncAchievementStatsSnapshot,
} from '../engine/achievements';
import { applyXpGain, getXpForNextLevel, XP_CURVE_VERSION } from '../engine/leveling';
import { isCardSellable } from '../engine/pricing';
import { createCardUid, generateUniqueSerialNumber, pickRandom } from '../engine/randomUtils';
import { executeSynthesis } from '../engine/synthesis';
import {
  buyAllShopSlots,
  BuyAllShopSlotsResult,
  buyShopSlot,
  BuyShopSlotResult,
  createInitialShopState,
  getShopSlotCount,
  refreshShop,
  RefreshShopResult,
  rollShopPackPrice,
  rollShopPackTier,
  syncShopFreeRefreshes,
  toggleShopSlotLock,
} from '../engine/shop';
import { authService, createGuestSession } from '../services/authService';
import {
  resolveCanonicalCelebrityId,
  syncCardsWithCelebrityLibrary,
  syncDiscoveredSpecialIds,
  templateToHumanCard,
} from '../services/celebrityLoader';
import { FALLBACK_ORDINARY_POOL, setActiveOrdinaryPool } from '../services/ordinaryLoader';
import {
  createEmptySpecialLibraryIndex,
  hydrateCollectionWithSpecialIndex,
  resolveCanonicalSpecialId,
  specialCardToHumanCard,
  SpecialLibraryIndex,
  syncDiscoveredIdsWithSpecialLibrary,
  toStoredCollectionItems,
} from '../services/specialLoader';
import { playCardFlip, playLevelUp, playPackSelect, playSellCoin, setSfxMuted } from '../services/sfx';
import {
  applyQualityToDom,
  loadSavedQualityMode,
  resolveEffectiveQuality,
  saveQualityMode,
  stepDowngradeQuality,
} from '../services/qualityManager';
import { QualityMode, QualityTier } from '../types/quality';
import { AchievementMetaState } from '../types/achievement';
import {
  ActivePullSession,
  AuthResult,
  AuthSession,
  CollectionDeltaHint,
  LegendaryRevealItem,
  NavTab,
  PlayerCollectionSaveState,
  PlayerMetaSaveState,
  PlayerSaveState,
  StoredCollectionItem,
} from '../types/account';
import { CelebrityTemplate, CoreStats, HumanCard, PackTier } from '../types/card';
import { OrdinaryPoolBundle } from '../types/ordinaryPool';
import { PackInventory, ShopSlot, ShopState } from '../types/shop';
import { SpecialCardRuntime, SpecialCardsManifest } from '../types/specialCard';

export type { ActivePullSession, LegendaryRevealItem, NavTab } from '../types/account';

export interface SellCurrentCardResult {
  sold: boolean;
  blockedByS: boolean;
  goldEarned: number;
}

export interface SellAllResult {
  soldCount: number;
  goldEarned: number;
  blockedOnlyS: boolean;
}

export interface BatchSellResult {
  soldCount: number;
  goldEarned: number;
  skippedSCount: number;
}

export type GiftCardActionResult =
  | { ok: true; code: string; card: HumanCard }
  | { ok: false; error: string };

export type RedeemGiftActionResult =
  | { ok: true; card: HumanCard }
  | { ok: false; error: string };

export type SynthesizeActionResult =
  | { ok: false; error: string }
  | {
      ok: true;
      succeeded: true;
      costGold: number;
      resultCard: HumanCard;
      rewardedType: 'new-special' | 'completed-fallback-d';
    }
  | {
      ok: true;
      succeeded: false;
      costGold: number;
    };

const FALLBACK_DEMO_S: CelebrityTemplate = {
  id: 'isaac-newton',
  rarity: 'S',
  name: '艾萨克·牛顿',
  originalName: 'Isaac Newton',
  gender: '男',
  era: '近代',
  civilization: '英国',
  occupation: '物理学家',
  shortBio: '用微积分与万有引力重写宇宙法则的人',
  domainName: '物理学',
  domainRank: 1,
  birthDate: '1643年1月',
  deathDate: '1727年3月',
  ageDisplay: '44岁',
  remainingLifespan: '剩余40年',
  stats: { physique: 68, intellect: 100, appearance: 64, wealth: 78, fame: 100, luck: 74 },
  talents: [
    { name: '万有引力', grade: 'S' },
    { name: '微积分奠基', grade: 'S' },
    { name: '经典力学', grade: 'A' },
    { name: '光学先驱', grade: 'A' },
    { name: '皇家造币督办', grade: 'B' },
    { name: '孤傲执拗', grade: 'C' },
  ],
  totalScore: 99,
  customXp: 600,
  customGold: 0,
};

const FALLBACK_DEMO_F: CelebrityTemplate = {
  id: 'ea-nasir',
  rarity: 'F',
  name: '埃阿·纳西尔',
  originalName: 'Ea-nāṣir',
  gender: '男',
  era: '上古',
  civilization: '乌尔城邦',
  occupation: '铜锭商人',
  shortBio: '人类史上首位被泥板差评千年的奸商',
  birthDate: '公元前1780年',
  deathDate: '公元前1725年',
  ageDisplay: '40岁',
  remainingLifespan: '剩余15年',
  stats: { physique: 46, intellect: 54, appearance: 38, wealth: 62, fame: 82, luck: 41 },
  talents: [
    { name: '以次充好', grade: 'F' },
    { name: '差评收藏', grade: 'B' },
    { name: '拖延敷衍', grade: 'F' },
    { name: '契约精神零', grade: 'F' },
  ],
  totalScore: 14,
  customXp: 320,
  customGold: 0,
};

export interface ProfileViewPrefs {
  specialOnly: boolean;
  lockedOnly: boolean;
  subFilter: 'all' | 'S' | 'F' | 'ordinary' | 'A' | 'B' | 'C' | 'D';
  sortKey:
    | 'obtainedAt'
    | 'rarity'
    | 'totalScore'
    | 'domainRank'
    | 'goldValue'
    | keyof CoreStats;
  sortAsc: boolean;
}

export interface SynthesisViewPrefs {
  slotUids: string[];
  rarityFilter: 'all' | 'S' | 'F';
  dupOnly: boolean;
}

function createDefaultProfilePrefs(): ProfileViewPrefs {
  return {
    specialOnly: false,
    lockedOnly: false,
    subFilter: 'all',
    sortKey: 'obtainedAt',
    sortAsc: false,
  };
}

function createDefaultSynthesisPrefs(): SynthesisViewPrefs {
  return {
    slotUids: [],
    rarityFilter: 'all',
    dupOnly: false,
  };
}

export interface GameStoreState {
  celebrities: CelebrityTemplate[];
  specialIndex: SpecialLibraryIndex;
  specialCards: SpecialCardRuntime[];
  specialManifest: SpecialCardsManifest | null;
  ordinaryPool: OrdinaryPoolBundle;
  level: number;
  currentXp: number;
  xpToNextLevel: number;
  gold: number;
  pityCounter: number;
  pityNewSCounter: number;
  specialDupStreak: number;
  packInventory: PackInventory;
  collection: HumanCard[];
  collectionIndex: CollectionIndex;
  discoveredSpecialIds: string[];
  xpCurveVersion: number;
  achievementMeta: AchievementMetaState;
  shop: ShopState;
  sfxMuted: boolean;
  activePull: ActivePullSession | null;
  legendaryQueue: LegendaryRevealItem[];
  activeTab: NavTab;
  packSelectedTier: PackTier;
  profilePrefs: ProfileViewPrefs;
  synthesisPrefs: SynthesisViewPrefs;
  authSession: AuthSession;
  knownAccounts: string[];
  hydrated: boolean;
  qualityMode: QualityMode;
  effectiveQuality: QualityTier;

  setCelebrities: (templates: CelebrityTemplate[]) => void;
  setSpecialLibrary: (index: SpecialLibraryIndex) => void;
  setOrdinaryPool: (pool: OrdinaryPoolBundle) => void;
  setActiveTab: (tab: NavTab) => void;
  setPackSelectedTier: (tier: PackTier) => void;
  setQualityMode: (mode: QualityMode) => void;
  downgradeAutoQuality: () => void;
  setProfilePrefs: (
    updater: Partial<ProfileViewPrefs> | ((prev: ProfileViewPrefs) => ProfileViewPrefs),
  ) => void;
  setSynthesisPrefs: (
    updater: Partial<SynthesisViewPrefs> | ((prev: SynthesisViewPrefs) => SynthesisViewPrefs),
  ) => void;
  toggleSfxMuted: () => void;
  grantPracticePacks: (tier: PackTier, count?: number) => void;
  openPack: (tier: PackTier) => boolean;
  advancePullCard: () => HumanCard | null;
  sellCurrentPullCard: () => SellCurrentCardResult;
  sellAllInSummary: () => SellAllResult;
  completeActivePull: () => void;
  shiftLegendaryQueue: () => void;
  triggerLegendaryDemo: (rarity: 'S' | 'F') => void;

  // 商店 Actions
  buyShopSlotAction: (slotIndex: number) => BuyShopSlotResult;
  buyAllShopSlotsAction: () => BuyAllShopSlotsResult;
  toggleShopSlotLockAction: (slotIndex: number) => void;
  refreshShopAction: (now?: number) => RefreshShopResult;
  syncShopTimers: (now?: number) => void;

  // 库存售卖与锁定 Actions
  toggleCardLock: (uid: string) => boolean;
  lockCards: (uids: readonly string[]) => number;
  sellCollectionCard: (uid: string) => SellCurrentCardResult;
  sellCollectionCards: (uids: readonly string[]) => BatchSellResult;
  sellSelectedInSummary: (uids: readonly string[]) => BatchSellResult;
  giftCollectionCard: (uid: string) => GiftCardActionResult;
  redeemGiftCode: (code: string) => RedeemGiftActionResult;

  // 合成 Action
  synthesizeCardsAction: (uids: readonly string[]) => SynthesizeActionResult;

  // 成就 Action
  claimAchievementAction: (achievementId: string) => ClaimAchievementRewardResult;

  // 持久化与账号 Actions
  hydrateFromStorage: () => Promise<void>;
  registerAccount: (username: string, password: string) => Promise<AuthResult>;
  loginAccount: (username: string, password: string) => Promise<AuthResult>;
  changeAccountPassword: (oldPassword: string, newPassword: string) => Promise<AuthResult>;
  logoutAccount: () => Promise<AuthResult>;
  flushPendingSave: () => Promise<void>;
  resetStore: () => void;
}

function createInitialStoreValues() {
  const qualityMode = loadSavedQualityMode();
  const effectiveQuality = resolveEffectiveQuality(qualityMode);
  applyQualityToDom(effectiveQuality);
  return {
    celebrities: [] as CelebrityTemplate[],
    specialIndex: createEmptySpecialLibraryIndex(),
    specialCards: [] as SpecialCardRuntime[],
    specialManifest: null as SpecialCardsManifest | null,
    ordinaryPool: FALLBACK_ORDINARY_POOL,
    level: 1,
    currentXp: 0,
    xpToNextLevel: getXpForNextLevel(1),
    gold: INITIAL_GOLD,
    pityCounter: 0,
    pityNewSCounter: 0,
    specialDupStreak: 0,
    packInventory: createInitialPackInventory(),
    collection: [] as HumanCard[],
    collectionIndex: createEmptyCollectionIndex(),
    discoveredSpecialIds: [] as string[],
    xpCurveVersion: XP_CURVE_VERSION,
    achievementMeta: createDefaultAchievementMeta(),
    shop: createInitialShopState(1),
    sfxMuted: false,
    activePull: null as ActivePullSession | null,
    legendaryQueue: [] as LegendaryRevealItem[],
    activeTab: 'pack' as NavTab,
    packSelectedTier: 'white' as PackTier,
    profilePrefs: createDefaultProfilePrefs(),
    synthesisPrefs: createDefaultSynthesisPrefs(),
    authSession: createGuestSession(),
    knownAccounts: [] as string[],
    hydrated: false,
    qualityMode,
    effectiveQuality,
  };
}

function syncShopSlotCount(shop: ShopState, level: number): ShopState {
  const targetCount = getShopSlotCount(level);
  if (shop.slots.length === targetCount) {
    return shop;
  }
  const nextSlots: ShopSlot[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const existing = shop.slots[i];
    if (existing) {
      nextSlots.push({ ...existing, slotIndex: i });
    } else {
      const tier = rollShopPackTier(level);
      nextSlots.push({
        slotIndex: i,
        tier,
        priceGold: rollShopPackPrice(tier),
        locked: false,
        soldOut: false,
      });
    }
  }
  return {
    ...shop,
    slots: nextSlots,
  };
}

function extractPlayerMeta(state: GameStoreState): PlayerMetaSaveState {
  return {
    version: 2,
    level: state.level,
    currentXp: state.currentXp,
    gold: state.gold,
    pityNewSCounter: state.pityNewSCounter,
    specialDupStreak: state.specialDupStreak,
    packInventory: state.packInventory,
    shop: state.shop,
    activePull: state.activePull,
    legendaryQueue: state.legendaryQueue,
    discoveredSpecialIds: state.discoveredSpecialIds,
    xpCurveVersion: state.xpCurveVersion,
    achievementMeta: state.achievementMeta,
    updatedAt: Date.now(),
  };
}

function extractPlayerCollection(state: GameStoreState): PlayerCollectionSaveState {
  return {
    version: 2,
    items: toStoredCollectionItems(state.collection, state.specialIndex),
    updatedAt: Date.now(),
  };
}

function extractPlayerSave(state: GameStoreState): PlayerSaveState {
  const storedCollection = toStoredCollectionItems(state.collection, state.specialIndex);
  return {
    version: 2,
    level: state.level,
    currentXp: state.currentXp,
    gold: state.gold,
    pityCounter: state.pityNewSCounter,
    pityNewSCounter: state.pityNewSCounter,
    specialDupStreak: state.specialDupStreak,
    packInventory: state.packInventory,
    collection: state.collection,
    storedCollection,
    discoveredSpecialIds: state.discoveredSpecialIds,
    xpCurveVersion: state.xpCurveVersion,
    achievementMeta: state.achievementMeta,
    shop: state.shop,
    activePull: state.activePull,
    legendaryQueue: state.legendaryQueue,
    updatedAt: Date.now(),
  };
}

function applySaveStatePatch(
  save: PlayerSaveState,
  now: number = Date.now(),
  celebrities: readonly CelebrityTemplate[] = [],
  specialIndex: SpecialLibraryIndex = createEmptySpecialLibraryIndex(),
): { patch: Partial<GameStoreState>; syncedMeta: boolean; syncedCollection: boolean } {
  const syncedShop = syncShopSlotCount(syncShopFreeRefreshes(save.shop, now), save.level);
  const rawStoredItems: StoredCollectionItem[] = save.storedCollection ?? save.collection;
  const hasNewPool = specialIndex.cards.length > 0;

  let hydratedCollection: HumanCard[];
  let collectionIdMigrated = false;

  if (hasNewPool || rawStoredItems.some((item) => item.isCelebrity && !('stats' in item))) {
    const res = hydrateCollectionWithSpecialIndex(rawStoredItems, specialIndex);
    hydratedCollection = res.cards;
    collectionIdMigrated = res.changed;
    if (!hasNewPool && celebrities.length > 0) {
      const legacySync = syncCardsWithCelebrityLibrary(hydratedCollection, celebrities);
      hydratedCollection = legacySync.cards;
      collectionIdMigrated = collectionIdMigrated || legacySync.changed;
    }
  } else {
    const legacySync = syncCardsWithCelebrityLibrary(save.collection, celebrities);
    hydratedCollection = legacySync.cards;
    collectionIdMigrated = legacySync.changed;
  }

  let nextActivePull = save.activePull;
  let activePullChanged = false;
  if (save.activePull) {
    if (hasNewPool) {
      const pullHydrated = hydrateCollectionWithSpecialIndex(save.activePull.cards, specialIndex);
      nextActivePull = { ...save.activePull, cards: pullHydrated.cards };
      activePullChanged = pullHydrated.changed;
    } else {
      const legacyPullSync = syncCardsWithCelebrityLibrary(save.activePull.cards, celebrities);
      if (legacyPullSync.changed) {
        nextActivePull = { ...save.activePull, cards: legacyPullSync.cards };
        activePullChanged = true;
      }
    }
  }

  let nextQueue = save.legendaryQueue;
  let queueChanged = false;
  if (save.legendaryQueue.length > 0) {
    if (hasNewPool) {
      const qHydrated = hydrateCollectionWithSpecialIndex(
        save.legendaryQueue.map((item) => item.card),
        specialIndex,
      );
      nextQueue = save.legendaryQueue.map((item, idx) => ({
        ...item,
        card: qHydrated.cards[idx]!,
      }));
      queueChanged = qHydrated.changed;
    } else {
      const legacyQSync = syncCardsWithCelebrityLibrary(
        save.legendaryQueue.map((item) => item.card),
        celebrities,
      );
      if (legacyQSync.changed) {
        nextQueue = save.legendaryQueue.map((item, idx) => ({
          ...item,
          card: legacyQSync.cards[idx]!,
        }));
        queueChanged = true;
      }
    }
  }

  const hadDiscoveredField = Array.isArray(save.discoveredSpecialIds);
  const rawDiscovered = hadDiscoveredField
    ? save.discoveredSpecialIds!
    : Array.from(
        new Set(
          [
            ...hydratedCollection,
            ...(nextActivePull?.cards ?? []),
            ...nextQueue.map((item) => item.card),
          ]
            .filter(
              (c) =>
                c.isCelebrity &&
                typeof c.templateId === 'string' &&
                c.templateId.trim().length > 0,
            )
            .map((c) => c.templateId!.trim()),
        ),
      );
  const discoveredSync = hasNewPool
    ? syncDiscoveredIdsWithSpecialLibrary(rawDiscovered, specialIndex)
    : syncDiscoveredSpecialIds(rawDiscovered, celebrities);

  const resolvedPity = save.pityNewSCounter ?? save.pityCounter ?? 0;
  const resolvedStreak = save.specialDupStreak ?? 0;
  const nextIndex = registerCollectionIndex(hydratedCollection);
  const rawAchMeta = sanitizeAchievementMeta(save.achievementMeta);
  const syncedAchMeta = syncAchievementStatsSnapshot(rawAchMeta, {
    gold: save.gold,
    packInventory: save.packInventory,
    collection: hydratedCollection,
    paidRefreshCount: syncedShop.paidRefreshCount,
  });
  const achChanged = syncedAchMeta !== rawAchMeta;

  return {
    patch: {
      level: save.level,
      currentXp: save.currentXp,
      xpToNextLevel: getXpForNextLevel(save.level),
      gold: save.gold,
      pityCounter: resolvedPity,
      pityNewSCounter: resolvedPity,
      specialDupStreak: resolvedStreak,
      packInventory: save.packInventory,
      collection: hydratedCollection,
      collectionIndex: nextIndex,
      discoveredSpecialIds: discoveredSync.ids,
      xpCurveVersion: XP_CURVE_VERSION,
      achievementMeta: syncedAchMeta,
      shop: syncedShop,
      activePull: nextActivePull,
      legendaryQueue: nextQueue,
    },
    syncedMeta:
      activePullChanged ||
      queueChanged ||
      discoveredSync.changed ||
      !hadDiscoveredField ||
      achChanged,
    syncedCollection: collectionIdMigrated,
  };
}

function stripTransientNew(card: HumanCard): HumanCard {
  if (!card.isNew) return card;
  const { isNew: _ignored, ...rest } = card;
  return rest;
}

function finalizePullToSummary(
  state: GameStoreState,
  session: ActivePullSession,
  nextSoldUids: string[],
  goldBonus: number,
): Partial<GameStoreState> {
  const soldSet = new Set(nextSoldUids);
  const keptPackCards = session.cards
    .filter((c) => !soldSet.has(c.uid))
    .map(stripTransientNew);

  const usedSerials = new Set(state.collectionIndex.usedSerials);
  for (const c of session.cards) {
    if (c.serialNumber) usedSerials.add(c.serialNumber);
  }

  const levelResult = applyXpGain(
    { level: state.level, currentXp: state.currentXp },
    session.gainedXp,
    {
      celebrities: state.celebrities,
      specialCards: state.specialCards,
      usedSerials,
    },
  );

  const nextInventory = { ...state.packInventory };
  for (const rewardTier of levelResult.rewardedPacks) {
    nextInventory[rewardTier] += 1;
  }

  if (levelResult.levelsGained > 0) {
    playLevelUp();
  }

  const discoveredSet = new Set(state.discoveredSpecialIds);
  let discoveredChanged = false;
  const nextQueue = [...state.legendaryQueue];
  const firstMilestone = Math.floor(state.level / 10) * 10 + 10;
  const milestoneCollectionCards: HumanCard[] = [];

  levelResult.milestoneCards.forEach((milestoneCard, idx) => {
    let revealCard = milestoneCard;
    if (milestoneCard.isCelebrity && milestoneCard.templateId) {
      const canonicalId =
        state.specialIndex.cards.length > 0
          ? resolveCanonicalSpecialId(milestoneCard.templateId, state.specialIndex)
          : resolveCanonicalCelebrityId(milestoneCard.templateId, state.celebrities);
      const isNew = !discoveredSet.has(canonicalId);
      if (isNew) {
        discoveredSet.add(canonicalId);
        discoveredChanged = true;
      }
      revealCard = { ...milestoneCard, isNew };
    }
    milestoneCollectionCards.push(stripTransientNew(revealCard));
    nextQueue.push({
      id: createCardUid('rev-mile'),
      card: revealCard,
      source: 'milestone',
      milestoneLevel: firstMilestone + idx * 10,
    });
  });

  const nextShop = syncShopSlotCount(state.shop, levelResult.level);

  const addedCards = [...milestoneCollectionCards, ...keptPackCards];
  const { collection: nextCollection, collectionIndex: nextIndex } = prependCardsWithIndex(
    state.collection,
    state.collectionIndex,
    addedCards,
  );
  registerCollectionIndex(nextCollection, nextIndex);
  markDirtyAddedUids(addedCards.map((c) => c.uid));

  const nextGold = state.gold + goldBonus;
  const milestoneZeroAge = levelResult.milestoneCards.some((c) => isZeroAgeSpecialCard(c));
  const totalPacksAfter = getTotalPackCount(nextInventory);
  const prevAch = state.achievementMeta;
  const nextAchStats = {
    ...prevAch.stats,
    maxGoldHeld: Math.max(prevAch.stats.maxGoldHeld, nextGold),
    maxPacksHeld: Math.max(prevAch.stats.maxPacksHeld, totalPacksAfter),
    hadZeroAgeSpecial: prevAch.stats.hadZeroAgeSpecial || milestoneZeroAge,
  };
  const nextAchievementMeta =
    nextAchStats.maxGoldHeld !== prevAch.stats.maxGoldHeld ||
    nextAchStats.maxPacksHeld !== prevAch.stats.maxPacksHeld ||
    nextAchStats.hadZeroAgeSpecial !== prevAch.stats.hadZeroAgeSpecial
      ? { ...prevAch, stats: nextAchStats }
      : prevAch;

  return {
    level: levelResult.level,
    currentXp: levelResult.currentXp,
    xpToNextLevel: levelResult.xpToNextLevel,
    gold: nextGold,
    packInventory: nextInventory,
    collection: nextCollection,
    collectionIndex: nextIndex,
    discoveredSpecialIds: discoveredChanged
      ? Array.from(discoveredSet)
      : state.discoveredSpecialIds,
    achievementMeta: nextAchievementMeta,
    shop: nextShop,
    legendaryQueue: nextQueue,
    activePull: {
      ...session,
      inSummary: true,
      soldUids: nextSoldUids,
      settledXp: true,
      rewardedPacks: levelResult.rewardedPacks,
      newLevel: levelResult.level,
      levelsGained: levelResult.levelsGained,
      milestoneCount: levelResult.milestoneCards.length,
    },
  };
}

const AUTO_SAVE_DEBOUNCE_MS = 500;
const IDLE_SAVE_TIMEOUT_MS = 1000;

let writeQueue: Promise<void> = Promise.resolve();
let persistDebounceId: number | null = null;
let persistIdleId: number | null = null;
let hasDirtyMeta = false;
let hasDirtyCollection = false;
let dirtyAddedUids = new Set<string>();
let dirtyRemovedUids = new Set<string>();
let collectionNeedsFullSync = false;
let hydratingTask: Promise<void> | null = null;
let suppressAutoSave = false;
let saveLifecycleBound = false;

const collectionIndexCache = new WeakMap<readonly HumanCard[], CollectionIndex>();

function registerCollectionIndex(
  collection: readonly HumanCard[],
  existing?: CollectionIndex,
): CollectionIndex {
  const index = existing ?? buildCollectionIndex(collection);
  collectionIndexCache.set(collection, index);
  return index;
}

function markDirtyAddedUids(uids: readonly string[]): void {
  for (const uid of uids) {
    dirtyRemovedUids.delete(uid);
    dirtyAddedUids.add(uid);
  }
}

function markDirtyRemovedUids(uids: readonly string[]): void {
  for (const uid of uids) {
    dirtyAddedUids.delete(uid);
    dirtyRemovedUids.add(uid);
  }
}

function consumeCollectionDeltaHint(): CollectionDeltaHint {
  if (collectionNeedsFullSync || (dirtyAddedUids.size === 0 && dirtyRemovedUids.size === 0)) {
    collectionNeedsFullSync = false;
    dirtyAddedUids.clear();
    dirtyRemovedUids.clear();
    return { fullSync: true };
  }
  const delta: CollectionDeltaHint = {
    addedOrUpdatedUids: Array.from(dirtyAddedUids),
    removedUids: Array.from(dirtyRemovedUids),
  };
  dirtyAddedUids.clear();
  dirtyRemovedUids.clear();
  return delta;
}

function clearScheduledSaveTimers(): void {
  if (typeof window === 'undefined') return;
  if (persistDebounceId !== null) {
    window.clearTimeout(persistDebounceId);
    persistDebounceId = null;
  }
  if (persistIdleId !== null) {
    if (typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(persistIdleId);
    } else {
      window.clearTimeout(persistIdleId);
    }
    persistIdleId = null;
  }
}

function enqueueSplitPersist(
  session: AuthSession,
  state: GameStoreState,
  opts: { meta: boolean; collection: boolean; delta?: CollectionDeltaHint },
): Promise<void> {
  if (!opts.meta && !opts.collection) {
    return writeQueue;
  }
  const metaSnap = opts.meta ? extractPlayerMeta(state) : null;
  const colSnap = opts.collection ? extractPlayerCollection(state) : null;
  const deltaHint = opts.collection ? opts.delta : undefined;

  writeQueue = writeQueue
    .catch(() => {
      // 前一次写入失败不阻断后续队列
    })
    .then(async () => {
      const tasks: Promise<void>[] = [];
      if (metaSnap && authService.saveMetaState) {
        tasks.push(authService.saveMetaState(session, metaSnap));
      }
      if (colSnap) {
        if (authService.saveCollectionIncremental) {
          tasks.push(
            authService.saveCollectionIncremental(
              session,
              colSnap.items,
              deltaHint,
              colSnap.updatedAt,
            ),
          );
        } else if (authService.saveCollectionState) {
          tasks.push(authService.saveCollectionState(session, colSnap));
        }
      }
      if (tasks.length > 0) {
        await Promise.all(tasks);
      } else {
        await authService.saveCurrentState(session, extractPlayerSave(state), {
          skipSanitize: true,
        });
      }
    });
  return writeQueue;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  ...createInitialStoreValues(),

  setCelebrities: (templates) => {
    const state = get();
    const collectionSync = syncCardsWithCelebrityLibrary(state.collection, templates);
    const activePullSync = state.activePull
      ? syncCardsWithCelebrityLibrary(state.activePull.cards, templates)
      : { cards: [], changed: false };
    const queueSync = syncCardsWithCelebrityLibrary(
      state.legendaryQueue.map((item) => item.card),
      templates,
    );
    const discoveredSync = syncDiscoveredSpecialIds(
      state.discoveredSpecialIds,
      templates,
    );

    const nextPatch: Partial<GameStoreState> = { celebrities: templates };
    if (collectionSync.changed) {
      nextPatch.collection = collectionSync.cards;
      nextPatch.collectionIndex = registerCollectionIndex(collectionSync.cards);
      collectionNeedsFullSync = true;
    }
    if (discoveredSync.changed) {
      nextPatch.discoveredSpecialIds = discoveredSync.ids;
    }
    if (state.activePull && activePullSync.changed) {
      nextPatch.activePull = {
        ...state.activePull,
        cards: activePullSync.cards,
      };
    }
    if (queueSync.changed) {
      nextPatch.legendaryQueue = state.legendaryQueue.map((item, idx) => ({
        ...item,
        card: queueSync.cards[idx]!,
      }));
    }
    set(nextPatch);
  },

  setSpecialLibrary: (index) => {
    const state = get();
    const collectionHydrated = hydrateCollectionWithSpecialIndex(state.collection, index);
    const pullHydrated = state.activePull
      ? hydrateCollectionWithSpecialIndex(state.activePull.cards, index)
      : { cards: [], changed: false };
    const queueHydrated =
      state.legendaryQueue.length > 0
        ? hydrateCollectionWithSpecialIndex(
            state.legendaryQueue.map((item) => item.card),
            index,
          )
        : { cards: [], changed: false };
    const discoveredSync = syncDiscoveredIdsWithSpecialLibrary(
      state.discoveredSpecialIds,
      index,
    );

    const nextPatch: Partial<GameStoreState> = {
      specialIndex: index,
      specialCards: index.cards,
      specialManifest: index.manifest,
    };
    if (state.collection.length > 0) {
      nextPatch.collection = collectionHydrated.cards;
      nextPatch.collectionIndex = registerCollectionIndex(collectionHydrated.cards);
    }
    if (discoveredSync.changed) {
      nextPatch.discoveredSpecialIds = discoveredSync.ids;
    }
    if (state.activePull) {
      nextPatch.activePull = {
        ...state.activePull,
        cards: pullHydrated.cards,
      };
    }
    if (state.legendaryQueue.length > 0) {
      nextPatch.legendaryQueue = state.legendaryQueue.map((item, idx) => ({
        ...item,
        card: queueHydrated.cards[idx]!,
      }));
    }

    // 若只是模板内容（名称/数值/portraitVersion）热更新且无旧 ID 迁移，不触发冷表重写 IndexedDB
    suppressAutoSave = true;
    set(nextPatch);
    suppressAutoSave = false;

    if (
      state.hydrated &&
      (discoveredSync.changed || collectionHydrated.changed || pullHydrated.changed || queueHydrated.changed)
    ) {
      void enqueueSplitPersist(state.authSession, get(), {
        meta: discoveredSync.changed || pullHydrated.changed || queueHydrated.changed,
        collection: collectionHydrated.changed,
        delta: collectionHydrated.changed ? { fullSync: true } : undefined,
      });
    }
  },

  setOrdinaryPool: (pool) => {
    setActiveOrdinaryPool(pool);
    set({ ordinaryPool: pool });
  },

  setActiveTab: (tab) => {
    const state = get();
    if (
      tab !== 'pack' &&
      state.activePull?.inSummary &&
      state.legendaryQueue.length === 0
    ) {
      set({ activeTab: tab, activePull: null });
      return;
    }
    set({ activeTab: tab });
  },

  setPackSelectedTier: (tier) => {
    set({ packSelectedTier: tier });
  },

  setQualityMode: (mode) => {
    saveQualityMode(mode);
    const nextEffective = resolveEffectiveQuality(mode);
    applyQualityToDom(nextEffective);
    set({ qualityMode: mode, effectiveQuality: nextEffective });
  },

  downgradeAutoQuality: () => {
    const state = get();
    if (state.qualityMode !== 'auto' || state.effectiveQuality === 'lite') {
      return;
    }
    const nextEffective = stepDowngradeQuality(state.effectiveQuality);
    applyQualityToDom(nextEffective);
    set({ effectiveQuality: nextEffective });
  },

  setProfilePrefs: (updater) => {
    set((state) => ({
      profilePrefs:
        typeof updater === 'function'
          ? updater(state.profilePrefs)
          : { ...state.profilePrefs, ...updater },
    }));
  },

  setSynthesisPrefs: (updater) => {
    set((state) => ({
      synthesisPrefs:
        typeof updater === 'function'
          ? updater(state.synthesisPrefs)
          : { ...state.synthesisPrefs, ...updater },
    }));
  },

  toggleSfxMuted: () => {
    const nextMuted = !get().sfxMuted;
    setSfxMuted(nextMuted);
    set({ sfxMuted: nextMuted });
  },

  grantPracticePacks: (tier, count = 5) => {
    const safeCount = Math.max(1, Math.floor(count));
    set((state) => {
      const nextInventory = {
        ...state.packInventory,
        [tier]: state.packInventory[tier] + safeCount,
      };
      const totalPacks = getTotalPackCount(nextInventory);
      return {
        packInventory: nextInventory,
        achievementMeta:
          totalPacks > state.achievementMeta.stats.maxPacksHeld
            ? {
                ...state.achievementMeta,
                stats: { ...state.achievementMeta.stats, maxPacksHeld: totalPacks },
              }
            : state.achievementMeta,
      };
    });
  },

  openPack: (tier) => {
    const state = get();
    if (state.packInventory[tier] < 1 || state.activePull !== null) {
      return false;
    }

    const usedSerials = state.collectionIndex.usedSerials;
    const pull = openPackTenPull({
      packTier: tier,
      level: state.level,
      pityCounter: state.pityNewSCounter,
      pityNewSCounter: state.pityNewSCounter,
      specialDupStreak: state.specialDupStreak,
      discoveredSpecialIds: state.discoveredSpecialIds,
      celebrities: state.celebrities,
      specialCards: state.specialCards,
      usedSerials,
    });

    const discoveredSet = new Set(state.discoveredSpecialIds);
    let discoveredChanged = false;
    const taggedCards = pull.cards.map((card) => {
      if (card.isCelebrity && card.templateId) {
        const canonicalId =
          state.specialIndex.cards.length > 0
            ? resolveCanonicalSpecialId(card.templateId, state.specialIndex)
            : resolveCanonicalCelebrityId(card.templateId, state.celebrities);
        const isNew = !discoveredSet.has(canonicalId);
        if (isNew) {
          discoveredSet.add(canonicalId);
          discoveredChanged = true;
        }
        return { ...card, isNew };
      }
      return card;
    });

    const firstCard = taggedCards[0]!;
    const nextQueue = [...state.legendaryQueue];
    if (firstCard.rarity === 'S' || firstCard.rarity === 'F') {
      nextQueue.push({
        id: createCardUid('rev-pack'),
        card: firstCard,
        source: 'pack',
      });
    } else {
      playCardFlip(firstCard.rarity);
    }

    const nextPityNewS = pull.nextPityNewSCounter ?? pull.nextPityCounter;
    const nextSpecialDupStreak = pull.nextSpecialDupStreak ?? state.specialDupStreak;
    const nextInventory = {
      ...state.packInventory,
      [tier]: state.packInventory[tier] - 1,
    };
    const totalPacksAfter = getTotalPackCount(nextInventory);
    let sInPack = 0;
    let fInPack = 0;
    let zeroAgeInPack = false;
    let geniusInPack = false;
    for (const c of taggedCards) {
      if (c.rarity === 'S') sInPack += 1;
      else if (c.rarity === 'F') fInPack += 1;
      if (isZeroAgeSpecialCard(c)) zeroAgeInPack = true;
      if (isGeniusOrdinaryCard(c)) geniusInPack = true;
    }
    const prevAch = state.achievementMeta;

    set({
      packInventory: nextInventory,
      pityCounter: nextPityNewS,
      pityNewSCounter: nextPityNewS,
      specialDupStreak: nextSpecialDupStreak,
      discoveredSpecialIds: discoveredChanged
        ? Array.from(discoveredSet)
        : state.discoveredSpecialIds,
      achievementMeta: {
        ...prevAch,
        stats: {
          ...prevAch.stats,
          packsOpenedTotal: prevAch.stats.packsOpenedTotal + 1,
          emptiedPacksAfterOpen: prevAch.stats.emptiedPacksAfterOpen || totalPacksAfter === 0,
          hadZeroAgeSpecial: prevAch.stats.hadZeroAgeSpecial || zeroAgeInPack,
          hadGeniusOrdinary: prevAch.stats.hadGeniusOrdinary || geniusInPack,
          hadSFInOnePack: prevAch.stats.hadSFInOnePack || (sInPack >= 1 && fInPack >= 1),
          hadTwoSInOnePack: prevAch.stats.hadTwoSInOnePack || sInPack >= 2,
          hadTwoFInOnePack: prevAch.stats.hadTwoFInOnePack || fInPack >= 2,
        },
      },
      legendaryQueue: nextQueue,
      activePull: {
        tier,
        cards: taggedCards,
        activeIndex: 0,
        inSummary: false,
        soldUids: [],
        settledXp: false,
        gainedXp: pull.totalXp,
        rewardedPacks: [],
        newLevel: state.level,
        levelsGained: 0,
        milestoneCount: 0,
      },
    });

    return true;
  },

  advancePullCard: () => {
    const state = get();
    const session = state.activePull;
    if (!session || session.inSummary) {
      return null;
    }

    if (session.activeIndex >= session.cards.length - 1) {
      set(finalizePullToSummary(state, session, session.soldUids, 0));
      return null;
    }

    const nextIndex = session.activeIndex + 1;
    const nextCard = session.cards[nextIndex]!;
    const nextQueue = [...state.legendaryQueue];

    if (nextCard.rarity === 'S' || nextCard.rarity === 'F') {
      nextQueue.push({
        id: createCardUid('rev-pack'),
        card: nextCard,
        source: 'pack',
      });
    } else {
      playCardFlip(nextCard.rarity);
    }

    set({
      legendaryQueue: nextQueue,
      activePull: {
        ...session,
        activeIndex: nextIndex,
      },
    });

    return nextCard;
  },

  sellCurrentPullCard: () => {
    const state = get();
    const session = state.activePull;
    if (!session || session.inSummary) {
      return { sold: false, blockedByS: false, goldEarned: 0 };
    }

    const currentCard = session.cards[session.activeIndex];
    if (!currentCard || currentCard.isLocked) {
      return { sold: false, blockedByS: false, goldEarned: 0 };
    }

    if (!isCardSellable(currentCard)) {
      return { sold: false, blockedByS: true, goldEarned: 0 };
    }

    const goldEarned = Math.max(0, currentCard.goldValue);
    const nextSoldUids = session.soldUids.includes(currentCard.uid)
      ? session.soldUids
      : [...session.soldUids, currentCard.uid];

    playSellCoin();

    if (session.activeIndex >= session.cards.length - 1) {
      const summaryPatch = finalizePullToSummary(state, session, nextSoldUids, goldEarned);
      if (currentCard.rarity === 'S') {
        const ach = summaryPatch.achievementMeta ?? state.achievementMeta;
        summaryPatch.achievementMeta = {
          ...ach,
          stats: { ...ach.stats, soldSCount: ach.stats.soldSCount + 1 },
        };
      }
      set(summaryPatch);
      return { sold: true, blockedByS: false, goldEarned };
    }

    const nextIndex = session.activeIndex + 1;
    const nextCard = session.cards[nextIndex]!;
    const nextQueue = [...state.legendaryQueue];

    if (nextCard.rarity === 'S' || nextCard.rarity === 'F') {
      nextQueue.push({
        id: createCardUid('rev-pack'),
        card: nextCard,
        source: 'pack',
      });
    } else {
      playCardFlip(nextCard.rarity);
    }

    const nextGold = state.gold + goldEarned;
    const isSoldS = currentCard.rarity === 'S';
    const prevAch = state.achievementMeta;
    set({
      gold: nextGold,
      achievementMeta: {
        ...prevAch,
        stats: {
          ...prevAch.stats,
          maxGoldHeld: Math.max(prevAch.stats.maxGoldHeld, nextGold),
          soldSCount: prevAch.stats.soldSCount + (isSoldS ? 1 : 0),
        },
      },
      legendaryQueue: nextQueue,
      activePull: {
        ...session,
        activeIndex: nextIndex,
        soldUids: nextSoldUids,
      },
    });

    return { sold: true, blockedByS: false, goldEarned };
  },

  sellAllInSummary: () => {
    const state = get();
    const session = state.activePull;
    if (!session || !session.inSummary) {
      return { soldCount: 0, goldEarned: 0, blockedOnlyS: false };
    }

    const soldSet = new Set(session.soldUids);
    const sellable = session.cards.filter(
      (c) => !soldSet.has(c.uid) && !c.isLocked && isCardSellable(c),
    );
    const hasUnsoldS = session.cards.some(
      (c) => !soldSet.has(c.uid) && !c.isLocked && !isCardSellable(c),
    );

    if (sellable.length === 0) {
      return { soldCount: 0, goldEarned: 0, blockedOnlyS: hasUnsoldS };
    }

    const goldEarned = sellable.reduce((sum, c) => sum + Math.max(0, c.goldValue), 0);
    const newlySoldSet = new Set(sellable.map((c) => c.uid));
    const nextSoldUids = [...session.soldUids, ...sellable.map((c) => c.uid)];

    playSellCoin();

    const { collection: nextCollection, collectionIndex: nextIndex } = removeUidsWithIndex(
      state.collection,
      state.collectionIndex,
      newlySoldSet,
    );
    registerCollectionIndex(nextCollection, nextIndex);
    markDirtyRemovedUids(Array.from(newlySoldSet));

    const soldSAdded = sellable.filter((c) => c.rarity === 'S').length;
    const nextGold = state.gold + goldEarned;
    const prevAch = state.achievementMeta;
    set({
      gold: nextGold,
      achievementMeta: {
        ...prevAch,
        stats: {
          ...prevAch.stats,
          maxGoldHeld: Math.max(prevAch.stats.maxGoldHeld, nextGold),
          soldSCount: prevAch.stats.soldSCount + soldSAdded,
        },
      },
      collection: nextCollection,
      collectionIndex: nextIndex,
      activePull: {
        ...session,
        soldUids: nextSoldUids,
      },
    });

    return { soldCount: sellable.length, goldEarned, blockedOnlyS: false };
  },

  completeActivePull: () => {
    set({ activePull: null });
  },

  shiftLegendaryQueue: () => {
    set((state) => ({
      legendaryQueue: state.legendaryQueue.slice(1),
    }));
  },

  triggerLegendaryDemo: (rarity) => {
    const state = get();
    const specialPool = state.specialCards.filter(
      (c) => c.rarity === rarity && c.drawable !== false,
    );
    const serial = generateUniqueSerialNumber();
    const uid = createCardUid(`demo-${rarity.toLowerCase()}`);

    let card: HumanCard;
    if (specialPool.length > 0) {
      const tpl = pickRandom(specialPool);
      card = specialCardToHumanCard(tpl, {
        serialNumber: serial,
        uid,
        quality: 'full',
      });
    } else {
      const pool = state.celebrities.filter((c) => c.rarity === rarity);
      const template =
        pool.length > 0
          ? pickRandom(pool)
          : rarity === 'S'
            ? FALLBACK_DEMO_S
            : FALLBACK_DEMO_F;
      card = {
        ...templateToHumanCard(template, serial, uid),
        obtainedAt: Date.now(),
      };
    }

    set((prev) => ({
      legendaryQueue: [
        ...prev.legendaryQueue,
        {
          id: createCardUid('rev-demo'),
          card,
          source: 'pack',
        },
      ],
    }));
  },

  buyShopSlotAction: (slotIndex) => {
    const state = get();
    const res = buyShopSlot(state.shop, slotIndex, state.gold);
    if (!res.success || !res.purchasedTier) {
      return res;
    }

    playSellCoin();
    const nextInventory = {
      ...state.packInventory,
      [res.purchasedTier]: state.packInventory[res.purchasedTier] + 1,
    };
    const totalPacks = getTotalPackCount(nextInventory);

    set({
      shop: res.shop,
      gold: res.gold,
      packInventory: nextInventory,
      achievementMeta:
        totalPacks > state.achievementMeta.stats.maxPacksHeld
          ? {
              ...state.achievementMeta,
              stats: { ...state.achievementMeta.stats, maxPacksHeld: totalPacks },
            }
          : state.achievementMeta,
    });

    return res;
  },

  buyAllShopSlotsAction: () => {
    const state = get();
    const res = buyAllShopSlots(state.shop, state.gold);
    if (!res.success || res.purchasedCount === 0) {
      return res;
    }

    const nextInventory = { ...state.packInventory };
    for (const tier of res.purchasedTiers) {
      nextInventory[tier] += 1;
    }

    playSellCoin();
    const totalPacks = getTotalPackCount(nextInventory);
    set({
      shop: res.shop,
      gold: res.gold,
      packInventory: nextInventory,
      achievementMeta:
        totalPacks > state.achievementMeta.stats.maxPacksHeld
          ? {
              ...state.achievementMeta,
              stats: { ...state.achievementMeta.stats, maxPacksHeld: totalPacks },
            }
          : state.achievementMeta,
    });

    return res;
  },

  toggleShopSlotLockAction: (slotIndex) => {
    playPackSelect();
    set((state) => ({
      shop: toggleShopSlotLock(state.shop, slotIndex),
    }));
  },

  refreshShopAction: (now = Date.now()) => {
    const state = get();
    const res = refreshShop(state.shop, state.level, state.gold, now);
    if (res.success) {
      playPackSelect();
      const prevAch = state.achievementMeta;
      const nextPaidCost = !res.usedFreeRefresh
        ? Math.max(prevAch.stats.maxPaidRefreshCost, res.goldSpent)
        : prevAch.stats.maxPaidRefreshCost;
      set({
        shop: res.shop,
        gold: res.gold,
        achievementMeta:
          nextPaidCost !== prevAch.stats.maxPaidRefreshCost
            ? { ...prevAch, stats: { ...prevAch.stats, maxPaidRefreshCost: nextPaidCost } }
            : prevAch,
      });
    } else if (res.shop !== state.shop) {
      set({ shop: res.shop });
    }
    return res;
  },

  syncShopTimers: (now = Date.now()) => {
    const state = get();
    const synced = syncShopSlotCount(syncShopFreeRefreshes(state.shop, now), state.level);
    if (synced !== state.shop) {
      set({ shop: synced });
    }
  },

  toggleCardLock: (uid) => {
    const state = get();
    const targetInCol = state.collectionIndex.byUid[uid];
    const target =
      targetInCol ??
      state.activePull?.cards.find((c) => c.uid === uid);
    if (!target) {
      return false;
    }
    const nextLocked = !Boolean(target.isLocked);
    playPackSelect();

    let nextCollection = state.collection;
    let nextIndex = state.collectionIndex;
    if (targetInCol) {
      const lockedRes = setLockOnUidsWithIndex(
        state.collection,
        state.collectionIndex,
        new Map([[uid, nextLocked]]),
      );
      nextCollection = lockedRes.collection;
      nextIndex = lockedRes.collectionIndex;
      registerCollectionIndex(nextCollection, nextIndex);
      if (lockedRes.changedUids.length > 0) {
        markDirtyAddedUids(lockedRes.changedUids);
      }
    }

    const nextActivePull =
      state.activePull && state.activePull.cards.some((c) => c.uid === uid)
        ? {
            ...state.activePull,
            cards: state.activePull.cards.map((c) =>
              c.uid === uid ? { ...c, isLocked: nextLocked } : c,
            ),
          }
        : state.activePull;

    const prevAch = state.achievementMeta;
    set({
      collection: nextCollection,
      collectionIndex: nextIndex,
      activePull: nextActivePull,
      achievementMeta:
        nextLocked && !prevAch.stats.lockedCardOnce
          ? { ...prevAch, stats: { ...prevAch.stats, lockedCardOnce: true } }
          : prevAch,
    });
    return nextLocked;
  },

  lockCards: (uids) => {
    const uidSet = new Set(uids);
    if (uidSet.size === 0) return 0;
    const state = get();
    const lockUpdates = new Map<string, boolean>();
    for (const uid of uidSet) {
      const c = state.collectionIndex.byUid[uid];
      if (c && !c.isLocked) {
        lockUpdates.set(uid, true);
      }
    }

    const lockedRes = setLockOnUidsWithIndex(
      state.collection,
      state.collectionIndex,
      lockUpdates,
    );
    const changedCount = lockedRes.changedUids.length;
    if (changedCount > 0) {
      registerCollectionIndex(lockedRes.collection, lockedRes.collectionIndex);
      markDirtyAddedUids(lockedRes.changedUids);
    }

    let activePullChanged = false;
    const nextActivePull = state.activePull
      ? {
          ...state.activePull,
          cards: state.activePull.cards.map((c) => {
            if (uidSet.has(c.uid) && !c.isLocked) {
              activePullChanged = true;
              return { ...c, isLocked: true };
            }
            return c;
          }),
        }
      : null;

    if (changedCount === 0 && !activePullChanged) {
      return 0;
    }

    playPackSelect();
    const prevAch = state.achievementMeta;
    set({
      collection: changedCount > 0 ? lockedRes.collection : state.collection,
      collectionIndex: changedCount > 0 ? lockedRes.collectionIndex : state.collectionIndex,
      activePull: activePullChanged ? nextActivePull : state.activePull,
      achievementMeta: !prevAch.stats.lockedCardOnce
        ? { ...prevAch, stats: { ...prevAch.stats, lockedCardOnce: true } }
        : prevAch,
    });
    return Math.max(changedCount, activePullChanged ? uidSet.size : 0);
  },

  sellCollectionCard: (uid) => {
    const state = get();
    const target = state.collectionIndex.byUid[uid];
    if (!target || target.isLocked) {
      return { sold: false, blockedByS: false, goldEarned: 0 };
    }
    if (!isCardSellable(target)) {
      return { sold: false, blockedByS: true, goldEarned: 0 };
    }
    const goldEarned = Math.max(0, target.goldValue);
    playSellCoin();
    const { collection: nextCollection, collectionIndex: nextIndex } = removeUidsWithIndex(
      state.collection,
      state.collectionIndex,
      new Set([uid]),
    );
    registerCollectionIndex(nextCollection, nextIndex);
    markDirtyRemovedUids([uid]);
    const nextGold = state.gold + goldEarned;
    const prevAch = state.achievementMeta;
    set({
      gold: nextGold,
      achievementMeta: {
        ...prevAch,
        stats: {
          ...prevAch.stats,
          maxGoldHeld: Math.max(prevAch.stats.maxGoldHeld, nextGold),
          soldSCount: prevAch.stats.soldSCount + (target.rarity === 'S' ? 1 : 0),
        },
      },
      collection: nextCollection,
      collectionIndex: nextIndex,
    });
    return { sold: true, blockedByS: false, goldEarned };
  },

  sellCollectionCards: (uids) => {
    const state = get();
    const uidSet = new Set(uids);
    if (uidSet.size === 0) {
      return { soldCount: 0, goldEarned: 0, skippedSCount: 0 };
    }

    const selected: HumanCard[] = [];
    for (const uid of uidSet) {
      const c = state.collectionIndex.byUid[uid];
      if (c && !c.isLocked) selected.push(c);
    }
    const sellable = selected.filter((c) => isCardSellable(c));
    const skippedSCount = selected.length - sellable.length;

    if (sellable.length === 0) {
      return { soldCount: 0, goldEarned: 0, skippedSCount };
    }

    const soldSet = new Set(sellable.map((c) => c.uid));
    const goldEarned = sellable.reduce((sum, c) => sum + Math.max(0, c.goldValue), 0);
    playSellCoin();

    const { collection: nextCollection, collectionIndex: nextIndex } = removeUidsWithIndex(
      state.collection,
      state.collectionIndex,
      soldSet,
    );
    registerCollectionIndex(nextCollection, nextIndex);
    markDirtyRemovedUids(Array.from(soldSet));

    const soldSAdded = sellable.filter((c) => c.rarity === 'S').length;
    const nextGold = state.gold + goldEarned;
    const prevAch = state.achievementMeta;
    set({
      gold: nextGold,
      achievementMeta: {
        ...prevAch,
        stats: {
          ...prevAch.stats,
          maxGoldHeld: Math.max(prevAch.stats.maxGoldHeld, nextGold),
          soldSCount: prevAch.stats.soldSCount + soldSAdded,
        },
      },
      collection: nextCollection,
      collectionIndex: nextIndex,
    });

    return { soldCount: sellable.length, goldEarned, skippedSCount };
  },

  sellSelectedInSummary: (uids) => {
    const state = get();
    const session = state.activePull;
    if (!session || !session.inSummary) {
      return { soldCount: 0, goldEarned: 0, skippedSCount: 0 };
    }

    const uidSet = new Set(uids);
    const alreadySoldSet = new Set(session.soldUids);
    const candidates = session.cards.filter(
      (c) => uidSet.has(c.uid) && !alreadySoldSet.has(c.uid) && !c.isLocked,
    );
    const sellable = candidates.filter((c) => isCardSellable(c));
    const skippedSCount = candidates.length - sellable.length;

    if (sellable.length === 0) {
      return { soldCount: 0, goldEarned: 0, skippedSCount };
    }

    const newlySoldSet = new Set(sellable.map((c) => c.uid));
    const goldEarned = sellable.reduce((sum, c) => sum + Math.max(0, c.goldValue), 0);
    playSellCoin();

    const { collection: nextCollection, collectionIndex: nextIndex } = removeUidsWithIndex(
      state.collection,
      state.collectionIndex,
      newlySoldSet,
    );
    registerCollectionIndex(nextCollection, nextIndex);
    markDirtyRemovedUids(Array.from(newlySoldSet));

    const soldSAdded = sellable.filter((c) => c.rarity === 'S').length;
    const nextGold = state.gold + goldEarned;
    const prevAch = state.achievementMeta;
    set({
      gold: nextGold,
      achievementMeta: {
        ...prevAch,
        stats: {
          ...prevAch.stats,
          maxGoldHeld: Math.max(prevAch.stats.maxGoldHeld, nextGold),
          soldSCount: prevAch.stats.soldSCount + soldSAdded,
        },
      },
      collection: nextCollection,
      collectionIndex: nextIndex,
      activePull: {
        ...session,
        soldUids: [...session.soldUids, ...sellable.map((c) => c.uid)],
      },
    });

    return { soldCount: sellable.length, goldEarned, skippedSCount };
  },

  giftCollectionCard: (uid) => {
    const state = get();
    const target = state.collectionIndex.byUid[uid];
    if (!target) {
      return { ok: false, error: '库存中未找到该人物卡' };
    }
    const code = encodeGiftCard(target);
    playPackSelect();
    const { collection: nextCollection, collectionIndex: nextIndex } = removeUidsWithIndex(
      state.collection,
      state.collectionIndex,
      new Set([uid]),
    );
    registerCollectionIndex(nextCollection, nextIndex);
    markDirtyRemovedUids([uid]);
    set({
      collection: nextCollection,
      collectionIndex: nextIndex,
    });
    return { ok: true, code, card: target };
  },

  redeemGiftCode: (rawCode) => {
    try {
      const card = decodeGiftCard(rawCode);
      playCardFlip(card.rarity);
      set((state) => {
        const { collection: nextCollection, collectionIndex: nextIndex } = prependCardsWithIndex(
          state.collection,
          state.collectionIndex,
          [card],
        );
        registerCollectionIndex(nextCollection, nextIndex);
        markDirtyAddedUids([card.uid]);
        return {
          collection: nextCollection,
          collectionIndex: nextIndex,
        };
      });
      return { ok: true, card };
    } catch (err) {
      const msg =
        err instanceof GiftCodeError
          ? err.message
          : '赠卡码无效或已损坏，请核对后重试';
      return { ok: false, error: msg };
    }
  },

  synthesizeCardsAction: (uids) => {
    const state = get();
    const selectedCards: HumanCard[] = [];
    for (const uid of uids) {
      const matched = state.collectionIndex.byUid[uid];
      if (!matched) {
        return { ok: false, error: '部分所选卡牌已不在库存中，请重新选择' };
      }
      selectedCards.push(matched);
    }

    const res = executeSynthesis({
      selectedCards,
      playerGold: state.gold,
      specialCards: state.specialCards,
      celebrities: state.celebrities,
      discoveredSpecialIds: state.discoveredSpecialIds,
      usedSerials: state.collectionIndex.usedSerials,
    });

    if (!res.ok) {
      return { ok: false, error: res.error };
    }

    const nextGold = Math.max(0, state.gold - res.costGold);
    const consumedSet = new Set(res.consumedUids);
    const removedRes = removeUidsWithIndex(
      state.collection,
      state.collectionIndex,
      consumedSet,
    );
    markDirtyRemovedUids(res.consumedUids);

    if (res.succeeded) {
      playCardFlip(res.resultCard.rarity);
      const discoveredSet = new Set(state.discoveredSpecialIds);
      let discoveredChanged = false;
      if (res.resultCard.isCelebrity && res.resultCard.templateId) {
        const canonicalId =
          state.specialIndex.cards.length > 0
            ? resolveCanonicalSpecialId(res.resultCard.templateId, state.specialIndex)
            : resolveCanonicalCelebrityId(res.resultCard.templateId, state.celebrities);
        if (!discoveredSet.has(canonicalId)) {
          discoveredSet.add(canonicalId);
          discoveredChanged = true;
        }
      }

      const storedCard = stripTransientNew(res.resultCard);
      const addedRes = prependCardsWithIndex(
        removedRes.collection,
        removedRes.collectionIndex,
        [storedCard],
      );
      registerCollectionIndex(addedRes.collection, addedRes.collectionIndex);
      markDirtyAddedUids([storedCard.uid]);

      const prevAch = state.achievementMeta;
      const nextWinStreak = prevAch.stats.synthCurrentWinStreak + 1;
      set({
        gold: nextGold,
        collection: addedRes.collection,
        collectionIndex: addedRes.collectionIndex,
        discoveredSpecialIds: discoveredChanged
          ? Array.from(discoveredSet)
          : state.discoveredSpecialIds,
        achievementMeta: {
          ...prevAch,
          stats: {
            ...prevAch.stats,
            synthSuccessCount: prevAch.stats.synthSuccessCount + 1,
            synthCurrentWinStreak: nextWinStreak,
            synthCurrentLoseStreak: 0,
            synthMaxWinStreak: Math.max(prevAch.stats.synthMaxWinStreak, nextWinStreak),
            hadZeroAgeSpecial:
              prevAch.stats.hadZeroAgeSpecial || isZeroAgeSpecialCard(storedCard),
            hadGeniusOrdinary:
              prevAch.stats.hadGeniusOrdinary || isGeniusOrdinaryCard(storedCard),
          },
        },
      });
      // 合成结果立即强制落盘，防止玩家未点「收下」刷新导致丢卡
      void get().flushPendingSave();

      return {
        ok: true,
        succeeded: true,
        costGold: res.costGold,
        resultCard: res.resultCard,
        rewardedType: res.rewardedType,
      };
    }

    playPackSelect();
    registerCollectionIndex(removedRes.collection, removedRes.collectionIndex);
    const prevAch = state.achievementMeta;
    const nextLoseStreak = prevAch.stats.synthCurrentLoseStreak + 1;
    set({
      gold: nextGold,
      collection: removedRes.collection,
      collectionIndex: removedRes.collectionIndex,
      achievementMeta: {
        ...prevAch,
        stats: {
          ...prevAch.stats,
          synthFailCount: prevAch.stats.synthFailCount + 1,
          synthCurrentLoseStreak: nextLoseStreak,
          synthCurrentWinStreak: 0,
          synthMaxLoseStreak: Math.max(prevAch.stats.synthMaxLoseStreak, nextLoseStreak),
        },
      },
    });
    void get().flushPendingSave();

    return {
      ok: true,
      succeeded: false,
      costGold: res.costGold,
    };
  },

  claimAchievementAction: (achievementId) => {
    const state = get();
    const res = resolveClaimAchievementReward({
      achievementId,
      meta: state.achievementMeta,
      level: state.level,
      discoveredSpecialIds: state.discoveredSpecialIds,
      specialCards: state.specialCards,
      celebrities: state.celebrities,
      usedSerials: state.collectionIndex.usedSerials,
    });
    if (!res.ok) {
      return res;
    }

    const prevAch = state.achievementMeta;
    let nextGold = state.gold + res.grantedGold;
    const nextInventory = { ...state.packInventory };
    if (res.grantedPack) {
      nextInventory[res.grantedPack.tier] += res.grantedPack.count;
    }

    let nextCollection = state.collection;
    let nextIndex = state.collectionIndex;
    let nextDiscovered = state.discoveredSpecialIds;
    let nextZeroAge = prevAch.stats.hadZeroAgeSpecial;
    let nextGenius = prevAch.stats.hadGeniusOrdinary;

    if (res.grantedCard) {
      playCardFlip(res.grantedCard.rarity);
      const storedCard = stripTransientNew(res.grantedCard);
      const addedRes = prependCardsWithIndex(
        state.collection,
        state.collectionIndex,
        [storedCard],
      );
      nextCollection = addedRes.collection;
      nextIndex = addedRes.collectionIndex;
      registerCollectionIndex(nextCollection, nextIndex);
      markDirtyAddedUids([storedCard.uid]);

      if (res.canonicalSpecialId) {
        const canonicalId =
          state.specialIndex.cards.length > 0
            ? resolveCanonicalSpecialId(res.canonicalSpecialId, state.specialIndex)
            : resolveCanonicalCelebrityId(res.canonicalSpecialId, state.celebrities);
        if (!nextDiscovered.includes(canonicalId)) {
          nextDiscovered = [...nextDiscovered, canonicalId];
        }
      }
      if (isZeroAgeSpecialCard(storedCard)) nextZeroAge = true;
      if (isGeniusOrdinaryCard(storedCard)) nextGenius = true;
    } else if (res.grantedGold > 0) {
      playSellCoin();
    } else {
      playPackSelect();
    }

    const totalPacksAfter = getTotalPackCount(nextInventory);
    set({
      gold: nextGold,
      packInventory: nextInventory,
      collection: nextCollection,
      collectionIndex: nextIndex,
      discoveredSpecialIds: nextDiscovered,
      achievementMeta: {
        claimedIds: res.nextClaimedIds,
        stats: {
          ...prevAch.stats,
          maxGoldHeld: Math.max(prevAch.stats.maxGoldHeld, nextGold),
          maxPacksHeld: Math.max(prevAch.stats.maxPacksHeld, totalPacksAfter),
          hadZeroAgeSpecial: nextZeroAge,
          hadGeniusOrdinary: nextGenius,
        },
      },
    });
    void get().flushPendingSave();
    return res;
  },

  hydrateFromStorage: async () => {
    if (hydratingTask) {
      return hydratingTask;
    }
    hydratingTask = (async () => {
      try {
        const loaded = await authService.loadInitialSessionAndSave();
        const current = get();
        if (current.hydrated) {
          return;
        }
        suppressAutoSave = true;
        const { patch, syncedMeta, syncedCollection } = applySaveStatePatch(
          loaded.saveState,
          Date.now(),
          current.celebrities,
          current.specialIndex,
        );
        set({
          ...patch,
          activePull: current.activePull ?? patch.activePull ?? null,
          legendaryQueue:
            current.legendaryQueue.length > 0
              ? current.legendaryQueue
              : (patch.legendaryQueue ?? []),
          authSession: loaded.session,
          knownAccounts: loaded.knownAccounts,
          hydrated: true,
        });
        if (syncedMeta || syncedCollection) {
          void enqueueSplitPersist(loaded.session, get(), {
            meta: syncedMeta,
            collection: syncedCollection,
          });
        }
      } finally {
        suppressAutoSave = false;
        hydratingTask = null;
      }
    })();
    return hydratingTask;
  },

  registerAccount: async (username, password) => {
    await get().flushPendingSave();
    const currentSave = extractPlayerSave(get());
    const res = await authService.register(username, password, currentSave);
    if (!res.ok || !res.session || !res.saveState) {
      return res;
    }

    suppressAutoSave = true;
    const cur = get();
    const { patch, syncedMeta, syncedCollection } = applySaveStatePatch(
      res.saveState,
      Date.now(),
      cur.celebrities,
      cur.specialIndex,
    );
    set({
      ...patch,
      packSelectedTier: 'white',
      profilePrefs: createDefaultProfilePrefs(),
      synthesisPrefs: createDefaultSynthesisPrefs(),
      authSession: res.session,
      knownAccounts: res.knownAccounts ?? cur.knownAccounts,
      hydrated: true,
    });
    suppressAutoSave = false;
    if (syncedMeta || syncedCollection) {
      void enqueueSplitPersist(res.session, get(), {
        meta: syncedMeta,
        collection: syncedCollection,
        delta: syncedCollection ? { fullSync: true } : undefined,
      });
    }
    return res;
  },

  loginAccount: async (username, password) => {
    await get().flushPendingSave();
    const state = get();
    const res = await authService.login(
      username,
      password,
      state.authSession,
      extractPlayerSave(state),
    );
    if (!res.ok || !res.session || !res.saveState) {
      return res;
    }

    suppressAutoSave = true;
    const { patch, syncedMeta, syncedCollection } = applySaveStatePatch(
      res.saveState,
      Date.now(),
      state.celebrities,
      state.specialIndex,
    );
    set({
      ...patch,
      packSelectedTier: 'white',
      profilePrefs: createDefaultProfilePrefs(),
      synthesisPrefs: createDefaultSynthesisPrefs(),
      authSession: res.session,
      knownAccounts: res.knownAccounts ?? state.knownAccounts,
      hydrated: true,
    });
    suppressAutoSave = false;
    if (syncedMeta || syncedCollection) {
      void enqueueSplitPersist(res.session, get(), {
        meta: syncedMeta,
        collection: syncedCollection,
        delta: syncedCollection ? { fullSync: true } : undefined,
      });
    }
    return res;
  },

  changeAccountPassword: async (oldPassword, newPassword) => {
    const state = get();
    if (state.authSession.mode !== 'user' || !state.authSession.username) {
      return { ok: false, error: '当前未登录账号' };
    }
    return authService.changePassword(state.authSession.username, oldPassword, newPassword);
  },

  logoutAccount: async () => {
    await get().flushPendingSave();
    const state = get();
    const res = await authService.logout(state.authSession, extractPlayerSave(state));
    if (!res.ok || !res.session || !res.saveState) {
      return res;
    }

    suppressAutoSave = true;
    const { patch, syncedMeta, syncedCollection } = applySaveStatePatch(
      res.saveState,
      Date.now(),
      state.celebrities,
      state.specialIndex,
    );
    set({
      ...patch,
      packSelectedTier: 'white',
      profilePrefs: createDefaultProfilePrefs(),
      synthesisPrefs: createDefaultSynthesisPrefs(),
      authSession: res.session,
      knownAccounts: res.knownAccounts ?? state.knownAccounts,
      hydrated: true,
    });
    suppressAutoSave = false;
    if (syncedMeta || syncedCollection) {
      void enqueueSplitPersist(res.session, get(), {
        meta: syncedMeta,
        collection: syncedCollection,
        delta: syncedCollection ? { fullSync: true } : undefined,
      });
    }
    return res;
  },

  flushPendingSave: async () => {
    clearScheduledSaveTimers();
    const state = get();
    if (state.hydrated) {
      const neitherDirty = !hasDirtyMeta && !hasDirtyCollection;
      const writeMeta = hasDirtyMeta || neitherDirty;
      const writeCollection = hasDirtyCollection || neitherDirty;
      const delta = writeCollection ? consumeCollectionDeltaHint() : undefined;
      hasDirtyMeta = false;
      hasDirtyCollection = false;
      await enqueueSplitPersist(state.authSession, state, {
        meta: writeMeta,
        collection: writeCollection,
        delta,
      });
    } else {
      await writeQueue;
    }
  },

  resetStore: () => {
    clearScheduledSaveTimers();
    hasDirtyMeta = false;
    hasDirtyCollection = false;
    dirtyAddedUids.clear();
    dirtyRemovedUids.clear();
    collectionNeedsFullSync = false;
    suppressAutoSave = true;
    setSfxMuted(false);
    set(createInitialStoreValues());
    suppressAutoSave = false;
  },
}));

function bindSaveLifecycleGuards(): void {
  if (saveLifecycleBound || typeof window === 'undefined') {
    return;
  }
  saveLifecycleBound = true;
  const flushIfDirty = () => {
    if ((hasDirtyMeta || hasDirtyCollection) && useGameStore.getState().hydrated) {
      void useGameStore.getState().flushPendingSave();
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushIfDirty();
      }
    });
  }
  window.addEventListener('pagehide', flushIfDirty);
}

bindSaveLifecycleGuards();

useGameStore.subscribe((state, prevState) => {
  // 兼容测试或外部直接调用 useGameStore.setState({ collection }) 时同步补建分桶索引
  const collectionChanged = state.collection !== prevState.collection;
  if (collectionChanged && collectionIndexCache.get(state.collection) !== state.collectionIndex) {
    const rebuilt = registerCollectionIndex(state.collection);
    collectionNeedsFullSync = true;
    const prevSuppress = suppressAutoSave;
    suppressAutoSave = true;
    useGameStore.setState({ collectionIndex: rebuilt });
    suppressAutoSave = prevSuppress;
  }

  if (!state.hydrated || suppressAutoSave) {
    return;
  }

  const metaChanged =
    state.level !== prevState.level ||
    state.currentXp !== prevState.currentXp ||
    state.gold !== prevState.gold ||
    state.pityCounter !== prevState.pityCounter ||
    state.pityNewSCounter !== prevState.pityNewSCounter ||
    state.specialDupStreak !== prevState.specialDupStreak ||
    state.packInventory !== prevState.packInventory ||
    state.discoveredSpecialIds !== prevState.discoveredSpecialIds ||
    state.achievementMeta !== prevState.achievementMeta ||
    state.shop !== prevState.shop ||
    state.activePull !== prevState.activePull ||
    state.legendaryQueue !== prevState.legendaryQueue;

  if (!metaChanged && !collectionChanged) {
    return;
  }

  if (metaChanged) hasDirtyMeta = true;
  if (collectionChanged) hasDirtyCollection = true;

  if (typeof window === 'undefined') {
    const m = hasDirtyMeta;
    const c = hasDirtyCollection;
    const delta = c ? consumeCollectionDeltaHint() : undefined;
    hasDirtyMeta = false;
    hasDirtyCollection = false;
    void enqueueSplitPersist(state.authSession, state, { meta: m, collection: c, delta });
    return;
  }

  clearScheduledSaveTimers();
  persistDebounceId = window.setTimeout(() => {
    persistDebounceId = null;
    const commitIdleSave = () => {
      persistIdleId = null;
      const latest = useGameStore.getState();
      if (!latest.hydrated || suppressAutoSave || (!hasDirtyMeta && !hasDirtyCollection)) {
        return;
      }
      const m = hasDirtyMeta;
      const c = hasDirtyCollection;
      const delta = c ? consumeCollectionDeltaHint() : undefined;
      hasDirtyMeta = false;
      hasDirtyCollection = false;
      void enqueueSplitPersist(latest.authSession, latest, { meta: m, collection: c, delta });
    };

    if (typeof window.requestIdleCallback === 'function') {
      persistIdleId = window.requestIdleCallback(commitIdleSave, {
        timeout: IDLE_SAVE_TIMEOUT_MS,
      });
    } else {
      commitIdleSave();
    }
  }, AUTO_SAVE_DEBOUNCE_MS);
});
