import { calculateCardGoldValue } from '../engine/pricing';
import { CelebrityTemplate, HumanCard, RARITY_META } from '../types/card';
import { SpecialCardRuntime } from '../types/specialCard';
import {
  buildSpecialPortraitAssetPath,
  LEGACY_CELEBRITY_ID_MAP,
  loadSpecialLibraryIfChanged,
  PortraitQuality,
  resolveCardPortraitUrl as resolveSpecialPortraitUrl,
} from './specialLoader';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isCelebrityTemplate(item: unknown): item is CelebrityTemplate {
  if (!isRecord(item)) return false;
  if (!isString(item.id) || !isString(item.name) || !isString(item.originalName)) return false;
  if (item.rarity !== 'S' && item.rarity !== 'F') return false;
  if (
    !isString(item.gender) ||
    !isString(item.era) ||
    !isString(item.civilization) ||
    !isString(item.occupation) ||
    !isString(item.shortBio) ||
    !isString(item.birthDate) ||
    !isString(item.ageDisplay)
  ) {
    return false;
  }
  if (item.deathDate !== null && !isString(item.deathDate)) return false;
  if (!isNumber(item.totalScore)) return false;

  if (!isRecord(item.stats)) return false;
  const statKeys = ['physique', 'intellect', 'appearance', 'wealth', 'fame', 'luck'] as const;
  for (const key of statKeys) {
    if (!isNumber(item.stats[key])) return false;
  }

  if (!Array.isArray(item.talents) || item.talents.length < 1 || item.talents.length > 6) {
    return false;
  }
  const validGrades = new Set(['F', 'D', 'C', 'B', 'A', 'S']);
  for (const talent of item.talents) {
    if (!isRecord(talent) || !isString(talent.name) || !isString(talent.grade)) return false;
    if (!validGrades.has(talent.grade)) return false;
  }

  return true;
}

export const LEGACY_ID_MAP = LEGACY_CELEBRITY_ID_MAP;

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

export function resolveCardPortraitUrl(
  card: Pick<HumanCard, 'portraitPath' | 'templateId' | 'portraitVersion' | 'rarity'>,
  quality: PortraitQuality = 'full',
): string | undefined {
  return resolveSpecialPortraitUrl(card, quality);
}

export function templateToHumanCard(
  template: CelebrityTemplate,
  serialNumber: string,
  uid = `celeb-${template.id}`,
): HumanCard {
  const meta = RARITY_META[template.rarity];
  return {
    uid,
    serialNumber,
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
    birthDate: template.birthDate,
    deathDate: template.deathDate,
    ageDisplay: template.ageDisplay,
    remainingLifespan: template.deathDate !== null ? template.remainingLifespan : undefined,
    stats: { ...template.stats },
    talents: template.talents.map((t) => ({ ...t })),
    xpValue: template.customXp ?? meta.defaultXp,
    goldValue:
      template.rarity === 'S'
        ? calculateCardGoldValue('S', template.totalScore)
        : (template.customGold ?? meta.defaultGold),
    portraitPath: template.portraitPath ?? buildSpecialPortraitAssetPath(template.rarity, template.id, 'full'),
    portraitVersion: template.portraitVersion,
    obtainedAt: 1764790000000,
  };
}

function areTemplateSyncedFieldsEqual(a: HumanCard, b: HumanCard): boolean {
  if (
    a.templateId !== b.templateId ||
    a.rarity !== b.rarity ||
    a.name !== b.name ||
    a.originalName !== b.originalName ||
    a.gender !== b.gender ||
    a.era !== b.era ||
    a.civilization !== b.civilization ||
    a.occupation !== b.occupation ||
    a.shortBio !== b.shortBio ||
    a.domainName !== b.domainName ||
    a.domainRank !== b.domainRank ||
    a.totalScore !== b.totalScore ||
    a.birthDate !== b.birthDate ||
    a.deathDate !== b.deathDate ||
    a.ageDisplay !== b.ageDisplay ||
    a.remainingLifespan !== b.remainingLifespan ||
    a.xpValue !== b.xpValue ||
    a.goldValue !== b.goldValue ||
    a.portraitPath !== b.portraitPath ||
    a.portraitVersion !== b.portraitVersion
  ) {
    return false;
  }

  if (
    a.stats.physique !== b.stats.physique ||
    a.stats.intellect !== b.stats.intellect ||
    a.stats.appearance !== b.stats.appearance ||
    a.stats.wealth !== b.stats.wealth ||
    a.stats.fame !== b.stats.fame ||
    a.stats.luck !== b.stats.luck
  ) {
    return false;
  }

  if (a.talents.length !== b.talents.length) {
    return false;
  }
  for (let i = 0; i < a.talents.length; i += 1) {
    const left = a.talents[i]!;
    const right = b.talents[i]!;
    if (left.name !== right.name || left.grade !== right.grade) {
      return false;
    }
  }
  return true;
}

export function resolveCanonicalCelebrityId(
  rawId: string,
  templates: readonly (CelebrityTemplate | SpecialCardRuntime)[],
): string {
  const trimmed = rawId.trim();
  if (!trimmed) return trimmed;

  for (const tpl of templates) {
    if (tpl.id === trimmed) {
      return tpl.id;
    }
  }
  for (const tpl of templates) {
    if (Array.isArray(tpl.legacyIds) && tpl.legacyIds.includes(trimmed)) {
      return tpl.id;
    }
  }
  const mappedId = LEGACY_CELEBRITY_ID_MAP[trimmed];
  if (mappedId) {
    for (const tpl of templates) {
      if (tpl.id === mappedId) {
        return tpl.id;
      }
    }
    return mappedId;
  }
  return trimmed;
}

export function syncDiscoveredSpecialIds(
  ids: readonly string[],
  templates: readonly (CelebrityTemplate | SpecialCardRuntime)[],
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
    const resolved = templates.length > 0 ? resolveCanonicalCelebrityId(trimmed, templates) : trimmed;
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

export function syncCardWithCelebrityTemplate(
  card: HumanCard,
  template: CelebrityTemplate,
): HumanCard {
  if (!card.isCelebrity || !card.templateId) {
    return card;
  }
  const updated = templateToHumanCard(template, card.serialNumber, card.uid);
  updated.obtainedAt = card.obtainedAt;
  if (card.isLocked) {
    updated.isLocked = true;
  }
  if (card.isNew) {
    updated.isNew = true;
  }
  return areTemplateSyncedFieldsEqual(card, updated) ? card : updated;
}

export function syncCardsWithCelebrityLibrary(
  cards: readonly HumanCard[],
  templates: readonly CelebrityTemplate[],
): { cards: HumanCard[]; changed: boolean } {
  if (cards.length === 0 || templates.length === 0) {
    return { cards: cards as HumanCard[], changed: false };
  }

  const templateById = new Map<string, CelebrityTemplate>();
  const legacyIdToTemplate = new Map<string, CelebrityTemplate>();
  const uniqueNameRarityMap = new Map<string, CelebrityTemplate | null>();

  for (const tpl of templates) {
    templateById.set(tpl.id, tpl);
    if (Array.isArray(tpl.legacyIds)) {
      for (const oldId of tpl.legacyIds) {
        if (!legacyIdToTemplate.has(oldId)) {
          legacyIdToTemplate.set(oldId, tpl);
        }
      }
    }
    const nameKey = `${tpl.rarity}|${tpl.name}`;
    uniqueNameRarityMap.set(nameKey, uniqueNameRarityMap.has(nameKey) ? null : tpl);
  }

  let changed = false;
  const nextCards = cards.map((card) => {
    if (!card.isCelebrity || !card.templateId) {
      return card;
    }
    let matched = templateById.get(card.templateId) ?? legacyIdToTemplate.get(card.templateId);
    if (!matched) {
      const mappedId = LEGACY_CELEBRITY_ID_MAP[card.templateId];
      if (mappedId) {
        matched = templateById.get(mappedId);
      }
    }
    if (!matched) {
      matched = uniqueNameRarityMap.get(`${card.rarity}|${card.name}`) ?? undefined;
    }
    if (!matched) {
      return card;
    }
    const synced = syncCardWithCelebrityTemplate(card, matched);
    if (synced !== card) {
      changed = true;
    }
    return synced;
  });

  return {
    cards: changed ? nextCards : (cards as HumanCard[]),
    changed,
  };
}

export async function loadCelebrityTemplates(): Promise<CelebrityTemplate[]> {
  const { index } = await loadSpecialLibraryIfChanged(null, { useIdbCache: false });
  return index.cards
    .filter((c): c is SpecialCardRuntime & { rarity: 'S' | 'F' } => c.rarity === 'S' || c.rarity === 'F')
    .map((c) => ({
      id: c.id,
      rarity: c.rarity,
      name: c.name,
      originalName: c.originalName,
      gender: c.gender,
      era: c.era,
      civilization: c.civilization,
      occupation: c.occupation,
      shortBio: c.shortBio,
      domainName: c.domainName,
      domainRank: c.domainRank,
      birthDate: c.birthYear < 0 ? `公元前${Math.abs(c.birthYear)}年` : `${c.birthYear}年`,
      deathDate:
        c.deathYear === null
          ? null
          : c.deathYear < 0
            ? `公元前${Math.abs(c.deathYear)}年`
            : `${c.deathYear}年`,
      ageDisplay: '30岁',
      stats: { ...c.stats },
      talents: c.talents.map((t) => ({ ...t })),
      totalScore: c.totalScore,
      customXp: c.customXp,
      customGold: c.customGold,
      portraitPath: buildSpecialPortraitAssetPath(c.rarity, c.id, 'full'),
      portraitVersion: c.portraitVersion,
      legacyIds: c.legacyIds,
    }));
}
