import { HumanCard, PackTier } from './card';
import { PackInventory, ShopState } from './shop';

export type NavTab = 'shop' | 'pack' | 'profile';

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

export interface PlayerSaveState {
  version: 1;
  level: number;
  currentXp: number;
  gold: number;
  pityCounter: number;
  packInventory: PackInventory;
  collection: HumanCard[];
  shop: ShopState;
  activePull: ActivePullSession | null;
  legendaryQueue: LegendaryRevealItem[];
  discoveredSpecialIds?: string[];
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
  saveCurrentState(session: AuthSession, saveState: PlayerSaveState): Promise<void>;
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
