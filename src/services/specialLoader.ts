import { get as idbGet, set as idbSet } from 'idb-keyval';
import { calculateCardGoldValue } from '../engine/pricing';
import { StoredCollectionItem, StoredSpecialCardRef } from '../types/account';
import { HumanCard, RARITY_META, Rarity } from '../types/card';
import {
  SPECIAL_RARITIES,
  SpecialCardRuntime,
  SpecialCardsManifest,
  SpecialRarity,
} from '../types/specialCard';
import { rollRandomSpecialAge } from './specialAge';
import { isSpecialCardRuntime } from './specialCardSchema';
import { buildSpecialRegistry, SpecialRegistry } from './specialRegistry';

export const SPECIAL_MANIFEST_PATH = 'data/special/manifest.json';
const SPECIAL_IDB_CACHE_KEY = 'hc:v2:cache:special';

export const LEGACY_CELEBRITY_ID_MAP: Readonly<Record<string, string>> = {
  'chang-kaishen': 'jiang-jieshi',
  'faker': 't1-faker',
  'knight': 'blg-knight',
  'zmjjkk': 'edg-zmjjkk',
  'hui-jiayin': 'xu-jiayin',
  'gumayusi': 't1-gumayusi',
  'keria': 't1-keria',
  'park-jae-hyuk': 'gen-ruler',
  'canyon': 'gen-canyon',
  'oner-mun-hyeon-jun': 't1-oner',
  'zeus': 't1-zeus',
  'new-fool-1': 'gen-chovy-special',
  'zeus-copy': 't1-zeus-special',
  'viper': 'blg-viper',
  'xiaohu': 'rng-xiaohu',
  'deft': 'drx-deft',
  '369-bai-jiahao': 'tes-369',
  '369-copy': 'tes-369-special',
  'uzi-jian-zihao': 'rng-uzi',
  'jackeylove': 'tes-jackeylove',
  'elk': 'blg-elk',
  'theshy': 'ig-theshy',
};

export interface SpecialLibraryIndex {
  manifest: SpecialCardsManifest | null;
  cards: SpecialCardRuntime[];
  cardsByRarity: Record<SpecialRarity, SpecialCardRuntime[]>;
  drawableByRarity: Record<SpecialRarity, SpecialCardRuntime[]>;
  cardById: Map<string, SpecialCardRuntime>;
  legacyIdMap: Map<string, SpecialCardRuntime>;
  uniqueNameRarityMap: Map<string, SpecialCardRuntime | null>;
  registry: SpecialRegistry;
  chunksByPath?: Record<string, { hash: string; cards: SpecialCardRuntime[] }>;
}

interface PersistedSpecialLibrarySnapshot {
  manifest: SpecialCardsManifest;
  shards: Record<SpecialRarity, SpecialCardRuntime[]>;
  chunksByPath?: Record<string, { hash: string; cards: SpecialCardRuntime[] }>;
}

function createEmptyRarityBuckets(): Record<SpecialRarity, SpecialCardRuntime[]> {
  return {
    S: [],
    A: [],
    B: [],
    C: [],
    D: [],
    F: [],
  };
}

export function createEmptySpecialLibraryIndex(): SpecialLibraryIndex {
  return {
    manifest: null,
    cards: [],
    cardsByRarity: createEmptyRarityBuckets(),
    drawableByRarity: createEmptyRarityBuckets(),
    cardById: new Map(),
    legacyIdMap: new Map(),
    uniqueNameRarityMap: new Map(),
    registry: buildSpecialRegistry([], null),
  };
}

export function buildSpecialLibraryIndex(
  cards: readonly SpecialCardRuntime[],
  manifest: SpecialCardsManifest | null = null,
  chunksByPath?: Record<string, { hash: string; cards: SpecialCardRuntime[] }>,
): SpecialLibraryIndex {
  const cardsByRarity = createEmptyRarityBuckets();
  const drawableByRarity = createEmptyRarityBuckets();
  const cardById = new Map<string, SpecialCardRuntime>();
  const legacyIdMap = new Map<string, SpecialCardRuntime>();
  const uniqueNameRarityMap = new Map<string, SpecialCardRuntime | null>();

  for (const card of cards) {
    cardsByRarity[card.rarity].push(card);
    if (card.drawable !== false) {
      drawableByRarity[card.rarity].push(card);
    }
    cardById.set(card.id, card);
    if (Array.isArray(card.legacyIds)) {
      for (const oldId of card.legacyIds) {
        if (!legacyIdMap.has(oldId)) {
          legacyIdMap.set(oldId, card);
        }
      }
    }
    const nameKey = `${card.rarity}|${card.name}`;
    uniqueNameRarityMap.set(nameKey, uniqueNameRarityMap.has(nameKey) ? null : card);
  }

  return {
    manifest,
    cards: [...cards],
    cardsByRarity,
    drawableByRarity,
    cardById,
    legacyIdMap,
    uniqueNameRarityMap,
    registry: buildSpecialRegistry(cards, manifest),
    ...(chunksByPath ? { chunksByPath } : {}),
  };
}

export function resolvePublicUrl(assetPath: string, baseOverride?: string): string {
  if (/^(https?:|data:|blob:)/i.test(assetPath)) {
    return assetPath;
  }
  const base = baseOverride ?? (import.meta.env.BASE_URL || './');
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = assetPath.replace(/^\.?\//, '');
  if (typeof window !== 'undefined' && /^https?:/i.test(window.location.href)) {
    try {
      const currentUrl = new URL(window.location.href);
      if (cleanBase === './' && !currentUrl.pathname.endsWith('/')) {
        const lastSeg = currentUrl.pathname.split('/').pop() ?? '';
        if (lastSeg && !lastSeg.includes('.')) {
          currentUrl.pathname = `${currentUrl.pathname}/`;
        }
      }
      const baseUrl = new URL(cleanBase, currentUrl.href);
      return new URL(cleanPath, baseUrl).href;
    } catch {
      // 回退相对路径字符串拼接
    }
  }
  return `${cleanBase}${cleanPath}`;
}

function getBuildCacheToken(): string {
  return typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__.trim() : '';
}

export function appendCacheBustQuery(url: string, version?: string): string {
  if (!url || /^(data:|blob:)/i.test(url)) {
    return url;
  }
  const token = version?.trim() || getBuildCacheToken();
  if (!token || /[?&]v=/.test(url)) {
    return url;
  }
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${encodeURIComponent(token)}`;
}

export type PortraitQuality = 'full' | 'thumbs';

export function buildSpecialPortraitAssetPath(
  rarity: Rarity,
  id: string,
  quality: PortraitQuality = 'full',
): string {
  return `assets/special/${quality}/${rarity}/${id}.webp`;
}

export function resolveCardPortraitUrl(
  card: Pick<HumanCard, 'portraitPath' | 'templateId' | 'portraitVersion' | 'rarity' | 'assetKey'>,
  quality: PortraitQuality = 'full',
  specialCardMap?: ReadonlyMap<string, SpecialCardRuntime>,
): string | undefined {
  if (card.templateId && specialCardMap) {
    const matched = specialCardMap.get(card.templateId);
    if (matched) {
      const url = resolvePublicUrl(
        buildSpecialPortraitAssetPath(matched.rarity, matched.assetKey ?? matched.id, quality),
      );
      return appendCacheBustQuery(url, matched.portraitVersion ?? card.portraitVersion);
    }
  }

  let rawSrc = card.portraitPath;
  if (rawSrc && /^assets\/special\/(full|thumbs)\//i.test(rawSrc)) {
    rawSrc = rawSrc.replace(
      /^assets\/special\/(full|thumbs)\//i,
      `assets/special/${quality}/`,
    );
  } else if (!rawSrc && (card.assetKey || card.templateId)) {
    rawSrc = buildSpecialPortraitAssetPath(card.rarity, (card.assetKey ?? card.templateId)!, quality);
  } else if (
    rawSrc &&
    /^assets\/celebrities\//i.test(rawSrc) &&
    card.templateId
  ) {
    rawSrc = buildSpecialPortraitAssetPath(card.rarity, card.assetKey ?? card.templateId, quality);
  }

  if (!rawSrc) {
    return undefined;
  }
  const resolved = resolvePublicUrl(rawSrc);
  return appendCacheBustQuery(resolved, card.portraitVersion);
}

export function computeSpecialCardGoldValue(
  card: Pick<SpecialCardRuntime, 'rarity' | 'totalScore' | 'customGold'>,
): number {
  if (card.rarity === 'S') {
    // 严格按 114 G 基准映射 80~160 G 整数，忽略旧版遗留高额 customGold
    return calculateCardGoldValue('S', card.totalScore);
  }
  if (card.rarity === 'F') {
    return card.customGold ?? 0;
  }
  return card.customGold ?? calculateCardGoldValue(card.rarity, card.totalScore);
}

export function computeSpecialCardXpValue(
  card: Pick<SpecialCardRuntime, 'rarity' | 'customXp'>,
): number {
  const meta = RARITY_META[card.rarity];
  if (card.customXp === undefined) {
    return meta.defaultXp;
  }
  if ((card.rarity === 'S' || card.rarity === 'F') && card.customXp > 10) {
    return Math.round(card.customXp * 2.1);
  }
  return Math.max(meta.defaultXp, card.customXp);
}

export function specialCardToHumanCard(
  template: SpecialCardRuntime,
  options: {
    serialNumber: string;
    uid?: string;
    quality?: PortraitQuality;
    rng?: () => number;
    currentYear?: number;
    obtainedAt?: number;
  },
): HumanCard {
  const agePreview = rollRandomSpecialAge(template.birthYear, template.deathYear, {
    rng: options.rng,
    currentYear: options.currentYear,
  });
  const quality = options.quality ?? 'full';

  return {
    uid: options.uid ?? `special-${template.id}`,
    serialNumber: options.serialNumber,
    templateId: template.id,
    isCelebrity: true,
    rarity: template.rarity,
    name: template.name,
    originalName: template.originalName,
    gender: template.gender,
    era: template.era,
    civilization: template.civilization,
    occupation: template.occupation,
    shortBio: template.shortBio,
    domainName: template.rarity === 'S' ? template.domainName : undefined,
    domainRank: template.rarity === 'S' ? template.domainRank : undefined,
    totalScore: template.totalScore,
    birthDate: agePreview.birthDate,
    deathDate: agePreview.deathDate,
    ageDisplay: agePreview.ageDisplay,
    remainingLifespan: agePreview.remainingLifespan,
    snapshotAge: agePreview.age,
    stats: { ...template.stats },
    talents: template.talents.map((t) => ({ ...t })),
    xpValue: computeSpecialCardXpValue(template),
    goldValue: computeSpecialCardGoldValue(template),
    portraitPath: buildSpecialPortraitAssetPath(
      template.rarity,
      template.assetKey ?? template.id,
      quality,
    ),
    portraitVersion: template.portraitVersion,
    ...(template.fxPreset ? { fxPreset: template.fxPreset } : {}),
    ...(template.series ? { series: template.series } : {}),
    ...(template.themeVariant ? { themeVariant: template.themeVariant } : {}),
    ...(template.portraitMode ? { portraitMode: template.portraitMode } : {}),
    ...(template.assetKey ? { assetKey: template.assetKey } : {}),
    obtainedAt: options.obtainedAt ?? Date.now(),
  };
}

export function isStoredSpecialCardRef(item: StoredCollectionItem): item is StoredSpecialCardRef {
  return Boolean(
    item &&
      typeof item === 'object' &&
      item.isCelebrity === true &&
      typeof (item as StoredSpecialCardRef).templateId === 'string' &&
      !('stats' in item),
  );
}

export function resolveMatchedSpecialTemplate(
  cardOrRef: Pick<HumanCard | StoredSpecialCardRef, 'templateId' | 'rarity'> & {
    name?: string;
    fallbackName?: string;
    legacyFallback?: HumanCard;
  },
  index: SpecialLibraryIndex,
): SpecialCardRuntime | undefined {
  const rawId = cardOrRef.templateId?.trim();
  if (rawId) {
    const direct = index.cardById.get(rawId) ?? index.legacyIdMap.get(rawId);
    if (direct) return direct;
    const mappedId = LEGACY_CELEBRITY_ID_MAP[rawId];
    if (mappedId) {
      const byMapped = index.cardById.get(mappedId);
      if (byMapped) return byMapped;
    }
  }
  const fallbackName =
    cardOrRef.name ?? cardOrRef.fallbackName ?? cardOrRef.legacyFallback?.name;
  if (fallbackName) {
    return index.uniqueNameRarityMap.get(`${cardOrRef.rarity}|${fallbackName}`) ?? undefined;
  }
  return undefined;
}

export function resolveCanonicalSpecialId(
  rawId: string,
  index: SpecialLibraryIndex,
): string {
  const trimmed = rawId.trim();
  if (!trimmed) return trimmed;

  const direct = index.cardById.get(trimmed);
  if (direct) return direct.id;

  const legacy = index.legacyIdMap.get(trimmed);
  if (legacy) return legacy.id;

  const mappedId = LEGACY_CELEBRITY_ID_MAP[trimmed];
  if (mappedId) {
    const target = index.cardById.get(mappedId);
    return target ? target.id : mappedId;
  }
  return trimmed;
}

export function syncDiscoveredIdsWithSpecialLibrary(
  ids: readonly string[],
  index: SpecialLibraryIndex,
): { ids: string[]; changed: boolean } {
  if (ids.length === 0) {
    return { ids: ids as string[], changed: false };
  }
  const nextIds: string[] = [];
  const seen = new Set<string>();
  let changed = false;

  for (const rawId of ids) {
    const trimmed = typeof rawId === 'string' ? rawId.trim() : '';
    if (!trimmed) {
      changed = true;
      continue;
    }
    const resolved =
      index.cards.length > 0 ? resolveCanonicalSpecialId(trimmed, index) : trimmed;
    if (resolved !== rawId) {
      changed = true;
    }
    if (!seen.has(resolved)) {
      seen.add(resolved);
      nextIds.push(resolved);
    } else {
      changed = true;
    }
  }

  return {
    ids: changed ? nextIds : (ids as string[]),
    changed,
  };
}

function buildFallbackHumanCardFromRef(ref: StoredSpecialCardRef): HumanCard {
  if (ref.legacyFallback) {
    return {
      ...ref.legacyFallback,
      uid: ref.uid,
      serialNumber: ref.serialNumber,
      templateId: ref.templateId,
      obtainedAt: ref.obtainedAt,
      isLocked: ref.isLocked,
      goldValue:
        ref.legacyFallback.rarity === 'S'
          ? calculateCardGoldValue('S', ref.legacyFallback.totalScore)
          : ref.legacyFallback.goldValue,
      snapshotAge: ref.snapshotAge ?? ref.legacyFallback.snapshotAge,
      birthDate: ref.birthDate ?? ref.legacyFallback.birthDate,
      deathDate: ref.deathDate ?? ref.legacyFallback.deathDate,
      ageDisplay: ref.ageDisplay ?? ref.legacyFallback.ageDisplay,
      remainingLifespan: ref.remainingLifespan ?? ref.legacyFallback.remainingLifespan,
    };
  }
  const meta = RARITY_META[ref.rarity] ?? RARITY_META.F;
  return {
    uid: ref.uid,
    serialNumber: ref.serialNumber,
    templateId: ref.templateId,
    isCelebrity: true,
    rarity: ref.rarity,
    name: ref.fallbackName ?? ref.templateId,
    originalName: ref.templateId,
    gender: '未知',
    era: '未知',
    civilization: '未知',
    occupation: '历史人物',
    shortBio: '档案资料同步中',
    totalScore: 50,
    birthDate: ref.birthDate || '未知',
    deathDate: ref.deathDate ?? null,
    ageDisplay: ref.ageDisplay || '0岁',
    remainingLifespan: ref.remainingLifespan,
    snapshotAge: ref.snapshotAge,
    stats: { physique: 50, intellect: 50, appearance: 50, wealth: 50, fame: 50, luck: 50 },
    talents: [{ name: '历史留名', grade: ref.rarity }],
    xpValue: meta.defaultXp,
    goldValue:
      ref.rarity === 'S' ? calculateCardGoldValue('S', 75) : meta.defaultGold,
    portraitPath: buildSpecialPortraitAssetPath(ref.rarity, ref.templateId, 'full'),
    obtainedAt: ref.obtainedAt,
    ...(ref.isLocked ? { isLocked: true } : {}),
  };
}

export function hydrateStoredItemWithSpecialIndex(
  item: StoredCollectionItem,
  index: SpecialLibraryIndex,
): { card: HumanCard; migratedId: boolean } {
  if (!item.isCelebrity) {
    return { card: item, migratedId: false };
  }

  const matched =
    index.cards.length > 0 ? resolveMatchedSpecialTemplate(item, index) : undefined;

  if (!matched) {
    if (isStoredSpecialCardRef(item)) {
      return { card: buildFallbackHumanCardFromRef(item), migratedId: false };
    }
    return { card: item, migratedId: false };
  }

  const baseFallback = isStoredSpecialCardRef(item) ? item.legacyFallback : item;
  const birthDate = item.birthDate || baseFallback?.birthDate || '未知';
  const deathDate = item.deathDate !== undefined ? item.deathDate : (baseFallback?.deathDate ?? null);
  const ageDisplay = item.ageDisplay || baseFallback?.ageDisplay || '0岁';
  const remainingLifespan =
    deathDate !== null ? (item.remainingLifespan ?? baseFallback?.remainingLifespan) : undefined;
  const snapshotAge = item.snapshotAge ?? baseFallback?.snapshotAge;

  const hydrated: HumanCard = {
    uid: item.uid,
    serialNumber: item.serialNumber,
    templateId: matched.id,
    isCelebrity: true,
    rarity: matched.rarity,
    name: matched.name,
    originalName: matched.originalName,
    gender: matched.gender,
    era: matched.era,
    civilization: matched.civilization,
    occupation: matched.occupation,
    shortBio: matched.shortBio,
    domainName: matched.rarity === 'S' ? matched.domainName : undefined,
    domainRank: matched.rarity === 'S' ? matched.domainRank : undefined,
    totalScore: matched.totalScore,
    birthDate,
    deathDate,
    ageDisplay,
    ...(remainingLifespan ? { remainingLifespan } : {}),
    ...(typeof snapshotAge === 'number' ? { snapshotAge } : {}),
    stats: { ...matched.stats },
    talents: matched.talents.map((t) => ({ ...t })),
    xpValue: computeSpecialCardXpValue(matched),
    goldValue: computeSpecialCardGoldValue(matched),
    portraitPath: buildSpecialPortraitAssetPath(
      matched.rarity,
      matched.assetKey ?? matched.id,
      'full',
    ),
    portraitVersion: matched.portraitVersion,
    ...(matched.fxPreset ? { fxPreset: matched.fxPreset } : {}),
    ...(matched.series ? { series: matched.series } : {}),
    ...(matched.themeVariant ? { themeVariant: matched.themeVariant } : {}),
    ...(matched.portraitMode ? { portraitMode: matched.portraitMode } : {}),
    ...(matched.assetKey ? { assetKey: matched.assetKey } : {}),
    obtainedAt: item.obtainedAt,
    ...(item.isLocked ? { isLocked: true } : {}),
    ...(!isStoredSpecialCardRef(item) && item.isNew ? { isNew: true } : {}),
  };

  return {
    card: hydrated,
    migratedId: item.templateId !== matched.id,
  };
}

export function hydrateCollectionWithSpecialIndex(
  items: readonly StoredCollectionItem[],
  index: SpecialLibraryIndex,
): { cards: HumanCard[]; changed: boolean } {
  if (items.length === 0) {
    return { cards: [], changed: false };
  }
  let changed = false;
  const cards = items.map((item) => {
    const res = hydrateStoredItemWithSpecialIndex(item, index);
    if (res.migratedId) {
      changed = true;
    }
    return res.card;
  });
  return { cards, changed };
}

export function toStoredSpecialCardRef(
  card: HumanCard,
  index?: SpecialLibraryIndex,
): StoredSpecialCardRef {
  const templateId = card.templateId?.trim() || card.uid;
  const hasTemplateInPool = Boolean(index && index.cardById.has(templateId));

  const ref: StoredSpecialCardRef = {
    uid: card.uid,
    serialNumber: card.serialNumber,
    isCelebrity: true,
    templateId,
    rarity: card.rarity,
    obtainedAt: card.obtainedAt,
    ...(card.isLocked ? { isLocked: true } : {}),
    ...(typeof card.snapshotAge === 'number' ? { snapshotAge: card.snapshotAge } : {}),
    birthDate: card.birthDate,
    deathDate: card.deathDate,
    ageDisplay: card.ageDisplay,
    ...(card.deathDate !== null && card.remainingLifespan
      ? { remainingLifespan: card.remainingLifespan }
      : {}),
    fallbackName: card.name,
  };

  if (!hasTemplateInPool) {
    const { isNew: _strippedNew, ...snapshot } = card;
    ref.legacyFallback = snapshot;
  }

  return ref;
}

export function toStoredCollectionItems(
  cards: readonly HumanCard[],
  index?: SpecialLibraryIndex,
): StoredCollectionItem[] {
  return cards.map((card) => {
    if (card.isCelebrity && card.templateId) {
      return toStoredSpecialCardRef(card, index);
    }
    const { isNew: _strippedNew, ...clean } = card;
    return clean;
  });
}

function isValidChunkEntry(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const obj = entry as Record<string, unknown>;
  return (
    typeof obj.path === 'string' &&
    typeof obj.hash === 'string' &&
    typeof obj.total === 'number'
  );
}

function isValidManifest(raw: unknown): raw is SpecialCardsManifest {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.version !== 'string' || !obj.version) return false;
  if (!obj.shards || typeof obj.shards !== 'object') return false;
  if (!obj.drawableCounts || typeof obj.drawableCounts !== 'object') return false;
  const shards = obj.shards as Record<string, unknown>;
  for (const r of SPECIAL_RARITIES) {
    if (!isValidChunkEntry(shards[r])) {
      return false;
    }
  }
  if (obj.chunks !== undefined) {
    if (!obj.chunks || typeof obj.chunks !== 'object') return false;
    const chunks = obj.chunks as Record<string, unknown>;
    for (const r of SPECIAL_RARITIES) {
      const list = chunks[r];
      if (!Array.isArray(list) || !list.every(isValidChunkEntry)) {
        return false;
      }
    }
  }
  return true;
}

async function readIdbSpecialCache(): Promise<PersistedSpecialLibrarySnapshot | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const cached = await idbGet<PersistedSpecialLibrarySnapshot>(SPECIAL_IDB_CACHE_KEY);
    if (cached && isValidManifest(cached.manifest) && cached.shards) {
      return cached;
    }
  } catch {
    // 忽略本地缓存异常
  }
  return null;
}

async function writeIdbSpecialCache(snapshot: PersistedSpecialLibrarySnapshot): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await idbSet(SPECIAL_IDB_CACHE_KEY, snapshot);
  } catch {
    // 忽略本地缓存异常
  }
}

export interface LoadSpecialLibraryResult {
  changed: boolean;
  index: SpecialLibraryIndex;
}

export async function loadSpecialLibraryIfChanged(
  currentIndex?: SpecialLibraryIndex | null,
  options: { useIdbCache?: boolean } = {},
): Promise<LoadSpecialLibraryResult> {
  const manifestUrl = resolvePublicUrl(SPECIAL_MANIFEST_PATH);
  const sep = manifestUrl.includes('?') ? '&' : '?';
  const manifestRes = await fetch(`${manifestUrl}${sep}_t=${Date.now()}`, {
    cache: 'no-store',
  });
  if (!manifestRes.ok) {
    throw new Error(`Failed to load special manifest.json: ${manifestRes.status}`);
  }
  const manifestRaw: unknown = await manifestRes.json();
  if (!isValidManifest(manifestRaw)) {
    throw new Error('special/manifest.json format is invalid');
  }

  if (currentIndex?.manifest && currentIndex.manifest.version === manifestRaw.version) {
    return {
      changed: false,
      index: currentIndex,
    };
  }

  let baselineIndex = currentIndex ?? null;
  let baselineChunksByPath: Record<string, { hash: string; cards: SpecialCardRuntime[] }> =
    baselineIndex?.chunksByPath ? { ...baselineIndex.chunksByPath } : {};

  if (!baselineIndex?.manifest && options.useIdbCache !== false) {
    const idbSnap = await readIdbSpecialCache();
    if (idbSnap) {
      const mergedFromIdb: SpecialCardRuntime[] = [];
      for (const r of SPECIAL_RARITIES) {
        const list = idbSnap.shards[r];
        if (Array.isArray(list)) {
          mergedFromIdb.push(...list);
        }
      }
      if (idbSnap.chunksByPath) {
        baselineChunksByPath = { ...idbSnap.chunksByPath };
      }
      if (idbSnap.manifest.version === manifestRaw.version) {
        return {
          changed: true,
          index: buildSpecialLibraryIndex(mergedFromIdb, manifestRaw, baselineChunksByPath),
        };
      }
      baselineIndex = buildSpecialLibraryIndex(
        mergedFromIdb,
        idbSnap.manifest,
        baselineChunksByPath,
      );
    }
  }

  const nextShards = createEmptyRarityBuckets();
  const nextChunksByPath: Record<string, { hash: string; cards: SpecialCardRuntime[] }> = {};
  const prevShards = baselineIndex?.cardsByRarity;
  const prevManifestShards = baselineIndex?.manifest?.shards;

  await Promise.all(
    SPECIAL_RARITIES.map(async (rarity) => {
      const chunkEntries = manifestRaw.chunks?.[rarity];
      if (chunkEntries) {
        if (chunkEntries.length === 0) {
          nextShards[rarity] = [];
          return;
        }
        const chunkResults = await Promise.all(
          chunkEntries.map(async (entry) => {
            if (entry.total === 0) {
              return [] as SpecialCardRuntime[];
            }
            const cachedChunk = baselineChunksByPath[entry.path];
            if (
              cachedChunk &&
              cachedChunk.hash === entry.hash &&
              cachedChunk.cards.length === entry.total
            ) {
              nextChunksByPath[entry.path] = cachedChunk;
              return cachedChunk.cards;
            }
            const shardUrl = resolvePublicUrl(entry.path);
            const shardSep = shardUrl.includes('?') ? '&' : '?';
            const shardRes = await fetch(
              `${shardUrl}${shardSep}v=${encodeURIComponent(entry.hash)}`,
              { cache: 'no-cache' },
            );
            if (!shardRes.ok) {
              throw new Error(`Failed to load special chunk ${entry.path}: ${shardRes.status}`);
            }
            const rawArr: unknown = await shardRes.json();
            if (!Array.isArray(rawArr)) {
              throw new Error(`Special chunk ${entry.path} must export an array`);
            }
            const validCards: SpecialCardRuntime[] = [];
            for (const item of rawArr) {
              if (isSpecialCardRuntime(item)) {
                validCards.push(item);
              }
            }
            nextChunksByPath[entry.path] = { hash: entry.hash, cards: validCards };
            return validCards;
          }),
        );
        const merged: SpecialCardRuntime[] = [];
        for (const list of chunkResults) {
          merged.push(...list);
        }
        nextShards[rarity] = merged;
        return;
      }

      const entry = manifestRaw.shards[rarity];
      const cachedLegacy = baselineChunksByPath[entry.path];
      if (
        cachedLegacy &&
        cachedLegacy.hash === entry.hash &&
        cachedLegacy.cards.length === entry.total
      ) {
        nextShards[rarity] = cachedLegacy.cards;
        nextChunksByPath[entry.path] = cachedLegacy;
        return;
      }
      if (
        prevShards &&
        prevManifestShards?.[rarity]?.hash === entry.hash &&
        prevShards[rarity].length === entry.total
      ) {
        nextShards[rarity] = prevShards[rarity];
        nextChunksByPath[entry.path] = { hash: entry.hash, cards: prevShards[rarity] };
        return;
      }
      if (entry.total === 0) {
        nextShards[rarity] = [];
        return;
      }
      const shardUrl = resolvePublicUrl(entry.path);
      const shardSep = shardUrl.includes('?') ? '&' : '?';
      const shardRes = await fetch(`${shardUrl}${shardSep}v=${encodeURIComponent(entry.hash)}`, {
        cache: 'no-cache',
      });
      if (!shardRes.ok) {
        throw new Error(`Failed to load special shard ${rarity}: ${shardRes.status}`);
      }
      const rawArr: unknown = await shardRes.json();
      if (!Array.isArray(rawArr)) {
        throw new Error(`Special shard ${rarity} must export an array`);
      }
      const validCards: SpecialCardRuntime[] = [];
      for (const item of rawArr) {
        if (isSpecialCardRuntime(item)) {
          validCards.push(item);
        }
      }
      nextShards[rarity] = validCards;
      nextChunksByPath[entry.path] = { hash: entry.hash, cards: validCards };
    }),
  );

  const allCards: SpecialCardRuntime[] = [];
  for (const r of SPECIAL_RARITIES) {
    allCards.push(...nextShards[r]);
  }

  if (options.useIdbCache !== false) {
    void writeIdbSpecialCache({
      manifest: manifestRaw,
      shards: nextShards,
      chunksByPath: nextChunksByPath,
    });
  }

  return {
    changed: true,
    index: buildSpecialLibraryIndex(allCards, manifestRaw, nextChunksByPath),
  };
}
