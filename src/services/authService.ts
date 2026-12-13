import { del as idbDel, get as idbGet, getMany as idbGetMany, set as idbSet } from 'idb-keyval';
import { createInitialPackInventory, INITIAL_GOLD, PACK_TIER_ORDER } from '../data/packs';
import {
  createDefaultAchievementMeta,
  sanitizeAchievementMeta,
} from '../engine/achievements';
import {
  getXpForNextLevel,
  migrateLegacyLevelProgress,
  XP_CURVE_VERSION,
} from '../engine/leveling';
import { createInitialShopState, syncShopFreeRefreshes } from '../engine/shop';
import {
  AccountRecord,
  AuthAdapter,
  AuthResult,
  AuthSession,
  CollectionDeltaHint,
  PlayerCollectionChunk,
  PlayerCollectionManifest,
  PlayerCollectionSaveState,
  PlayerMetaSaveState,
  PlayerSaveState,
  StoredCollectionItem,
} from '../types/account';
import { HumanCard } from '../types/card';
import { PackInventory, ShopState } from '../types/shop';
import { toStoredCollectionItems } from './specialLoader';

const SESSION_KEY = 'hc:v1:session';
const ACCOUNTS_KEY = 'hc:v1:accounts';

// V1 旧单 Key（迁移时保留不删，作为安全兜底）
const GUEST_SAVE_KEY = 'hc:v1:save:guest';
const USER_SAVE_PREFIX = 'hc:v1:save:user:';

// V2 冷热拆表双 Key（升级到 V3 后保留作兜底）
const GUEST_META_KEY = 'hc:v2:meta:guest';
const USER_META_PREFIX = 'hc:v2:meta:user:';
const GUEST_COLLECTION_KEY = 'hc:v2:collection:guest';
const USER_COLLECTION_PREFIX = 'hc:v2:collection:user:';

// V3 分块增量存盘 Key（meta + 索引清单 + 固定容量分块）
const COLLECTION_CHUNK_SIZE = 64;
const V3_GUEST_META_KEY = 'hc:v3:meta:guest';
const V3_USER_META_PREFIX = 'hc:v3:meta:user:';
const V3_GUEST_COL_MANIFEST_KEY = 'hc:v3:col_manifest:guest';
const V3_USER_COL_MANIFEST_PREFIX = 'hc:v3:col_manifest:user:';
const V3_GUEST_COL_CHUNK_PREFIX = 'hc:v3:col_chunk:guest:';
const V3_USER_COL_CHUNK_PREFIX = 'hc:v3:col_chunk:user:';

export interface KeyValueDriver {
  get<T>(key: string): Promise<T | undefined>;
  getMany?<T = unknown>(keys: readonly string[]): Promise<Array<T | undefined>>;
  set<T>(key: string, value: T): Promise<void>;
  del(key: string): Promise<void>;
}

const memoryFallbackMap = new Map<string, unknown>();

export function resetMemoryFallbackStorage(): void {
  memoryFallbackMap.clear();
}

export function createDefaultKvDriver(): KeyValueDriver {
  return {
    async get<T>(key: string): Promise<T | undefined> {
      if (typeof indexedDB !== 'undefined') {
        return idbGet<T>(key);
      }
      return memoryFallbackMap.get(key) as T | undefined;
    },
    async getMany<T = unknown>(keys: readonly string[]): Promise<Array<T | undefined>> {
      if (keys.length === 0) {
        return [];
      }
      if (typeof indexedDB !== 'undefined') {
        return idbGetMany<T>(keys as string[]);
      }
      return keys.map((key) => memoryFallbackMap.get(key) as T | undefined);
    },
    async set<T>(key: string, value: T): Promise<void> {
      if (typeof indexedDB !== 'undefined') {
        await idbSet(key, value);
        return;
      }
      memoryFallbackMap.set(key, structuredClone(value));
    },
    async del(key: string): Promise<void> {
      if (typeof indexedDB !== 'undefined') {
        await idbDel(key);
        return;
      }
      memoryFallbackMap.delete(key);
    },
  };
}

export function createGuestSession(): AuthSession {
  return {
    mode: 'guest',
    username: null,
    playerId: null,
    createdAt: null,
  };
}

export function createDefaultPlayerSave(now: number = Date.now()): PlayerSaveState {
  return {
    version: 2,
    level: 1,
    currentXp: 0,
    gold: INITIAL_GOLD,
    pityCounter: 0,
    pityNewSCounter: 0,
    specialDupStreak: 0,
    packInventory: createInitialPackInventory(),
    collection: [],
    shop: createInitialShopState(1, now),
    activePull: null,
    legendaryQueue: [],
    discoveredSpecialIds: [],
    xpCurveVersion: XP_CURVE_VERSION,
    achievementMeta: createDefaultAchievementMeta(),
    updatedAt: now,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function sanitizePackInventory(raw: unknown): PackInventory {
  const base = createInitialPackInventory();
  if (!isRecord(raw)) {
    return base;
  }
  const result: PackInventory = { ...base };
  for (const tier of PACK_TIER_ORDER) {
    const val = raw[tier];
    result[tier] =
      typeof val === 'number' && Number.isFinite(val) && val >= 0
        ? Math.floor(val)
        : 0;
  }
  return result;
}

function sanitizeShopState(raw: unknown, level: number, now: number): ShopState {
  if (!isRecord(raw) || !Array.isArray(raw.slots)) {
    return createInitialShopState(level, now);
  }
  const shopCandidate = raw as unknown as ShopState;
  return syncShopFreeRefreshes(shopCandidate, now);
}

function extractSpecialIdsFromCards(cards: readonly StoredCollectionItem[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const card of cards) {
    if (card.isCelebrity && typeof card.templateId === 'string') {
      const id = card.templateId.trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  return result;
}

function sanitizeDiscoveredSpecialIds(
  rawIds: unknown,
  fallbackCards: readonly StoredCollectionItem[],
): string[] {
  if (Array.isArray(rawIds)) {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of rawIds) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
    return result;
  }
  return extractSpecialIdsFromCards(fallbackCards);
}

export function sanitizePlayerMeta(
  raw: unknown,
  fallbackCards: readonly StoredCollectionItem[] = [],
  now: number = Date.now(),
): PlayerMetaSaveState {
  if (!isRecord(raw)) {
    return {
      version: 2,
      level: 1,
      currentXp: 0,
      gold: INITIAL_GOLD,
      pityNewSCounter: 0,
      specialDupStreak: 0,
      packInventory: createInitialPackInventory(),
      shop: createInitialShopState(1, now),
      activePull: null,
      legendaryQueue: [],
      discoveredSpecialIds: extractSpecialIdsFromCards(fallbackCards),
      xpCurveVersion: XP_CURVE_VERSION,
      achievementMeta: createDefaultAchievementMeta(),
      updatedAt: now,
    };
  }

  const rawLevel =
    typeof raw.level === 'number' && Number.isFinite(raw.level) && raw.level >= 1
      ? Math.floor(raw.level)
      : 1;
  const rawCurrentXp =
    typeof raw.currentXp === 'number' && Number.isFinite(raw.currentXp) && raw.currentXp >= 0
      ? Math.floor(raw.currentXp)
      : 0;

  let level = rawLevel;
  let currentXp = rawCurrentXp;
  if (raw.xpCurveVersion !== XP_CURVE_VERSION) {
    const migrated = migrateLegacyLevelProgress(rawLevel, rawCurrentXp);
    level = migrated.level;
    currentXp = migrated.currentXp;
  } else {
    const maxXp = getXpForNextLevel(level);
    currentXp = Math.min(maxXp - 1, currentXp);
  }
  const gold =
    typeof raw.gold === 'number' && Number.isFinite(raw.gold) && raw.gold >= 0
      ? Math.floor(raw.gold)
      : INITIAL_GOLD;

  const rawPityNewS =
    typeof raw.pityNewSCounter === 'number' &&
    Number.isFinite(raw.pityNewSCounter) &&
    raw.pityNewSCounter >= 0
      ? Math.floor(raw.pityNewSCounter)
      : typeof raw.pityCounter === 'number' &&
          Number.isFinite(raw.pityCounter) &&
          raw.pityCounter >= 0
        ? Math.floor(raw.pityCounter)
        : 0;

  const specialDupStreak =
    typeof raw.specialDupStreak === 'number' &&
    Number.isFinite(raw.specialDupStreak) &&
    raw.specialDupStreak >= 0
      ? Math.floor(raw.specialDupStreak)
      : 0;

  const packInventory = sanitizePackInventory(raw.packInventory);
  const shop = sanitizeShopState(raw.shop, level, now);
  const activePull = isRecord(raw.activePull)
    ? (raw.activePull as unknown as PlayerMetaSaveState['activePull'])
    : null;
  const legendaryQueue = Array.isArray(raw.legendaryQueue)
    ? (raw.legendaryQueue as PlayerMetaSaveState['legendaryQueue'])
    : [];
  const discoveredSpecialIds = sanitizeDiscoveredSpecialIds(raw.discoveredSpecialIds, [
    ...fallbackCards,
    ...(activePull?.cards ?? []),
    ...legendaryQueue.map((item) => item.card),
  ]);

  const achievementMeta = sanitizeAchievementMeta(raw.achievementMeta);

  return {
    version: 2,
    level,
    currentXp,
    gold,
    pityNewSCounter: rawPityNewS,
    specialDupStreak,
    packInventory,
    shop,
    activePull,
    legendaryQueue,
    discoveredSpecialIds,
    xpCurveVersion: XP_CURVE_VERSION,
    achievementMeta,
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : now,
  };
}

export function sanitizePlayerSave(raw: unknown, now: number = Date.now()): PlayerSaveState {
  if (!isRecord(raw)) {
    return createDefaultPlayerSave(now);
  }

  const rawCollection = Array.isArray(raw.collection)
    ? (raw.collection as HumanCard[])
    : [];
  const storedCollection =
    rawCollection.length > 0
      ? toStoredCollectionItems(rawCollection)
      : Array.isArray(raw.storedCollection)
        ? (raw.storedCollection as StoredCollectionItem[])
        : [];
  const meta = sanitizePlayerMeta(raw, storedCollection, now);

  return {
    version: 2,
    level: meta.level,
    currentXp: meta.currentXp,
    gold: meta.gold,
    pityCounter: meta.pityNewSCounter,
    pityNewSCounter: meta.pityNewSCounter,
    specialDupStreak: meta.specialDupStreak,
    packInventory: meta.packInventory,
    collection: rawCollection,
    storedCollection,
    shop: meta.shop,
    activePull: meta.activePull,
    legendaryQueue: meta.legendaryQueue,
    discoveredSpecialIds: meta.discoveredSpecialIds,
    xpCurveVersion: meta.xpCurveVersion ?? XP_CURVE_VERSION,
    achievementMeta: meta.achievementMeta ?? createDefaultAchievementMeta(),
    updatedAt: meta.updatedAt,
  };
}

function toMetaFromSave(save: PlayerSaveState, now: number = Date.now()): PlayerMetaSaveState {
  return {
    version: 3,
    level: save.level,
    currentXp: save.currentXp,
    gold: save.gold,
    pityNewSCounter: save.pityNewSCounter ?? save.pityCounter ?? 0,
    specialDupStreak: save.specialDupStreak ?? 0,
    packInventory: save.packInventory,
    shop: save.shop,
    activePull: save.activePull,
    legendaryQueue: save.legendaryQueue,
    discoveredSpecialIds: save.discoveredSpecialIds ?? [],
    xpCurveVersion: save.xpCurveVersion ?? XP_CURVE_VERSION,
    achievementMeta: save.achievementMeta ?? createDefaultAchievementMeta(),
    updatedAt: now,
  };
}

function toCollectionFromSave(
  save: PlayerSaveState,
  now: number = Date.now(),
): PlayerCollectionSaveState {
  const items =
    save.collection.length > 0
      ? toStoredCollectionItems(save.collection)
      : (save.storedCollection ?? []);
  return {
    version: 2,
    items,
    updatedAt: now,
  };
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function generateSaltHex(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

function sha256FallbackHex(message: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));
  const data = new TextEncoder().encode(message);
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const W = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(7, W[i - 15]!) ^ rotr(18, W[i - 15]!) ^ (W[i - 15]! >>> 3);
      const s1 = rotr(17, W[i - 2]!) ^ rotr(19, W[i - 2]!) ^ (W[i - 2]! >>> 10);
      W[i] = (W[i - 16]! + s0 + W[i - 7]! + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i]! + W[i]!) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0]! + a) >>> 0;
    H[1] = (H[1]! + b) >>> 0;
    H[2] = (H[2]! + c) >>> 0;
    H[3] = (H[3]! + d) >>> 0;
    H[4] = (H[4]! + e) >>> 0;
    H[5] = (H[5]! + f) >>> 0;
    H[6] = (H[6]! + g) >>> 0;
    H[7] = (H[7]! + h) >>> 0;
  }

  return H.map((val) => val.toString(16).padStart(8, '0')).join('');
}

export async function hashPasswordWithSalt(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256FallbackHex(input);
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function validateUsername(raw: string): { valid: true; username: string; key: string } | { valid: false; error: string } {
  const username = raw.trim();
  const len = Array.from(username).length;
  if (len < 2 || len > 20) {
    return { valid: false, error: '用户名长度需为 2 ~ 20 个字符' };
  }
  const key = username.toLowerCase();
  if (key === 'guest' || key === '未登录' || key === '游客') {
    return { valid: false, error: '该名称为系统保留名称，请换一个用户名' };
  }
  return { valid: true, username, key };
}

function validatePassword(password: string): string | null {
  if (password.length < 4 || password.length > 64) {
    return '密码长度需为 4 ~ 64 位';
  }
  return null;
}

function generatePlayerId(existing: Record<string, AccountRecord>): string {
  const usedIds = new Set(Object.values(existing).map((rec) => rec.playerId));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const num = Math.floor(100000 + Math.random() * 900000);
    const candidate = `HC-${num}`;
    if (!usedIds.has(candidate)) {
      return candidate;
    }
  }
  return `HC-${Date.now().toString().slice(-6)}`;
}

function resolveScopeKeys(session: AuthSession): {
  metaKey: string;
  collectionKey: string;
  legacyKey: string;
  v3MetaKey: string;
  v3ColManifestKey: string;
  v3ColChunkPrefix: string;
} {
  if (session.mode === 'user' && session.username) {
    const userKey = session.username.trim().toLowerCase();
    return {
      metaKey: `${USER_META_PREFIX}${userKey}`,
      collectionKey: `${USER_COLLECTION_PREFIX}${userKey}`,
      legacyKey: `${USER_SAVE_PREFIX}${userKey}`,
      v3MetaKey: `${V3_USER_META_PREFIX}${userKey}`,
      v3ColManifestKey: `${V3_USER_COL_MANIFEST_PREFIX}${userKey}`,
      v3ColChunkPrefix: `${V3_USER_COL_CHUNK_PREFIX}${userKey}:`,
    };
  }
  return {
    metaKey: GUEST_META_KEY,
    collectionKey: GUEST_COLLECTION_KEY,
    legacyKey: GUEST_SAVE_KEY,
    v3MetaKey: V3_GUEST_META_KEY,
    v3ColManifestKey: V3_GUEST_COL_MANIFEST_KEY,
    v3ColChunkPrefix: V3_GUEST_COL_CHUNK_PREFIX,
  };
}

function isValidCollectionManifest(raw: unknown): raw is PlayerCollectionManifest {
  if (!isRecord(raw)) return false;
  return (
    raw.version === 3 &&
    Array.isArray(raw.chunkIds) &&
    isRecord(raw.chunkUids) &&
    isRecord(raw.uidToChunkId) &&
    Array.isArray(raw.orderedUids)
  );
}

export function createAuthService(driver: KeyValueDriver = createDefaultKvDriver()): AuthAdapter {
  const manifestCache = new Map<string, PlayerCollectionManifest>();
  async function loadAccountsMap(): Promise<Record<string, AccountRecord>> {
    const raw = await driver.get<unknown>(ACCOUNTS_KEY);
    if (!isRecord(raw)) {
      return {};
    }
    return raw as Record<string, AccountRecord>;
  }

  async function saveAccountsMap(map: Record<string, AccountRecord>): Promise<void> {
    await driver.set(ACCOUNTS_KEY, map);
  }

  async function getSession(): Promise<AuthSession> {
    const raw = await driver.get<unknown>(SESSION_KEY);
    if (!isRecord(raw) || raw.mode !== 'user' || typeof raw.username !== 'string') {
      return createGuestSession();
    }
    const accounts = await loadAccountsMap();
    const key = raw.username.trim().toLowerCase();
    const record = accounts[key];
    if (!record) {
      return createGuestSession();
    }
    return {
      mode: 'user',
      username: record.username,
      playerId: record.playerId,
      createdAt: record.createdAt,
    };
  }

  async function saveMetaState(
    session: AuthSession,
    metaState: PlayerMetaSaveState,
  ): Promise<void> {
    const { v3MetaKey } = resolveScopeKeys(session);
    await driver.set(v3MetaKey, { ...metaState, version: 3 });
  }

  async function saveCollectionIncremental(
    session: AuthSession,
    items: readonly StoredCollectionItem[],
    delta?: CollectionDeltaHint,
    now: number = Date.now(),
  ): Promise<void> {
    const { v3ColManifestKey, v3ColChunkPrefix } = resolveScopeKeys(session);
    const existingRaw =
      manifestCache.get(v3ColManifestKey) ?? (await driver.get<unknown>(v3ColManifestKey));
    const existingManifest = isValidCollectionManifest(existingRaw) ? existingRaw : null;

    const itemByUid = new Map<string, StoredCollectionItem>();
    const orderedUids: string[] = [];
    for (const item of items) {
      itemByUid.set(item.uid, item);
      orderedUids.push(item.uid);
    }

    const canIncremental =
      existingManifest !== null &&
      !delta?.fullSync &&
      ((delta?.addedOrUpdatedUids?.length ?? 0) > 0 || (delta?.removedUids?.length ?? 0) > 0);

    if (!canIncremental) {
      const nextChunkIds: string[] = [];
      const nextChunkUids: Record<string, string[]> = {};
      const nextUidToChunkId: Record<string, string> = {};
      const writes: Promise<void>[] = [];

      for (let i = 0; i < items.length; i += COLLECTION_CHUNK_SIZE) {
        const slice = items.slice(i, i + COLLECTION_CHUNK_SIZE);
        const chunkIndex = Math.floor(i / COLLECTION_CHUNK_SIZE);
        const chunkId = `c${String(chunkIndex).padStart(4, '0')}`;
        nextChunkIds.push(chunkId);
        nextChunkUids[chunkId] = slice.map((item) => {
          nextUidToChunkId[item.uid] = chunkId;
          return item.uid;
        });
        writes.push(
          driver.set(`${v3ColChunkPrefix}${chunkId}`, {
            version: 3,
            chunkId,
            items: slice,
            updatedAt: now,
          } satisfies PlayerCollectionChunk),
        );
      }

      if (existingManifest) {
        const nextSet = new Set(nextChunkIds);
        for (const oldCid of existingManifest.chunkIds) {
          if (!nextSet.has(oldCid)) {
            writes.push(driver.del(`${v3ColChunkPrefix}${oldCid}`));
          }
        }
      }

      const nextManifest: PlayerCollectionManifest = {
        version: 3,
        chunkIds: nextChunkIds,
        chunkUids: nextChunkUids,
        uidToChunkId: nextUidToChunkId,
        orderedUids,
        totalCount: items.length,
        updatedAt: now,
      };
      manifestCache.set(v3ColManifestKey, nextManifest);
      writes.push(driver.set(v3ColManifestKey, nextManifest));
      await Promise.all(writes);
      return;
    }

    // 增量更新：只重写发生增删改的 64 张分块，其余数千张老卡分块零写入
    const chunkIds = [...existingManifest.chunkIds];
    const chunkUids: Record<string, string[]> = {};
    for (const cid of chunkIds) {
      chunkUids[cid] = [...(existingManifest.chunkUids[cid] ?? [])];
    }
    const uidToChunkId: Record<string, string> = { ...existingManifest.uidToChunkId };
    const dirtyChunkIds = new Set<string>();
    const deletedChunkIds = new Set<string>();

    for (const removedUid of delta?.removedUids ?? []) {
      const cid = uidToChunkId[removedUid];
      if (!cid) continue;
      delete uidToChunkId[removedUid];
      if (chunkUids[cid]) {
        chunkUids[cid] = chunkUids[cid]!.filter((id) => id !== removedUid);
        dirtyChunkIds.add(cid);
      }
    }

    let nextSeq =
      chunkIds.reduce((maxSeq, cid) => {
        const parsed = Number.parseInt(cid.replace(/^c/, ''), 10);
        return Number.isFinite(parsed) ? Math.max(maxSeq, parsed + 1) : maxSeq;
      }, 0) || chunkIds.length;

    for (const uid of delta?.addedOrUpdatedUids ?? []) {
      if (!itemByUid.has(uid)) continue;
      const existingCid = uidToChunkId[uid];
      if (existingCid && chunkUids[existingCid]) {
        dirtyChunkIds.add(existingCid);
        continue;
      }
      // 寻找未满的现有分块，优先复用，否则新开一个分块
      let targetCid = chunkIds.find((cid) => (chunkUids[cid]?.length ?? 0) < COLLECTION_CHUNK_SIZE);
      if (!targetCid) {
        targetCid = `c${String(nextSeq).padStart(4, '0')}`;
        nextSeq += 1;
        chunkIds.push(targetCid);
        chunkUids[targetCid] = [];
      }
      chunkUids[targetCid]!.push(uid);
      uidToChunkId[uid] = targetCid;
      dirtyChunkIds.add(targetCid);
    }

    const finalChunkIds: string[] = [];
    for (const cid of chunkIds) {
      const list = (chunkUids[cid] ?? []).filter((id) => itemByUid.has(id));
      chunkUids[cid] = list;
      if (list.length === 0) {
        delete chunkUids[cid];
        dirtyChunkIds.delete(cid);
        deletedChunkIds.add(cid);
      } else {
        finalChunkIds.push(cid);
      }
    }

    const ops: Promise<void>[] = [];
    for (const cid of dirtyChunkIds) {
      const chunkItems = (chunkUids[cid] ?? [])
        .map((id) => itemByUid.get(id))
        .filter((x): x is StoredCollectionItem => Boolean(x));
      ops.push(
        driver.set(`${v3ColChunkPrefix}${cid}`, {
          version: 3,
          chunkId: cid,
          items: chunkItems,
          updatedAt: now,
        } satisfies PlayerCollectionChunk),
      );
    }
    for (const cid of deletedChunkIds) {
      ops.push(driver.del(`${v3ColChunkPrefix}${cid}`));
    }

    const nextManifest: PlayerCollectionManifest = {
      version: 3,
      chunkIds: finalChunkIds,
      chunkUids,
      uidToChunkId,
      orderedUids,
      totalCount: items.length,
      updatedAt: now,
    };
    manifestCache.set(v3ColManifestKey, nextManifest);
    ops.push(driver.set(v3ColManifestKey, nextManifest));
    await Promise.all(ops);
  }

  async function saveCollectionState(
    session: AuthSession,
    collectionState: PlayerCollectionSaveState,
  ): Promise<void> {
    await saveCollectionIncremental(
      session,
      collectionState.items,
      { fullSync: true },
      collectionState.updatedAt,
    );
  }

  async function saveCurrentState(
    session: AuthSession,
    saveState: PlayerSaveState,
    options?: { skipSanitize?: boolean },
  ): Promise<void> {
    const now = Date.now();
    const clean = options?.skipSanitize
      ? saveState
      : sanitizePlayerSave(saveState, now);
    const meta = toMetaFromSave(clean, now);
    const collection = toCollectionFromSave(clean, now);
    await Promise.all([
      saveMetaState(session, meta),
      saveCollectionIncremental(session, collection.items, { fullSync: true }, now),
    ]);
  }

  async function readV3CollectionItems(
    v3ColManifestKey: string,
    v3ColChunkPrefix: string,
    preloadedManifest?: unknown,
  ): Promise<StoredCollectionItem[]> {
    const rawManifest =
      preloadedManifest !== undefined
        ? preloadedManifest
        : await driver.get<unknown>(v3ColManifestKey);
    if (!isValidCollectionManifest(rawManifest)) {
      return [];
    }
    manifestCache.set(v3ColManifestKey, rawManifest);
    if (rawManifest.chunkIds.length === 0) {
      return [];
    }
    const chunkKeys = rawManifest.chunkIds.map((cid) => `${v3ColChunkPrefix}${cid}`);
    const rawChunks = driver.getMany
      ? await driver.getMany<unknown>(chunkKeys)
      : await Promise.all(chunkKeys.map((key) => driver.get<unknown>(key)));
    const byUid = new Map<string, StoredCollectionItem>();
    const fallbackItems: StoredCollectionItem[] = [];
    for (const rawChunk of rawChunks) {
      if (isRecord(rawChunk) && Array.isArray(rawChunk.items)) {
        for (const item of rawChunk.items as StoredCollectionItem[]) {
          if (item && typeof item.uid === 'string') {
            byUid.set(item.uid, item);
            fallbackItems.push(item);
          }
        }
      }
    }
    const ordered: StoredCollectionItem[] = [];
    const seen = new Set<string>();
    for (const uid of rawManifest.orderedUids) {
      const matched = byUid.get(uid);
      if (matched && !seen.has(uid)) {
        ordered.push(matched);
        seen.add(uid);
      }
    }
    for (const item of fallbackItems) {
      if (!seen.has(item.uid)) {
        ordered.push(item);
        seen.add(item.uid);
      }
    }
    return ordered;
  }

  async function loadSaveForSession(session: AuthSession): Promise<PlayerSaveState> {
    const now = Date.now();
    const {
      metaKey,
      collectionKey,
      legacyKey,
      v3MetaKey,
      v3ColManifestKey,
      v3ColChunkPrefix,
    } = resolveScopeKeys(session);

    // 1. 优先读取 V3（热 Meta + 分块增量库存；优先单事务 getMany 并发批量读取）
    const [rawV3Meta, rawV3Manifest] = driver.getMany
      ? await driver.getMany<unknown>([v3MetaKey, v3ColManifestKey])
      : await Promise.all([
          driver.get<unknown>(v3MetaKey),
          driver.get<unknown>(v3ColManifestKey),
        ]);
    if (isRecord(rawV3Meta) || isValidCollectionManifest(rawV3Manifest)) {
      const items = await readV3CollectionItems(
        v3ColManifestKey,
        v3ColChunkPrefix,
        rawV3Manifest,
      );
      const meta = sanitizePlayerMeta(rawV3Meta, items, now);
      if (isRecord(rawV3Meta) && rawV3Meta.xpCurveVersion !== XP_CURVE_VERSION) {
        await saveMetaState(session, meta);
      }
      return {
        version: 2,
        level: meta.level,
        currentXp: meta.currentXp,
        gold: meta.gold,
        pityCounter: meta.pityNewSCounter,
        pityNewSCounter: meta.pityNewSCounter,
        specialDupStreak: meta.specialDupStreak,
        packInventory: meta.packInventory,
        collection: items as HumanCard[],
        storedCollection: items,
        shop: meta.shop,
        activePull: meta.activePull,
        legendaryQueue: meta.legendaryQueue,
        discoveredSpecialIds: meta.discoveredSpecialIds,
        xpCurveVersion: meta.xpCurveVersion,
        achievementMeta: meta.achievementMeta,
        updatedAt: meta.updatedAt,
      };
    }

    // 2. 自动无损迁移 V2 冷热双 Key -> V3 分块增量存盘（保留 V2 作兜底）
    const [rawMeta, rawCollection] = await Promise.all([
      driver.get<unknown>(metaKey),
      driver.get<unknown>(collectionKey),
    ]);

    if (isRecord(rawMeta) || isRecord(rawCollection)) {
      const items: StoredCollectionItem[] =
        isRecord(rawCollection) && Array.isArray(rawCollection.items)
          ? (rawCollection.items as StoredCollectionItem[])
          : Array.isArray(rawCollection)
            ? (rawCollection as StoredCollectionItem[])
            : [];
      const meta = sanitizePlayerMeta(rawMeta, items, now);
      await Promise.all([
        saveMetaState(session, meta),
        saveCollectionIncremental(session, items, { fullSync: true }, now),
      ]);
      return {
        version: 2,
        level: meta.level,
        currentXp: meta.currentXp,
        gold: meta.gold,
        pityCounter: meta.pityNewSCounter,
        pityNewSCounter: meta.pityNewSCounter,
        specialDupStreak: meta.specialDupStreak,
        packInventory: meta.packInventory,
        collection: items as HumanCard[],
        storedCollection: items,
        shop: meta.shop,
        activePull: meta.activePull,
        legendaryQueue: meta.legendaryQueue,
        discoveredSpecialIds: meta.discoveredSpecialIds,
        xpCurveVersion: meta.xpCurveVersion,
        achievementMeta: meta.achievementMeta,
        updatedAt: meta.updatedAt,
      };
    }

    // 3. 探测并无损迁移 V1 单 Key 存档 -> V3（保留 V1 作兜底）
    const rawLegacy = await driver.get<unknown>(legacyKey);
    if (isRecord(rawLegacy)) {
      const migrated = sanitizePlayerSave(rawLegacy, now);
      const storedItems = toStoredCollectionItems(migrated.collection);
      const migratedWithRefs: PlayerSaveState = {
        ...migrated,
        storedCollection: storedItems,
      };
      await Promise.all([
        saveMetaState(session, toMetaFromSave(migratedWithRefs, now)),
        saveCollectionIncremental(session, storedItems, { fullSync: true }, now),
      ]);
      return migratedWithRefs;
    }

    return createDefaultPlayerSave(now);
  }

  async function listAccounts(): Promise<string[]> {
    const accounts = await loadAccountsMap();
    return Object.values(accounts)
      .sort((a, b) => b.lastLoginAt - a.lastLoginAt)
      .map((a) => a.username);
  }

  async function loadInitialSessionAndSave() {
    const session = await getSession();
    const [saveState, knownAccounts] = await Promise.all([
      loadSaveForSession(session),
      listAccounts(),
    ]);
    return { session, saveState, knownAccounts };
  }

  async function register(
    usernameRaw: string,
    password: string,
    currentGuestSave: PlayerSaveState,
  ): Promise<AuthResult> {
    const usernameCheck = validateUsername(usernameRaw);
    if (!usernameCheck.valid) {
      return { ok: false, error: usernameCheck.error };
    }
    const pwdError = validatePassword(password);
    if (pwdError) {
      return { ok: false, error: pwdError };
    }

    const accounts = await loadAccountsMap();
    if (accounts[usernameCheck.key]) {
      return { ok: false, error: '该用户名已存在，请直接登录或更换用户名' };
    }

    const now = Date.now();
    const salt = generateSaltHex();
    const passwordHash = await hashPasswordWithSalt(password, salt);
    const playerId = generatePlayerId(accounts);

    const record: AccountRecord = {
      playerId,
      username: usernameCheck.username,
      usernameKey: usernameCheck.key,
      salt,
      passwordHash,
      createdAt: now,
      lastLoginAt: now,
    };

    const inheritedSave = sanitizePlayerSave(currentGuestSave, now);
    accounts[usernameCheck.key] = record;

    await saveAccountsMap(accounts);
    const nextSession: AuthSession = {
      mode: 'user',
      username: record.username,
      playerId: record.playerId,
      createdAt: record.createdAt,
    };
    await saveCurrentState(nextSession, inheritedSave, { skipSanitize: true });
    // 注册绑定后重置游客存档槽（含 V1/V2/V3），避免退出登录后出现同一张卡的同设备克隆
    const guestManifestRaw =
      manifestCache.get(V3_GUEST_COL_MANIFEST_KEY) ??
      (await driver.get<unknown>(V3_GUEST_COL_MANIFEST_KEY));
    const guestChunkDeletes: Promise<void>[] = [];
    if (isValidCollectionManifest(guestManifestRaw)) {
      for (const cid of guestManifestRaw.chunkIds) {
        guestChunkDeletes.push(driver.del(`${V3_GUEST_COL_CHUNK_PREFIX}${cid}`));
      }
    }
    manifestCache.delete(V3_GUEST_COL_MANIFEST_KEY);
    await Promise.all([
      ...guestChunkDeletes,
      driver.del(V3_GUEST_META_KEY),
      driver.del(V3_GUEST_COL_MANIFEST_KEY),
      driver.del(GUEST_META_KEY),
      driver.del(GUEST_COLLECTION_KEY),
      driver.del(GUEST_SAVE_KEY),
    ]);

    await driver.set(SESSION_KEY, nextSession);

    const knownAccounts = Object.values(accounts)
      .sort((a, b) => b.lastLoginAt - a.lastLoginAt)
      .map((a) => a.username);

    return {
      ok: true,
      session: nextSession,
      saveState: inheritedSave,
      knownAccounts,
    };
  }

  async function login(
    usernameRaw: string,
    password: string,
    currentSession: AuthSession,
    currentSave: PlayerSaveState,
  ): Promise<AuthResult> {
    const trimmed = usernameRaw.trim();
    if (!trimmed || !password) {
      return { ok: false, error: '请输入用户名与密码' };
    }

    const accounts = await loadAccountsMap();
    const key = trimmed.toLowerCase();
    const record = accounts[key];
    if (!record) {
      return { ok: false, error: '账号不存在，请先注册或检查用户名' };
    }

    const candidateHash = await hashPasswordWithSalt(password, record.salt);
    if (!constantTimeEquals(candidateHash, record.passwordHash)) {
      return { ok: false, error: '密码错误，请重新输入' };
    }

    await saveCurrentState(currentSession, currentSave);

    const now = Date.now();
    accounts[key] = { ...record, lastLoginAt: now };
    await saveAccountsMap(accounts);

    const nextSession: AuthSession = {
      mode: 'user',
      username: record.username,
      playerId: record.playerId,
      createdAt: record.createdAt,
    };
    await driver.set(SESSION_KEY, nextSession);

    const saveState = await loadSaveForSession(nextSession);
    const knownAccounts = Object.values(accounts)
      .sort((a, b) => b.lastLoginAt - a.lastLoginAt)
      .map((a) => a.username);

    return {
      ok: true,
      session: nextSession,
      saveState,
      knownAccounts,
    };
  }

  async function changePassword(
    usernameRaw: string,
    oldPassword: string,
    newPassword: string,
  ): Promise<AuthResult> {
    const key = usernameRaw.trim().toLowerCase();
    const accounts = await loadAccountsMap();
    const record = accounts[key];
    if (!record) {
      return { ok: false, error: '未找到当前账号信息' };
    }

    const oldHash = await hashPasswordWithSalt(oldPassword, record.salt);
    if (!constantTimeEquals(oldHash, record.passwordHash)) {
      return { ok: false, error: '原密码不正确' };
    }

    const pwdError = validatePassword(newPassword);
    if (pwdError) {
      return { ok: false, error: pwdError };
    }

    const nextSalt = generateSaltHex();
    const nextHash = await hashPasswordWithSalt(newPassword, nextSalt);
    accounts[key] = {
      ...record,
      salt: nextSalt,
      passwordHash: nextHash,
    };
    await saveAccountsMap(accounts);

    return { ok: true };
  }

  async function logout(
    currentSession: AuthSession,
    currentSave: PlayerSaveState,
  ): Promise<AuthResult> {
    if (currentSession.mode === 'user' && currentSession.username) {
      await saveCurrentState(currentSession, currentSave);
    }

    const guestSession = createGuestSession();
    await driver.set(SESSION_KEY, guestSession);
    const saveState = await loadSaveForSession(guestSession);
    const knownAccounts = await listAccounts();

    return {
      ok: true,
      session: guestSession,
      saveState,
      knownAccounts,
    };
  }

  return {
    getSession,
    loadInitialSessionAndSave,
    saveCurrentState,
    saveMetaState,
    saveCollectionState,
    saveCollectionIncremental,
    register,
    login,
    changePassword,
    logout,
    listAccounts,
  };
}

export const authService = createAuthService();
