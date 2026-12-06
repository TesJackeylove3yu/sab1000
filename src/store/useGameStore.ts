import { create } from 'zustand';
import { createInitialPackInventory, INITIAL_GOLD } from '../data/packs';
import { openPackTenPull } from '../engine/gacha';
import { encodeGiftCard, decodeGiftCard, GiftCodeError } from '../engine/giftCodec';
import { applyXpGain, getXpForNextLevel } from '../engine/leveling';
import { isCardSellable } from '../engine/pricing';
import { createCardUid, generateUniqueSerialNumber, pickRandom } from '../engine/randomUtils';
import {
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
import { playCardFlip, playLevelUp, playPackSelect, playSellCoin, setSfxMuted } from '../services/sfx';
import {
  ActivePullSession,
  AuthResult,
  AuthSession,
  LegendaryRevealItem,
  NavTab,
  PlayerSaveState,
} from '../types/account';
import { CelebrityTemplate, HumanCard, PackTier } from '../types/card';
import { PackInventory, ShopSlot, ShopState } from '../types/shop';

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

export interface GameStoreState {
  celebrities: CelebrityTemplate[];
  level: number;
  currentXp: number;
  xpToNextLevel: number;
  gold: number;
  pityCounter: number;
  packInventory: PackInventory;
  collection: HumanCard[];
  discoveredSpecialIds: string[];
  shop: ShopState;
  sfxMuted: boolean;
  activePull: ActivePullSession | null;
  legendaryQueue: LegendaryRevealItem[];
  activeTab: NavTab;
  authSession: AuthSession;
  knownAccounts: string[];
  hydrated: boolean;

  setCelebrities: (templates: CelebrityTemplate[]) => void;
  setActiveTab: (tab: NavTab) => void;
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
  return {
    celebrities: [] as CelebrityTemplate[],
    level: 1,
    currentXp: 0,
    xpToNextLevel: getXpForNextLevel(1),
    gold: INITIAL_GOLD,
    pityCounter: 0,
    packInventory: createInitialPackInventory(),
    collection: [] as HumanCard[],
    discoveredSpecialIds: [] as string[],
    shop: createInitialShopState(1),
    sfxMuted: false,
    activePull: null as ActivePullSession | null,
    legendaryQueue: [] as LegendaryRevealItem[],
    activeTab: 'pack' as NavTab,
    authSession: createGuestSession(),
    knownAccounts: [] as string[],
    hydrated: false,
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

function extractPlayerSave(state: GameStoreState): PlayerSaveState {
  return {
    version: 1,
    level: state.level,
    currentXp: state.currentXp,
    gold: state.gold,
    pityCounter: state.pityCounter,
    packInventory: state.packInventory,
    collection: state.collection,
    discoveredSpecialIds: state.discoveredSpecialIds,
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
): { patch: Partial<GameStoreState>; syncedWithPool: boolean } {
  const syncedShop = syncShopSlotCount(syncShopFreeRefreshes(save.shop, now), save.level);
  const collectionSync = syncCardsWithCelebrityLibrary(save.collection, celebrities);
  const activePullSync = save.activePull
    ? syncCardsWithCelebrityLibrary(save.activePull.cards, celebrities)
    : { cards: [], changed: false };
  const queueCardsSync = syncCardsWithCelebrityLibrary(
    save.legendaryQueue.map((item) => item.card),
    celebrities,
  );
  const nextActivePull =
    save.activePull && activePullSync.changed
      ? { ...save.activePull, cards: activePullSync.cards }
      : save.activePull;
  const nextQueue = queueCardsSync.changed
    ? save.legendaryQueue.map((item, idx) => ({
        ...item,
        card: queueCardsSync.cards[idx]!,
      }))
    : save.legendaryQueue;

  const hadDiscoveredField = Array.isArray(save.discoveredSpecialIds);
  const rawDiscovered = hadDiscoveredField
    ? save.discoveredSpecialIds!
    : Array.from(
        new Set(
          [
            ...collectionSync.cards,
            ...(nextActivePull?.cards ?? []),
            ...nextQueue.map((item) => item.card),
          ]
            .filter(
              (c) =>
                c.isCelebrity &&
                (c.rarity === 'S' || c.rarity === 'F') &&
                typeof c.templateId === 'string' &&
                c.templateId.trim().length > 0,
            )
            .map((c) => c.templateId!.trim()),
        ),
      );
  const discoveredSync = syncDiscoveredSpecialIds(rawDiscovered, celebrities);

  return {
    patch: {
      level: save.level,
      currentXp: save.currentXp,
      xpToNextLevel: getXpForNextLevel(save.level),
      gold: save.gold,
      pityCounter: save.pityCounter,
      packInventory: save.packInventory,
      collection: collectionSync.cards,
      discoveredSpecialIds: discoveredSync.ids,
      shop: syncedShop,
      activePull: nextActivePull,
      legendaryQueue: nextQueue,
    },
    syncedWithPool:
      collectionSync.changed ||
      activePullSync.changed ||
      queueCardsSync.changed ||
      discoveredSync.changed ||
      !hadDiscoveredField,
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

  const usedSerials = new Set([
    ...state.collection.map((c) => c.serialNumber),
    ...session.cards.map((c) => c.serialNumber),
  ]);

  const levelResult = applyXpGain(
    { level: state.level, currentXp: state.currentXp },
    session.gainedXp,
    { celebrities: state.celebrities, usedSerials },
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
      const canonicalId = resolveCanonicalCelebrityId(
        milestoneCard.templateId,
        state.celebrities,
      );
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

  return {
    level: levelResult.level,
    currentXp: levelResult.currentXp,
    xpToNextLevel: levelResult.xpToNextLevel,
    gold: state.gold + goldBonus,
    packInventory: nextInventory,
    collection: [...milestoneCollectionCards, ...keptPackCards, ...state.collection],
    discoveredSpecialIds: discoveredChanged
      ? Array.from(discoveredSet)
      : state.discoveredSpecialIds,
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

let writeQueue: Promise<void> = Promise.resolve();
let persistDebounceId: number | null = null;
let hydratingTask: Promise<void> | null = null;
let suppressAutoSave = false;

function enqueuePersist(session: AuthSession, save: PlayerSaveState): Promise<void> {
  writeQueue = writeQueue
    .catch(() => {
      // 前一次写入失败不阻断后续队列
    })
    .then(() => authService.saveCurrentState(session, save));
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

  toggleSfxMuted: () => {
    const nextMuted = !get().sfxMuted;
    setSfxMuted(nextMuted);
    set({ sfxMuted: nextMuted });
  },

  grantPracticePacks: (tier, count = 5) => {
    const safeCount = Math.max(1, Math.floor(count));
    set((state) => ({
      packInventory: {
        ...state.packInventory,
        [tier]: state.packInventory[tier] + safeCount,
      },
    }));
  },

  openPack: (tier) => {
    const state = get();
    if (state.packInventory[tier] < 1 || state.activePull !== null) {
      return false;
    }

    const usedSerials = new Set(state.collection.map((c) => c.serialNumber));
    const pull = openPackTenPull({
      packTier: tier,
      level: state.level,
      pityCounter: state.pityCounter,
      celebrities: state.celebrities,
      usedSerials,
    });

    const discoveredSet = new Set(state.discoveredSpecialIds);
    let discoveredChanged = false;
    const taggedCards = pull.cards.map((card) => {
      if (
        card.isCelebrity &&
        (card.rarity === 'S' || card.rarity === 'F') &&
        card.templateId
      ) {
        const canonicalId = resolveCanonicalCelebrityId(card.templateId, state.celebrities);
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

    set({
      packInventory: {
        ...state.packInventory,
        [tier]: state.packInventory[tier] - 1,
      },
      pityCounter: pull.nextPityCounter,
      discoveredSpecialIds: discoveredChanged
        ? Array.from(discoveredSet)
        : state.discoveredSpecialIds,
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
      set(finalizePullToSummary(state, session, nextSoldUids, goldEarned));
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

    set({
      gold: state.gold + goldEarned,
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

    set({
      gold: state.gold + goldEarned,
      collection: state.collection.filter((c) => !newlySoldSet.has(c.uid)),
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
    const pool = state.celebrities.filter((c) => c.rarity === rarity);
    const template =
      pool.length > 0
        ? pickRandom(pool)
        : rarity === 'S'
          ? FALLBACK_DEMO_S
          : FALLBACK_DEMO_F;

    const serial = generateUniqueSerialNumber();
    const uid = createCardUid(`demo-${rarity.toLowerCase()}`);
    const card = {
      ...templateToHumanCard(template, serial, uid),
      obtainedAt: Date.now(),
    };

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

    set({
      shop: res.shop,
      gold: res.gold,
      packInventory: {
        ...state.packInventory,
        [res.purchasedTier]: state.packInventory[res.purchasedTier] + 1,
      },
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
      set({
        shop: res.shop,
        gold: res.gold,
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
    const target =
      state.collection.find((c) => c.uid === uid) ??
      state.activePull?.cards.find((c) => c.uid === uid);
    if (!target) {
      return false;
    }
    const nextLocked = !Boolean(target.isLocked);
    playPackSelect();

    const nextCollection = state.collection.some((c) => c.uid === uid)
      ? state.collection.map((c) => (c.uid === uid ? { ...c, isLocked: nextLocked } : c))
      : state.collection;

    const nextActivePull =
      state.activePull && state.activePull.cards.some((c) => c.uid === uid)
        ? {
            ...state.activePull,
            cards: state.activePull.cards.map((c) =>
              c.uid === uid ? { ...c, isLocked: nextLocked } : c,
            ),
          }
        : state.activePull;

    set({
      collection: nextCollection,
      activePull: nextActivePull,
    });
    return nextLocked;
  },

  lockCards: (uids) => {
    const uidSet = new Set(uids);
    if (uidSet.size === 0) return 0;
    const state = get();
    let changedCount = 0;

    const nextCollection = state.collection.map((c) => {
      if (uidSet.has(c.uid) && !c.isLocked) {
        changedCount += 1;
        return { ...c, isLocked: true };
      }
      return c;
    });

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
    set({
      collection: changedCount > 0 ? nextCollection : state.collection,
      activePull: activePullChanged ? nextActivePull : state.activePull,
    });
    return Math.max(changedCount, activePullChanged ? uidSet.size : 0);
  },

  sellCollectionCard: (uid) => {
    const state = get();
    const target = state.collection.find((c) => c.uid === uid);
    if (!target || target.isLocked) {
      return { sold: false, blockedByS: false, goldEarned: 0 };
    }
    if (!isCardSellable(target)) {
      return { sold: false, blockedByS: true, goldEarned: 0 };
    }
    const goldEarned = Math.max(0, target.goldValue);
    playSellCoin();
    set({
      gold: state.gold + goldEarned,
      collection: state.collection.filter((c) => c.uid !== uid),
    });
    return { sold: true, blockedByS: false, goldEarned };
  },

  sellCollectionCards: (uids) => {
    const state = get();
    const uidSet = new Set(uids);
    if (uidSet.size === 0) {
      return { soldCount: 0, goldEarned: 0, skippedSCount: 0 };
    }

    const selected = state.collection.filter((c) => uidSet.has(c.uid) && !c.isLocked);
    const sellable = selected.filter((c) => isCardSellable(c));
    const skippedSCount = selected.length - sellable.length;

    if (sellable.length === 0) {
      return { soldCount: 0, goldEarned: 0, skippedSCount };
    }

    const soldSet = new Set(sellable.map((c) => c.uid));
    const goldEarned = sellable.reduce((sum, c) => sum + Math.max(0, c.goldValue), 0);
    playSellCoin();

    set({
      gold: state.gold + goldEarned,
      collection: state.collection.filter((c) => !soldSet.has(c.uid)),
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

    set({
      gold: state.gold + goldEarned,
      collection: state.collection.filter((c) => !newlySoldSet.has(c.uid)),
      activePull: {
        ...session,
        soldUids: [...session.soldUids, ...sellable.map((c) => c.uid)],
      },
    });

    return { soldCount: sellable.length, goldEarned, skippedSCount };
  },

  giftCollectionCard: (uid) => {
    const state = get();
    const target = state.collection.find((c) => c.uid === uid);
    if (!target) {
      return { ok: false, error: '库存中未找到该人物卡' };
    }
    const code = encodeGiftCard(target);
    playPackSelect();
    set({
      collection: state.collection.filter((c) => c.uid !== uid),
    });
    return { ok: true, code, card: target };
  },

  redeemGiftCode: (rawCode) => {
    try {
      const card = decodeGiftCard(rawCode);
      playCardFlip(card.rarity);
      set((state) => ({
        collection: [card, ...state.collection],
      }));
      return { ok: true, card };
    } catch (err) {
      const msg =
        err instanceof GiftCodeError
          ? err.message
          : '赠卡码无效或已损坏，请核对后重试';
      return { ok: false, error: msg };
    }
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
        const { patch, syncedWithPool } = applySaveStatePatch(
          loaded.saveState,
          Date.now(),
          current.celebrities,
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
        if (syncedWithPool) {
          void enqueuePersist(loaded.session, extractPlayerSave(get()));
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
    const { patch, syncedWithPool } = applySaveStatePatch(
      res.saveState,
      Date.now(),
      get().celebrities,
    );
    set({
      ...patch,
      authSession: res.session,
      knownAccounts: res.knownAccounts ?? get().knownAccounts,
      hydrated: true,
    });
    suppressAutoSave = false;
    if (syncedWithPool) {
      void enqueuePersist(res.session, extractPlayerSave(get()));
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
    const { patch, syncedWithPool } = applySaveStatePatch(
      res.saveState,
      Date.now(),
      state.celebrities,
    );
    set({
      ...patch,
      authSession: res.session,
      knownAccounts: res.knownAccounts ?? state.knownAccounts,
      hydrated: true,
    });
    suppressAutoSave = false;
    if (syncedWithPool) {
      void enqueuePersist(res.session, extractPlayerSave(get()));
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
    const { patch, syncedWithPool } = applySaveStatePatch(
      res.saveState,
      Date.now(),
      state.celebrities,
    );
    set({
      ...patch,
      authSession: res.session,
      knownAccounts: res.knownAccounts ?? state.knownAccounts,
      hydrated: true,
    });
    suppressAutoSave = false;
    if (syncedWithPool) {
      void enqueuePersist(res.session, extractPlayerSave(get()));
    }
    return res;
  },

  flushPendingSave: async () => {
    if (persistDebounceId !== null && typeof window !== 'undefined') {
      window.clearTimeout(persistDebounceId);
      persistDebounceId = null;
    }
    const state = get();
    if (state.hydrated) {
      await enqueuePersist(state.authSession, extractPlayerSave(state));
    } else {
      await writeQueue;
    }
  },

  resetStore: () => {
    if (persistDebounceId !== null && typeof window !== 'undefined') {
      window.clearTimeout(persistDebounceId);
      persistDebounceId = null;
    }
    suppressAutoSave = true;
    setSfxMuted(false);
    set(createInitialStoreValues());
    suppressAutoSave = false;
  },
}));

useGameStore.subscribe((state, prevState) => {
  if (!state.hydrated || suppressAutoSave) {
    return;
  }

  const persistentChanged =
    state.level !== prevState.level ||
    state.currentXp !== prevState.currentXp ||
    state.gold !== prevState.gold ||
    state.pityCounter !== prevState.pityCounter ||
    state.packInventory !== prevState.packInventory ||
    state.collection !== prevState.collection ||
    state.discoveredSpecialIds !== prevState.discoveredSpecialIds ||
    state.shop !== prevState.shop ||
    state.activePull !== prevState.activePull ||
    state.legendaryQueue !== prevState.legendaryQueue;

  if (!persistentChanged) {
    return;
  }

  const snapshotSession = state.authSession;
  const snapshotSave = extractPlayerSave(state);

  if (typeof window === 'undefined') {
    void enqueuePersist(snapshotSession, snapshotSave);
    return;
  }

  if (persistDebounceId !== null) {
    window.clearTimeout(persistDebounceId);
  }
  persistDebounceId = window.setTimeout(() => {
    persistDebounceId = null;
    void enqueuePersist(snapshotSession, snapshotSave);
  }, 50);
});
