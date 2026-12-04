import { CelebrityTemplate, HumanCard, RARITY_META } from '../types/card';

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

export function resolvePublicUrl(assetPath: string): string {
  if (/^(https?:|data:|blob:)/i.test(assetPath)) {
    return assetPath;
  }
  const base = import.meta.env.BASE_URL || './';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = assetPath.replace(/^\.?\//, '');
  return `${cleanBase}${cleanPath}`;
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
    domainName: template.domainName,
    domainRank: template.domainRank,
    totalScore: template.totalScore,
    birthDate: template.birthDate,
    deathDate: template.deathDate,
    ageDisplay: template.ageDisplay,
    remainingLifespan: template.deathDate !== null ? template.remainingLifespan : undefined,
    stats: { ...template.stats },
    talents: template.talents.map((t) => ({ ...t })),
    xpValue: template.customXp ?? meta.defaultXp,
    goldValue: template.rarity === 'S' ? 0 : (template.customGold ?? meta.defaultGold),
    portraitPath: template.portraitPath ?? `assets/celebrities/${template.id}.webp`,
    obtainedAt: 1764790000000,
  };
}

export async function loadCelebrityTemplates(): Promise<CelebrityTemplate[]> {
  const response = await fetch(resolvePublicUrl('data/celebrities.json'), {
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Failed to load celebrities.json: ${response.status}`);
  }
  const raw: unknown = await response.json();
  if (!Array.isArray(raw)) {
    throw new Error('celebrities.json must export an array');
  }
  const validated: CelebrityTemplate[] = [];
  for (const item of raw) {
    if (isCelebrityTemplate(item)) {
      validated.push(item);
    }
  }
  return validated;
}
