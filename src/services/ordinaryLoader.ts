import { get as idbGet, set as idbSet } from 'idb-keyval';
import { warmOrdinaryPoolIndex } from '../engine/ordinaryGenerator';
import {
  OrdinaryCivilizationConfig,
  OrdinaryEraConfig,
  OrdinaryOccupationConfig,
  OrdinaryPoolBundle,
  OrdinaryPoolManifest,
  OrdinaryTalentEntry,
  StoryBlocksPool,
} from '../types/ordinaryPool';
import { resolvePublicUrl } from './specialLoader';

export const ORDINARY_MANIFEST_PATH = 'data/ordinary/manifest.json';
const ORDINARY_IDB_CACHE_KEY = 'hc:v2:cache:ordinary';

/**
 * 极简离线/初始兜底词库（仅当外部 JSON 尚未就绪且非测试环境未注入时兜底，确保永不崩溃）。
 */
export const FALLBACK_ORDINARY_POOL: OrdinaryPoolBundle = {
  eras: [
    {
      era: '当代',
      layer: 'modern',
      minBirthYear: 1970,
      maxBirthYear: 2006,
      minLifespan: 68,
      maxLifespan: 94,
      livingChance: 0.88,
    },
  ],
  civilizations: [
    {
      id: 'china',
      civilization: '中国',
      nameOrder: 'family-first',
      cultureGroup: 'east-asia',
      allowedEras: ['上古', '古典', '古代', '近代', '现代', '当代'],
      names: {
        surnames: [{ cn: '陈', orig: 'Chen' }],
        maleGiven: [
          { cn: '景行', orig: 'Jingxing' },
          { cn: '志明', orig: 'Zhiming' },
        ],
        femaleGiven: [
          { cn: '素清', orig: 'Suqing' },
          { cn: '知夏', orig: 'Zhixia' },
        ],
      },
    },
  ],
  occupations: [
    {
      id: 'fallback-common-1',
      name: '夜班便利店员',
      allowedEras: ['当代'],
      allowedCultures: 'all',
      tier: 'common',
    },
    {
      id: 'fallback-elite-1',
      name: '深海潜航员',
      allowedEras: ['当代'],
      allowedCultures: 'all',
      tier: 'elite',
    },
  ],
  storyBlocks: {
    openings: [
      {
        id: 'fallback-op-1',
        text: '身为{civilization}{era}{occupation}，',
        allowedEras: 'all',
        allowedCultures: 'all',
        allowedRarities: 'all',
        statMods: { intellect: 4 },
        talentTags: ['calm'],
      },
    ],
    events: [
      {
        id: 'fallback-ev-1',
        text: '在平凡日子里默默打磨手艺，',
        allowedEras: 'all',
        allowedCultures: 'all',
        allowedRarities: 'all',
        statMods: { physique: 4 },
        talentTags: ['craft'],
      },
    ],
    closings: [
      {
        id: 'fallback-cl-1',
        text: '终于在自己的一方天地里站稳了脚跟。',
        allowedEras: 'all',
        allowedCultures: 'all',
        allowedRarities: 'all',
        statMods: { luck: 4 },
        talentTags: ['steady'],
      },
    ],
  },
  talents: [
    { id: 'fb-f', name: '健忘漏项', grade: 'F', tags: ['calm'] },
    { id: 'fb-d', name: '守时守约', grade: 'D', tags: ['steady'] },
    { id: 'fb-c', name: '临事沉稳', grade: 'C', tags: ['calm'] },
    { id: 'fb-b', name: '巧手精修', grade: 'B', tags: ['craft'] },
    { id: 'fb-a', name: '洞察先机', grade: 'A', tags: ['calm'] },
    { id: 'fb-s', name: '时代之眼', grade: 'S', tags: ['steady'] },
  ],
};

let activeOrdinaryPool: OrdinaryPoolBundle = FALLBACK_ORDINARY_POOL;

export function getActiveOrdinaryPool(): OrdinaryPoolBundle {
  return activeOrdinaryPool;
}

export function setActiveOrdinaryPool(pool: OrdinaryPoolBundle): void {
  activeOrdinaryPool = pool;
  warmOrdinaryPoolIndex(pool);
}

function isValidOrdinaryManifest(raw: unknown): raw is OrdinaryPoolManifest {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.version !== 'string' || !obj.version) return false;
  if (!obj.files || typeof obj.files !== 'object') return false;
  const files = obj.files as Record<string, unknown>;
  for (const key of ['eras', 'civilizations', 'occupations', 'storyBlocks', 'talents']) {
    const entry = files[key] as Record<string, unknown> | undefined;
    if (!entry || typeof entry.path !== 'string' || typeof entry.hash !== 'string') {
      return false;
    }
  }
  return true;
}

async function readIdbOrdinaryCache(): Promise<OrdinaryPoolBundle | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const cached = await idbGet<OrdinaryPoolBundle>(ORDINARY_IDB_CACHE_KEY);
    if (
      cached &&
      cached.manifest &&
      Array.isArray(cached.eras) &&
      Array.isArray(cached.civilizations) &&
      cached.civilizations.every(
        (c) =>
          c &&
          typeof c === 'object' &&
          c.names &&
          Array.isArray((c.names as { surnames?: unknown }).surnames),
      ) &&
      Array.isArray(cached.occupations) &&
      cached.storyBlocks &&
      Array.isArray(cached.talents)
    ) {
      return cached;
    }
  } catch {
    // 忽略本地缓存读取异常
  }
  return null;
}

async function writeIdbOrdinaryCache(bundle: OrdinaryPoolBundle): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await idbSet(ORDINARY_IDB_CACHE_KEY, bundle);
  } catch {
    // 忽略本地缓存写入异常
  }
}

async function fetchOrdinaryPart<T>(relPath: string, hash: string): Promise<T> {
  const url = resolvePublicUrl(relPath);
  const sep = url.includes('?') ? '&' : '?';
  const res = await fetch(`${url}${sep}v=${encodeURIComponent(hash)}`, {
    cache: 'no-cache',
  });
  if (!res.ok) {
    throw new Error(`Failed to load ${relPath}: ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function loadOrdinaryPoolBundle(
  currentPool?: OrdinaryPoolBundle | null,
  options: { useIdbCache?: boolean } = {},
): Promise<{ changed: boolean; pool: OrdinaryPoolBundle }> {
  const manifestUrl = resolvePublicUrl(ORDINARY_MANIFEST_PATH);
  const sep = manifestUrl.includes('?') ? '&' : '?';
  const res = await fetch(`${manifestUrl}${sep}_t=${Date.now()}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Failed to load ordinary manifest.json: ${res.status}`);
  }
  const manifestRaw: unknown = await res.json();
  if (!isValidOrdinaryManifest(manifestRaw)) {
    throw new Error('ordinary/manifest.json format is invalid');
  }

  if (currentPool?.manifest?.version === manifestRaw.version) {
    setActiveOrdinaryPool(currentPool);
    return { changed: false, pool: currentPool };
  }

  if (!currentPool?.manifest && options.useIdbCache !== false) {
    const idbPool = await readIdbOrdinaryCache();
    if (idbPool?.manifest?.version === manifestRaw.version) {
      setActiveOrdinaryPool(idbPool);
      return { changed: true, pool: idbPool };
    }
  }

  const files = manifestRaw.files;
  const [eras, civilizations, occupations, storyBlocks, talents] = await Promise.all([
    fetchOrdinaryPart<OrdinaryEraConfig[]>(files.eras!.path, files.eras!.hash),
    fetchOrdinaryPart<OrdinaryCivilizationConfig[]>(
      files.civilizations!.path,
      files.civilizations!.hash,
    ),
    fetchOrdinaryPart<OrdinaryOccupationConfig[]>(
      files.occupations!.path,
      files.occupations!.hash,
    ),
    fetchOrdinaryPart<StoryBlocksPool>(files.storyBlocks!.path, files.storyBlocks!.hash),
    fetchOrdinaryPart<OrdinaryTalentEntry[]>(files.talents!.path, files.talents!.hash),
  ]);

  const bundle: OrdinaryPoolBundle = {
    eras,
    civilizations,
    occupations,
    storyBlocks,
    talents,
    manifest: manifestRaw,
  };

  setActiveOrdinaryPool(bundle);
  if (options.useIdbCache !== false) {
    void writeIdbOrdinaryCache(bundle);
  }

  return { changed: true, pool: bundle };
}
