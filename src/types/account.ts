import { AchievementMetaState } from './achievement';
import { HumanCard, PackTier, Rarity } from './card';
import { PackInventory, ShopState } from './shop';

export type NavTab = 'shop' | 'pack' | 'synthesis' | 'profile';

export interface LegendaryRevealItem {
  id: string;
  card: HumanCard;
  source: 'pack' | 'milestone';
  milestoneLevel?: number;
}

export interface ActivePullSession {
  tier: PackTier;
  cards: HumanCard[];
  activeIndex: number;
  inSummary: boolean;
  soldUids: string[];
  settledXp: boolean;
  gainedXp: number;
  rewardedPacks: PackTier[];
  newLevel: number;
  levelsGained: number;
  milestoneCount: number;
}

export interface AccountRecord {
  playerId: string;
  username: string;
  usernameKey: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
  lastLoginAt: number;
}

export interface AuthSession {
  mode: 'guest' | 'user';
  username: string | null;
  playerId: string | null;
  createdAt: number | null;
}

export interface StoredSpecialCardRef {
  uid: string;
  serialNumber: string;
  isCelebrity: true;
  templateId: string;
  rarity: Rarity;
  obtainedAt: number;
  isLocked?: boolean;
  snapshotAge?: number;
  birthDate: string;
  deathDate: string | null;
  ageDisplay: string;
  remainingLifespan?: string;
  fallbackName?: string;
  legacyFallback?: HumanCard;
}

export type StoredCollectionItem = HumanCard | StoredSpecialCardRef;

export interface PlayerMetaSaveState {
  version: 2 | 3;
  level: number;
  currentXp: number;
  gold: number;
  pityNewSCounter: number;
  specialDupStreak: number;
  packInventory: PackInventory;
  shop: ShopState;
  activePull: ActivePullSession | null;
  legendaryQueue: LegendaryRevealItem[];
  discoveredSpecialIds: string[];
  xpCurveVersion?: number;
  achievementMeta?: AchievementMetaState;
  updatedAt: number;
}

export interface PlayerCollectionSaveState {
  version: 2;
  items: StoredCollectionItem[];
  updatedAt: number;
}

export interface PlayerCollectionManifest {
  version: 3;
  chunkIds: string[];
  chunkUids: Record<string, string[]>;
  uidToChunkId: Record<string, string>;
  orderedUids: string[];
  totalCount: number;
  updatedAt: number;
}

export interface PlayerCollectionChunk {
  version: 3;
  chunkId: string;
  items: StoredCollectionItem[];
  updatedAt: number;
}

export interface CollectionDeltaHint {
  fullSync?: boolean;
  addedOrUpdatedUids?: readonly string[];
  removedUids?: readonly string[];
}

export interface PlayerSaveState {
  version: 1 | 2;
  level: number;
  currentXp: number;
  gold: number;
  pityCounter: number;
  pityNewSCounter?: number;
  specialDupStreak?: number;
  packInventory: PackInventory;
  collection: HumanCard[];
  storedCollection?: StoredCollectionItem[];
  shop: ShopState;
  activePull: ActivePullSession | null;
  legendaryQueue: LegendaryRevealItem[];
  discoveredSpecialIds?: string[];
  xpCurveVersion?: number;
  achievementMeta?: AchievementMetaState;
  updatedAt: number;
}

export interface AuthResult {
  ok: boolean;
  error?: string;
  session?: AuthSession;
  saveState?: PlayerSaveState;
  knownAccounts?: string[];
}

export interface AuthAdapter {
  getSession(): Promise<AuthSession>;
  loadInitialSessionAndSave(): Promise<{
    session: AuthSession;
    saveState: PlayerSaveState;
    knownAccounts: string[];
  }>;
  saveCurrentState(
    session: AuthSession,
    saveState: PlayerSaveState,
    options?: { skipSanitize?: boolean },
  ): Promise<void>;
  saveMetaState?(
    session: AuthSession,
    metaState: PlayerMetaSaveState,
  ): Promise<void>;
  saveCollectionState?(
    session: AuthSession,
    collectionState: PlayerCollectionSaveState,
  ): Promise<void>;
  saveCollectionIncremental?(
    session: AuthSession,
    items: readonly StoredCollectionItem[],
    delta?: CollectionDeltaHint,
    now?: number,
  ): Promise<void>;
  register(
    username: string,
    password: string,
    currentGuestSave: PlayerSaveState,
  ): Promise<AuthResult>;
  login(
    username: string,
    password: string,
    currentSession: AuthSession,
    currentSave: PlayerSaveState,
  ): Promise<AuthResult>;
  changePassword(
    username: string,
    oldPassword: string,
    newPassword: string,
  ): Promise<AuthResult>;
  logout(
    currentSession: AuthSession,
    currentSave: PlayerSaveState,
  ): Promise<AuthResult>;
  listAccounts(): Promise<string[]>;
}
