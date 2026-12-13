import { getActiveOrdinaryPool } from '../services/ordinaryLoader';
import { CoreStats, HumanCard, RARITY_META, TalentGrade, TalentItem } from '../types/card';
import {
  CultureGroup,
  OrdinaryCivilizationConfig,
  OrdinaryEra,
  OrdinaryEraConfig,
  OrdinaryOccupationConfig,
  OrdinaryPoolBundle,
  OrdinaryRarity,
  OrdinaryTalentEntry,
  StoryBlockItem,
} from '../types/ordinaryPool';
import { calculateCardGoldValue } from './pricing';
import { createCardUid, generateUniqueSerialNumber, pickRandom, randomInt } from './randomUtils';

export const CURRENT_SIMULATION_YEAR = 2026;

export interface GenerateOrdinaryOptions {
  rng?: () => number;
  now?: number;
  uid?: string;
  usedSerials?: Set<string>;
  pool?: OrdinaryPoolBundle;
  era?: OrdinaryEra;
  civilization?: string;
}

interface StatBandConfig {
  mean: number;
  spread: number;
  minStat: number;
  maxStat: number;
  peakRange: readonly [number, number];
  minScore: number;
  maxScore: number;
  minTalents: number;
  maxTalents: number;
  gradeWeights: readonly { grade: TalentGrade; weight: number }[];
  gradeLookup: readonly TalentGrade[];
}

function buildGradeLookup(weights: readonly { grade: TalentGrade; weight: number }[]): TalentGrade[] {
  const out: TalentGrade[] = [];
  for (const entry of weights) {
    for (let i = 0; i < entry.weight; i += 1) {
      out.push(entry.grade);
    }
  }
  return out;
}

const D_GRADE_WEIGHTS = [
  { grade: 'F' as const, weight: 18 },
  { grade: 'D' as const, weight: 54 },
  { grade: 'C' as const, weight: 25 },
  { grade: 'B' as const, weight: 3 },
];
const C_GRADE_WEIGHTS = [
  { grade: 'D' as const, weight: 15 },
  { grade: 'C' as const, weight: 52 },
  { grade: 'B' as const, weight: 28 },
  { grade: 'A' as const, weight: 5 },
];
const B_GRADE_WEIGHTS = [
  { grade: 'C' as const, weight: 18 },
  { grade: 'B' as const, weight: 50 },
  { grade: 'A' as const, weight: 28 },
  { grade: 'S' as const, weight: 4 },
];
const A_GRADE_WEIGHTS = [
  { grade: 'B' as const, weight: 20 },
  { grade: 'A' as const, weight: 56 },
  { grade: 'S' as const, weight: 24 },
];

const RARITY_STAT_BANDS: Readonly<Record<OrdinaryRarity, StatBandConfig>> = {
  D: {
    mean: 38,
    spread: 14,
    minStat: 10,
    maxStat: 74,
    peakRange: [74, 86],
    minScore: 25,
    maxScore: 54,
    minTalents: 1,
    maxTalents: 2,
    gradeWeights: D_GRADE_WEIGHTS,
    gradeLookup: buildGradeLookup(D_GRADE_WEIGHTS),
  },
  C: {
    mean: 58,
    spread: 13,
    minStat: 22,
    maxStat: 82,
    peakRange: [82, 92],
    minScore: 55,
    maxScore: 69,
    minTalents: 2,
    maxTalents: 3,
    gradeWeights: C_GRADE_WEIGHTS,
    gradeLookup: buildGradeLookup(C_GRADE_WEIGHTS),
  },
  B: {
    mean: 74,
    spread: 11,
    minStat: 38,
    maxStat: 90,
    peakRange: [90, 96],
    minScore: 70,
    maxScore: 84,
    minTalents: 3,
    maxTalents: 4,
    gradeWeights: B_GRADE_WEIGHTS,
    gradeLookup: buildGradeLookup(B_GRADE_WEIGHTS),
  },
  A: {
    mean: 87,
    spread: 9,
    minStat: 56,
    maxStat: 96,
    peakRange: [96, 100],
    minScore: 85,
    maxScore: 95,
    minTalents: 4,
    maxTalents: 6,
    gradeWeights: A_GRADE_WEIGHTS,
    gradeLookup: buildGradeLookup(A_GRADE_WEIGHTS),
  },
};

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function formatYearDate(year: number, month: number): string {
  if (year < 0) {
    return `公元前${Math.abs(year)}年`;
  }
  return `${year}年${month}月`;
}

function generateLifespanFields(
  eraConfig: OrdinaryEraConfig,
  rng: () => number,
): {
  birthDate: string;
  deathDate: string | null;
  ageDisplay: string;
  remainingLifespan?: string;
} {
  let birthYear = randomInt(eraConfig.minBirthYear, eraConfig.maxBirthYear, rng);
  if (birthYear === 0) birthYear = 1;
  const birthMonth = randomInt(1, 12, rng);

  const naturalAge = CURRENT_SIMULATION_YEAR - birthYear;
  const canBeAlive = eraConfig.livingChance > 0 && naturalAge >= 18 && naturalAge <= 92;

  if (canBeAlive && (rng() < eraConfig.livingChance || naturalAge < 22)) {
    return {
      birthDate: formatYearDate(birthYear, birthMonth),
      deathDate: null,
      ageDisplay: `${naturalAge}岁`,
    };
  }

  let totalLifespan = randomInt(eraConfig.minLifespan, eraConfig.maxLifespan, rng);
  let deathYear = birthYear + totalLifespan;
  if (birthYear < 0 && deathYear >= 0) {
    deathYear += 1;
  }

  if (deathYear > CURRENT_SIMULATION_YEAR) {
    deathYear = CURRENT_SIMULATION_YEAR - randomInt(1, 4, rng);
    totalLifespan = Math.max(18, deathYear - birthYear);
  }

  const deathMonth = randomInt(1, 12, rng);
  const minSnapshotAge = Math.min(totalLifespan, Math.max(18, Math.floor(totalLifespan * 0.35)));
  const maxSnapshotAge = Math.max(minSnapshotAge, totalLifespan - 1);
  const snapshotAge = randomInt(minSnapshotAge, maxSnapshotAge, rng);
  const remainingYears = Math.max(0, totalLifespan - snapshotAge);

  return {
    birthDate: formatYearDate(birthYear, birthMonth),
    deathDate: formatYearDate(deathYear, deathMonth),
    ageDisplay: `${snapshotAge}岁`,
    remainingLifespan: `剩余${remainingYears}年`,
  };
}

type StorySlot = 'openings' | 'events' | 'closings';
type StatTuple = readonly [number, number, number, number, number, number];
type StoryPart = string | 0 | 1 | 2; // 0=era, 1=civilization, 2=occupation

interface CompiledStoryBlock {
  block: StoryBlockItem;
  parts: readonly StoryPart[];
  mods: StatTuple;
}

interface IndexedOrdinaryPool {
  eraByName: Map<OrdinaryEra, OrdinaryEraConfig>;
  civByName: Map<string, OrdinaryCivilizationConfig>;
  civsByEra: Map<OrdinaryEra, OrdinaryCivilizationConfig[]>;
  erasByCivName: Map<string, OrdinaryEraConfig[]>;
  occCache: Map<OrdinaryEra, Map<CultureGroup, { common: readonly OrdinaryOccupationConfig[]; elite: readonly OrdinaryOccupationConfig[] }>>;
  storyCache: Map<StorySlot, Map<OrdinaryEra, Map<CultureGroup, Map<OrdinaryRarity, readonly CompiledStoryBlock[]>>>>;
  compiledStoriesBySlot: Record<StorySlot, CompiledStoryBlock[]>;
  compiledStoriesBySlotRarity: Record<StorySlot, Record<OrdinaryRarity, CompiledStoryBlock[]>>;
  talentsByGrade: Map<TalentGrade, OrdinaryTalentEntry[]>;
  talentsByTag: Map<string, OrdinaryTalentEntry[]>;
  talentsByGradeTag: Map<TalentGrade, Map<string, OrdinaryTalentEntry[]>>;
}

const indexedPoolCache = new WeakMap<OrdinaryPoolBundle, IndexedOrdinaryPool>();

function compileStoryTemplate(text: string): readonly StoryPart[] {
  const parts: StoryPart[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const idxEra = text.indexOf('{era}', cursor);
    const idxCiv = text.indexOf('{civilization}', cursor);
    const idxOcc = text.indexOf('{occupation}', cursor);
    let nextIdx = -1;
    let token: StoryPart = 0;
    let tokenLen = 0;

    if (idxEra !== -1) {
      nextIdx = idxEra;
      token = 0;
      tokenLen = 5;
    }
    if (idxCiv !== -1 && (nextIdx === -1 || idxCiv < nextIdx)) {
      nextIdx = idxCiv;
      token = 1;
      tokenLen = 14;
    }
    if (idxOcc !== -1 && (nextIdx === -1 || idxOcc < nextIdx)) {
      nextIdx = idxOcc;
      token = 2;
      tokenLen = 12;
    }

    if (nextIdx === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (nextIdx > cursor) {
      parts.push(text.slice(cursor, nextIdx));
    }
    parts.push(token);
    cursor = nextIdx + tokenLen;
  }
  return parts;
}

function renderCompiledStory(
  compiled: CompiledStoryBlock,
  era: OrdinaryEra,
  civilization: string,
  occupation: string,
): string {
  const parts = compiled.parts;
  if (parts.length === 1 && typeof parts[0] === 'string') {
    return parts[0];
  }
  let out = '';
  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i]!;
    if (typeof p === 'string') {
      out += p;
    } else if (p === 0) {
      out += era;
    } else if (p === 1) {
      out += civilization;
    } else {
      out += occupation;
    }
  }
  return out;
}

export function warmOrdinaryPoolIndex(pool: OrdinaryPoolBundle): void {
  getIndexedPool(pool);
}

function getIndexedPool(pool: OrdinaryPoolBundle): IndexedOrdinaryPool {
  const cached = indexedPoolCache.get(pool);
  if (cached) {
    return cached;
  }

  const eraByName = new Map<OrdinaryEra, OrdinaryEraConfig>();
  for (const era of pool.eras) {
    eraByName.set(era.era, era);
  }

  const civByName = new Map<string, OrdinaryCivilizationConfig>();
  const civsByEra = new Map<OrdinaryEra, OrdinaryCivilizationConfig[]>();
  const erasByCivName = new Map<string, OrdinaryEraConfig[]>();

  for (const civ of pool.civilizations) {
    civByName.set(civ.civilization, civ);
    const allowedSet = new Set(civ.allowedEras);
    erasByCivName.set(
      civ.civilization,
      pool.eras.filter((e) => allowedSet.has(e.era)),
    );
    for (const era of civ.allowedEras) {
      let arr = civsByEra.get(era);
      if (!arr) {
        arr = [];
        civsByEra.set(era, arr);
      }
      arr.push(civ);
    }
  }

  const talentsByGrade = new Map<TalentGrade, OrdinaryTalentEntry[]>();
  const talentsByTag = new Map<string, OrdinaryTalentEntry[]>();
  const talentsByGradeTag = new Map<TalentGrade, Map<string, OrdinaryTalentEntry[]>>();

  for (const talent of pool.talents) {
    let gradeArr = talentsByGrade.get(talent.grade);
    if (!gradeArr) {
      gradeArr = [];
      talentsByGrade.set(talent.grade, gradeArr);
    }
    gradeArr.push(talent);

    let gradeTagMap = talentsByGradeTag.get(talent.grade);
    if (!gradeTagMap) {
      gradeTagMap = new Map();
      talentsByGradeTag.set(talent.grade, gradeTagMap);
    }

    for (const tag of talent.tags) {
      let tagArr = talentsByTag.get(tag);
      if (!tagArr) {
        tagArr = [];
        talentsByTag.set(tag, tagArr);
      }
      tagArr.push(talent);

      let gkArr = gradeTagMap.get(tag);
      if (!gkArr) {
        gkArr = [];
        gradeTagMap.set(tag, gkArr);
      }
      gkArr.push(talent);
    }
  }

  const compiledStoriesBySlot: Record<StorySlot, CompiledStoryBlock[]> = {
    openings: [],
    events: [],
    closings: [],
  };
  const compiledStoriesBySlotRarity: Record<StorySlot, Record<OrdinaryRarity, CompiledStoryBlock[]>> = {
    openings: { D: [], C: [], B: [], A: [] },
    events: { D: [], C: [], B: [], A: [] },
    closings: { D: [], C: [], B: [], A: [] },
  };
  const rarities: readonly OrdinaryRarity[] = ['D', 'C', 'B', 'A'];
  for (const slot of ['openings', 'events', 'closings'] as const) {
    for (const b of pool.storyBlocks[slot]) {
      const m = b.statMods;
      const compiled: CompiledStoryBlock = {
        block: b,
        parts: compileStoryTemplate(b.text),
        mods: [
          Number(m?.physique ?? 0),
          Number(m?.intellect ?? 0),
          Number(m?.appearance ?? 0),
          Number(m?.wealth ?? 0),
          Number(m?.fame ?? 0),
          Number(m?.luck ?? 0),
        ],
      };
      compiledStoriesBySlot[slot].push(compiled);
      for (const r of rarities) {
        if (b.allowedRarities === 'all' || b.allowedRarities.includes(r)) {
          compiledStoriesBySlotRarity[slot][r].push(compiled);
        }
      }
    }
  }

  const indexed: IndexedOrdinaryPool = {
    eraByName,
    civByName,
    civsByEra,
    erasByCivName,
    occCache: new Map(),
    storyCache: new Map(),
    compiledStoriesBySlot,
    compiledStoriesBySlotRarity,
    talentsByGrade,
    talentsByTag,
    talentsByGradeTag,
  };
  indexedPoolCache.set(pool, indexed);
  return indexed;
}

function getOccupationCandidates(
  pool: OrdinaryPoolBundle,
  indexed: IndexedOrdinaryPool,
  era: OrdinaryEra,
  culture: CultureGroup,
  preferredTier: 'common' | 'elite',
): readonly OrdinaryOccupationConfig[] {
  let byCulture = indexed.occCache.get(era);
  if (!byCulture) {
    byCulture = new Map();
    indexed.occCache.set(era, byCulture);
  }
  let entry = byCulture.get(culture);
  if (!entry) {
    const exactCommon: OrdinaryOccupationConfig[] = [];
    const exactElite: OrdinaryOccupationConfig[] = [];
    const eraCulture: OrdinaryOccupationConfig[] = [];
    for (const occ of pool.occupations) {
      if (
        occ.allowedEras.includes(era) &&
        (occ.allowedCultures === 'all' || occ.allowedCultures.includes(culture))
      ) {
        eraCulture.push(occ);
        if (occ.tier === 'elite') {
          exactElite.push(occ);
        } else {
          exactCommon.push(occ);
        }
      }
    }
    const fallback = eraCulture.length > 0 ? eraCulture : pool.occupations;
    entry = {
      common: exactCommon.length > 0 ? exactCommon : fallback,
      elite: exactElite.length > 0 ? exactElite : fallback,
    };
    byCulture.set(culture, entry);
  }
  return preferredTier === 'elite' ? entry.elite : entry.common;
}

function pickStoryBlock(
  _pool: OrdinaryPoolBundle,
  indexed: IndexedOrdinaryPool,
  slot: StorySlot,
  era: OrdinaryEra,
  culture: CultureGroup,
  rarity: OrdinaryRarity,
  rng: () => number,
): CompiledStoryBlock {
  let byEra = indexed.storyCache.get(slot);
  if (!byEra) {
    byEra = new Map();
    indexed.storyCache.set(slot, byEra);
  }
  let byCulture = byEra.get(era);
  if (!byCulture) {
    byCulture = new Map();
    byEra.set(era, byCulture);
  }
  let byRarity = byCulture.get(culture);
  if (!byRarity) {
    byRarity = new Map();
    byCulture.set(culture, byRarity);
  }
  let candidates = byRarity.get(rarity);
  if (!candidates) {
    const rarityOnly = indexed.compiledStoriesBySlotRarity[slot][rarity];
    const exact: CompiledStoryBlock[] = [];
    for (let i = 0; i < rarityOnly.length; i += 1) {
      const compiled = rarityOnly[i]!;
      const b = compiled.block;
      if (
        (b.allowedEras === 'all' || b.allowedEras.includes(era)) &&
        (b.allowedCultures === 'all' || b.allowedCultures.includes(culture))
      ) {
        exact.push(compiled);
      }
    }
    candidates =
      exact.length > 0
        ? exact
        : rarityOnly.length > 0
          ? rarityOnly
          : indexed.compiledStoriesBySlot[slot];
    byRarity.set(rarity, candidates);
  }
  return pickRandom(candidates, rng);
}

function pickWeightedGrade(
  band: StatBandConfig,
  rng: () => number,
): TalentGrade {
  const lookup = band.gradeLookup;
  return lookup[Math.floor(rng() * lookup.length)]!;
}

function hasPickedName(picked: readonly TalentItem[], name: string): boolean {
  for (let i = 0; i < picked.length; i += 1) {
    if (picked[i]!.name === name) return true;
  }
  return false;
}

function pickRandomUnusedFromPool(
  list: readonly OrdinaryTalentEntry[] | undefined,
  picked: readonly TalentItem[],
  rng: () => number,
): OrdinaryTalentEntry | null {
  if (!list || list.length === 0) return null;
  const len = list.length;
  for (let i = 0; i < 4; i += 1) {
    const candidate = list[Math.floor(rng() * len)]!;
    if (!hasPickedName(picked, candidate.name)) {
      return candidate;
    }
  }
  const start = Math.floor(rng() * len);
  for (let offset = 0; offset < len; offset += 1) {
    const candidate = list[(start + offset) % len]!;
    if (!hasPickedName(picked, candidate.name)) {
      return candidate;
    }
  }
  return null;
}

function buildTalentsFromStory(
  rarity: OrdinaryRarity,
  band: StatBandConfig,
  allTalents: readonly OrdinaryTalentEntry[],
  indexed: IndexedOrdinaryPool,
  tags0: readonly string[],
  tags1: readonly string[],
  tags2: readonly string[],
  rng: () => number,
): TalentItem[] {
  const targetCount = clampInt(randomInt(band.minTalents, band.maxTalents, rng), 1, 6);
  const picked: TalentItem[] = [];

  const desiredLinked = Math.min(targetCount, rarity === 'D' ? 1 : 2);
  const preferredGrades = band.gradeWeights;
  const totalTags = tags0.length + tags1.length + tags2.length;

  for (let i = 0; i < desiredLinked && totalTags > 0; i += 1) {
    let tagIdx = Math.floor(rng() * totalTags);
    const tag =
      tagIdx < tags0.length
        ? tags0[tagIdx]!
        : (tagIdx -= tags0.length) < tags1.length
          ? tags1[tagIdx]!
          : tags2[tagIdx - tags1.length]!;
    const grade = preferredGrades[Math.floor(rng() * preferredGrades.length)]!.grade;
    let chosen = pickRandomUnusedFromPool(
      indexed.talentsByGradeTag.get(grade)?.get(tag),
      picked,
      rng,
    );
    if (!chosen) {
      chosen = pickRandomUnusedFromPool(indexed.talentsByTag.get(tag), picked, rng);
    }
    if (chosen) {
      picked.push({ name: chosen.name, grade: chosen.grade });
    }
  }

  let attempts = 0;
  while (picked.length < targetCount && attempts < targetCount * 3 + 4) {
    attempts += 1;
    const grade = pickWeightedGrade(band, rng);
    const chosen =
      pickRandomUnusedFromPool(indexed.talentsByGrade.get(grade), picked, rng) ??
      pickRandomUnusedFromPool(allTalents, picked, rng);
    if (!chosen) break;
    picked.push({ name: chosen.name, grade: chosen.grade });
  }

  if (picked.length === 0) {
    picked.push({ name: '随遇而安', grade: 'D' });
  }

  return picked;
}

function buildStoryDrivenStats(
  rarity: OrdinaryRarity,
  band: StatBandConfig,
  op: CompiledStoryBlock,
  ev: CompiledStoryBlock,
  cl: CompiledStoryBlock,
  rng: () => number,
): { stats: CoreStats; totalScore: number } {
  const m0 = op.mods[0] + ev.mods[0] + cl.mods[0];
  const m1 = op.mods[1] + ev.mods[1] + cl.mods[1];
  const m2 = op.mods[2] + ev.mods[2] + cl.mods[2];
  const m3 = op.mods[3] + ev.mods[3] + cl.mods[3];
  const m4 = op.mods[4] + ev.mods[4] + cl.mods[4];
  const m5 = op.mods[5] + ev.mods[5] + cl.mods[5];
  const mods = [m0, m1, m2, m3, m4, m5] as const;

  // 保持各稀有度均值曲线（D≈38 / C≈58 / B≈74 / A≈87），维持全档位 ~60% 回本率，
  // 同时让三段人生剧情微调和单维极端突出项决定雷达图形状与高光卖点。
  const targetAvg = clampInt(
    band.mean + (rng() + rng() - 1) * (band.spread * 0.45),
    band.minScore,
    band.maxScore,
  );
  const targetSum = targetAvg * 6;

  const vals = [
    clampInt(band.mean + (rng() + rng() - 1) * band.spread + m0 * 1.15, band.minStat, 100),
    clampInt(band.mean + (rng() + rng() - 1) * band.spread + m1 * 1.15, band.minStat, 100),
    clampInt(band.mean + (rng() + rng() - 1) * band.spread + m2 * 1.15, band.minStat, 100),
    clampInt(band.mean + (rng() + rng() - 1) * band.spread + m3 * 1.15, band.minStat, 100),
    clampInt(band.mean + (rng() + rng() - 1) * band.spread + m4 * 1.15, band.minStat, 100),
    clampInt(band.mean + (rng() + rng() - 1) * band.spread + m5 * 1.15, band.minStat, 100),
  ];

  let primaryIdx = 0;
  let secondaryIdx = 1;
  for (let i = 1; i < 6; i += 1) {
    if (
      mods[i]! > mods[primaryIdx]! ||
      (mods[i]! === mods[primaryIdx]! && vals[i]! > vals[primaryIdx]!)
    ) {
      secondaryIdx = primaryIdx;
      primaryIdx = i;
    } else if (
      i !== primaryIdx &&
      (mods[i]! > mods[secondaryIdx]! ||
        (mods[i]! === mods[secondaryIdx]! && vals[i]! > vals[secondaryIdx]!))
    ) {
      secondaryIdx = i;
    }
  }

  let useSecondaryPeak = false;
  let usePrimaryPeak = false;

  if (rarity === 'A') {
    const p = randomInt(96, 100, rng);
    if (p > vals[primaryIdx]!) vals[primaryIdx] = p;
    usePrimaryPeak = true;
    if (mods[secondaryIdx]! >= 14 && rng() < 0.65) {
      const s = randomInt(96, 99, rng);
      if (s > vals[secondaryIdx]!) vals[secondaryIdx] = s;
      useSecondaryPeak = true;
    }
  } else if (mods[primaryIdx]! >= 12 || rng() < 0.72) {
    const p = randomInt(band.peakRange[0], band.peakRange[1], rng);
    if (p > vals[primaryIdx]!) vals[primaryIdx] = p;
    usePrimaryPeak = true;
  }

  let currentSum = vals[0]! + vals[1]! + vals[2]! + vals[3]! + vals[4]! + vals[5]!;
  let diff = targetSum - currentSum;

  if (diff !== 0) {
    const nonPeakCount = 6 - (usePrimaryPeak ? 1 : 0) - (useSecondaryPeak ? 1 : 0);
    if (nonPeakCount > 0) {
      for (let pass = 0; pass < 3 && diff !== 0; pass += 1) {
        const perAxis = Math.trunc(diff / nonPeakCount);
        const step = diff > 0 ? 1 : -1;
        for (let i = 0; i < 6 && diff !== 0; i += 1) {
          if ((usePrimaryPeak && i === primaryIdx) || (useSecondaryPeak && i === secondaryIdx)) {
            continue;
          }
          const oldVal = vals[i]!;
          const delta = perAxis !== 0 ? perAxis : step;
          const nextVal = clampInt(oldVal + delta, band.minStat, band.maxStat);
          const applied = nextVal - oldVal;
          vals[i] = nextVal;
          diff -= applied;
          currentSum += applied;
        }
      }
    }
  }

  const totalScore = clampInt(Math.round(currentSum / 6), band.minScore, band.maxScore);
  return {
    stats: {
      physique: vals[0]!,
      intellect: vals[1]!,
      appearance: vals[2]!,
      wealth: vals[3]!,
      fame: vals[4]!,
      luck: vals[5]!,
    },
    totalScore,
  };
}

export function generateOrdinaryCard(
  rarity: OrdinaryRarity,
  options: GenerateOrdinaryOptions = {},
): HumanCard {
  const rng = options.rng ?? Math.random;
  const now = options.now ?? Date.now();
  const pool = options.pool ?? getActiveOrdinaryPool();
  const indexed = getIndexedPool(pool);
  const band = RARITY_STAT_BANDS[rarity];
  const meta = RARITY_META[rarity];

  let eraPool: readonly OrdinaryEraConfig[] = pool.eras;
  if (options.civilization) {
    const allowed = indexed.erasByCivName.get(options.civilization);
    if (allowed && allowed.length > 0) eraPool = allowed;
  }

  const eraConfig: OrdinaryEraConfig =
    (options.era ? indexed.eraByName.get(options.era) : undefined) ??
    pickRandom(eraPool, rng);

  const matchingCivs = indexed.civsByEra.get(eraConfig.era);
  const civPool = matchingCivs && matchingCivs.length > 0 ? matchingCivs : pool.civilizations;
  const civ: OrdinaryCivilizationConfig =
    (options.civilization ? indexed.civByName.get(options.civilization) : undefined) ??
    pickRandom(civPool, rng);

  const gender = rng() < 0.5 ? '男' : '女';
  const rawNames = civ.names as unknown as {
    surnames?: readonly { cn: string; orig: string }[];
    maleGiven?: readonly { cn: string; orig: string }[];
    femaleGiven?: readonly { cn: string; orig: string }[];
    ancient?: {
      surnames?: readonly { cn: string; orig: string }[];
      maleGiven?: readonly { cn: string; orig: string }[];
      femaleGiven?: readonly { cn: string; orig: string }[];
    };
    modern?: {
      surnames?: readonly { cn: string; orig: string }[];
      maleGiven?: readonly { cn: string; orig: string }[];
      femaleGiven?: readonly { cn: string; orig: string }[];
    };
  };
  const surnamePool =
    Array.isArray(rawNames.surnames) && rawNames.surnames.length > 0
      ? rawNames.surnames
      : [...(rawNames.ancient?.surnames ?? []), ...(rawNames.modern?.surnames ?? [])];
  const malePool =
    Array.isArray(rawNames.maleGiven) && rawNames.maleGiven.length > 0
      ? rawNames.maleGiven
      : [...(rawNames.ancient?.maleGiven ?? []), ...(rawNames.modern?.maleGiven ?? [])];
  const femalePool =
    Array.isArray(rawNames.femaleGiven) && rawNames.femaleGiven.length > 0
      ? rawNames.femaleGiven
      : [...(rawNames.ancient?.femaleGiven ?? []), ...(rawNames.modern?.femaleGiven ?? [])];
  const givenPool = gender === '男' ? malePool : femalePool;

  const surname = pickRandom(surnamePool, rng);
  const given = pickRandom(givenPool, rng);
  const name =
    civ.nameOrder === 'family-first'
      ? `${surname.cn}${given.cn}`
      : `${given.cn}·${surname.cn}`;
  const originalName =
    civ.nameOrder === 'family-first'
      ? civ.civilization === '日本'
        ? `${given.orig} ${surname.orig}`
        : `${surname.orig} ${given.orig}`
      : `${given.orig} ${surname.orig}`;

  const useElitePool =
    rarity === 'A'
      ? true
      : rarity === 'B'
        ? rng() < 0.78
        : rarity === 'C'
          ? rng() < 0.25
          : false;
  const preferredTier = useElitePool ? 'elite' : 'common';

  const occPool = getOccupationCandidates(
    pool,
    indexed,
    eraConfig.era,
    civ.cultureGroup,
    preferredTier,
  );
  const chosenOcc = pickRandom(occPool, rng);

  const opening = pickStoryBlock(
    pool,
    indexed,
    'openings',
    eraConfig.era,
    civ.cultureGroup,
    rarity,
    rng,
  );
  const event = pickStoryBlock(
    pool,
    indexed,
    'events',
    eraConfig.era,
    civ.cultureGroup,
    rarity,
    rng,
  );
  const closing = pickStoryBlock(
    pool,
    indexed,
    'closings',
    eraConfig.era,
    civ.cultureGroup,
    rarity,
    rng,
  );

  const shortBio =
    renderCompiledStory(opening, eraConfig.era, civ.civilization, chosenOcc.name) +
    renderCompiledStory(event, eraConfig.era, civ.civilization, chosenOcc.name) +
    renderCompiledStory(closing, eraConfig.era, civ.civilization, chosenOcc.name);

  const talents = buildTalentsFromStory(
    rarity,
    band,
    pool.talents,
    indexed,
    opening.block.talentTags,
    event.block.talentTags,
    closing.block.talentTags,
    rng,
  );
  const { stats, totalScore } = buildStoryDrivenStats(
    rarity,
    band,
    opening,
    event,
    closing,
    rng,
  );
  const lifespan = generateLifespanFields(eraConfig, rng);

  return {
    uid: options.uid ?? createCardUid(`ord-${rarity.toLowerCase()}`, rng, now),
    serialNumber: generateUniqueSerialNumber(rng, options.usedSerials),
    isCelebrity: false,
    rarity,
    name,
    originalName,
    gender,
    era: eraConfig.era,
    civilization: civ.civilization,
    cultureGroup: civ.cultureGroup,
    occupation: chosenOcc.name,
    shortBio,
    totalScore,
    birthDate: lifespan.birthDate,
    deathDate: lifespan.deathDate,
    ageDisplay: lifespan.ageDisplay,
    remainingLifespan: lifespan.remainingLifespan,
    stats,
    talents,
    xpValue: meta.defaultXp,
    goldValue: calculateCardGoldValue(rarity, totalScore),
    woodcutSeed: randomInt(1, 999_999, rng),
    obtainedAt: now,
  };
}
