import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import { createInitialPackInventory, INITIAL_GOLD, PACK_TIER_ORDER } from '../data/packs';
import { getXpForNextLevel } from '../engine/leveling';
import { createInitialShopState, syncShopFreeRefreshes } from '../engine/shop';
import {
  AccountRecord,
  AuthAdapter,
  AuthResult,
  AuthSession,
  PlayerSaveState,
} from '../types/account';
import { HumanCard } from '../types/card';
import { PackInventory, ShopState } from '../types/shop';

const SESSION_KEY = 'hc:v1:session';
const ACCOUNTS_KEY = 'hc:v1:accounts';
const GUEST_SAVE_KEY = 'hc:v1:save:guest';
const USER_SAVE_PREFIX = 'hc:v1:save:user:';

export interface KeyValueDriver {
  get<T>(key: string): Promise<T | undefined>;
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
    version: 1,
    level: 1,
    currentXp: 0,
    gold: INITIAL_GOLD,
    pityCounter: 0,
    packInventory: createInitialPackInventory(),
    collection: [],
    shop: createInitialShopState(1, now),
    activePull: null,
    legendaryQueue: [],
    discoveredSpecialIds: [],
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

function extractSpecialIdsFromCards(cards: readonly HumanCard[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const card of cards) {
    if (
      card.isCelebrity &&
      (card.rarity === 'S' || card.rarity === 'F') &&
      typeof card.templateId === 'string'
    ) {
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
  fallbackCards: readonly HumanCard[],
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
  // 旧存档尚未初始化 discoveredSpecialIds：扫描当前仓库/待结算卡牌自动回填
  return extractSpecialIdsFromCards(fallbackCards);
}

export function sanitizePlayerSave(raw: unknown, now: number = Date.now()): PlayerSaveState {
  if (!isRecord(raw)) {
    return createDefaultPlayerSave(now);
  }

  const level =
    typeof raw.level === 'number' && Number.isFinite(raw.level) && raw.level >= 1
      ? Math.floor(raw.level)
      : 1;
  const maxXp = getXpForNextLevel(level);
  const currentXp =
    typeof raw.currentXp === 'number' && Number.isFinite(raw.currentXp) && raw.currentXp >= 0
      ? Math.min(maxXp - 1, Math.floor(raw.currentXp))
      : 0;
  const gold =
    typeof raw.gold === 'number' && Number.isFinite(raw.gold) && raw.gold >= 0
      ? Math.floor(raw.gold)
      : INITIAL_GOLD;
  const pityCounter =
    typeof raw.pityCounter === 'number' &&
    Number.isFinite(raw.pityCounter) &&
    raw.pityCounter >= 0
      ? Math.floor(raw.pityCounter)
      : 0;

  const packInventory = sanitizePackInventory(raw.packInventory);
  const collection = Array.isArray(raw.collection) ? (raw.collection as HumanCard[]) : [];
  const shop = sanitizeShopState(raw.shop, level, now);
  const activePull = isRecord(raw.activePull)
    ? (raw.activePull as unknown as PlayerSaveState['activePull'])
    : null;
  const legendaryQueue = Array.isArray(raw.legendaryQueue)
    ? (raw.legendaryQueue as PlayerSaveState['legendaryQueue'])
    : [];
  const discoveredSpecialIds = sanitizeDiscoveredSpecialIds(raw.discoveredSpecialIds, [
    ...collection,
    ...(activePull?.cards ?? []),
    ...legendaryQueue.map((item) => item.card),
  ]);

  return {
    version: 1,
    level,
    currentXp,
    gold,
    pityCounter,
    packInventory,
    collection,
    shop,
    activePull,
    legendaryQueue,
    discoveredSpecialIds,
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : now,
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

/**
 * 纯 TypeScript SHA-256 仅作为非安全上下文兜底；浏览器与现代测试环境优先走 Web Crypto API。
 */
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

function userSaveKey(usernameKey: string): string {
  return `${USER_SAVE_PREFIX}${usernameKey}`;
}

export function createAuthService(driver: KeyValueDriver = createDefaultKvDriver()): AuthAdapter {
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

  async function saveCurrentState(session: AuthSession, saveState: PlayerSaveState): Promise<void> {
    const clean = sanitizePlayerSave(saveState, Date.now());
    if (session.mode === 'user' && session.username) {
      await driver.set(userSaveKey(session.username.trim().toLowerCase()), clean);
    } else {
      await driver.set(GUEST_SAVE_KEY, clean);
    }
  }

  async function loadSaveForSession(session: AuthSession): Promise<PlayerSaveState> {
    const now = Date.now();
    if (session.mode === 'user' && session.username) {
      const raw = await driver.get<unknown>(userSaveKey(session.username.trim().toLowerCase()));
      return sanitizePlayerSave(raw, now);
    }
    const rawGuest = await driver.get<unknown>(GUEST_SAVE_KEY);
    return sanitizePlayerSave(rawGuest, now);
  }

  async function listAccounts(): Promise<string[]> {
    const accounts = await loadAccountsMap();
    return Object.values(accounts)
      .sort((a, b) => b.lastLoginAt - a.lastLoginAt)
      .map((a) => a.username);
  }

  async function loadInitialSessionAndSave() {
    const session = await getSession();
    const saveState = await loadSaveForSession(session);
    const knownAccounts = await listAccounts();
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
    await driver.set(userSaveKey(usernameCheck.key), inheritedSave);
    // 注册绑定后重置游客存档槽，避免退出登录后出现同一张卡的同设备克隆
    await driver.del(GUEST_SAVE_KEY);

    const nextSession: AuthSession = {
      mode: 'user',
      username: record.username,
      playerId: record.playerId,
      createdAt: record.createdAt,
    };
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

    // 切换前先落盘当前会话存档，确保原账号或游客进度不丢失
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

    const rawUserSave = await driver.get<unknown>(userSaveKey(key));
    const saveState = sanitizePlayerSave(rawUserSave, now);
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
    const rawGuest = await driver.get<unknown>(GUEST_SAVE_KEY);
    const saveState = sanitizePlayerSave(rawGuest, Date.now());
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
    register,
    login,
    changePassword,
    logout,
    listAccounts,
  };
}

export const authService = createAuthService();
