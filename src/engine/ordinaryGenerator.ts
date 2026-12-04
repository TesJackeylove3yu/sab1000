import {
  CIVILIZATION_POOLS,
  CURRENT_SIMULATION_YEAR,
  ERA_CONFIGS,
  EraConfig,
  OrdinaryRarity,
  SHORT_BIO_TEMPLATES,
  TALENT_POOL_BY_GRADE,
} from '../data/ordinaryPools';
import { CoreStats, HumanCard, RARITY_META, TalentGrade, TalentItem } from '../types/card';
import { calculateCardGoldValue } from './pricing';
import { createCardUid, generateUniqueSerialNumber, pickRandom, randomInt } from './randomUtils';

export interface GenerateOrdinaryOptions {
  rng?: () => number;
  now?: number;
  uid?: string;
  usedSerials?: Set<string>;
}

interface StatBandConfig {
  mean: number;
  spread: number;
  minStat: number;
  maxStat: number;
  minScore: number;
  maxScore: number;
  minTalents: number;
  maxTalents: number;
  gradeWeights: readonly { grade: TalentGrade; weight: number }[];
}

const RARITY_STAT_BANDS: Readonly<Record<OrdinaryRarity, StatBandConfig>> = {
  D: {
    mean: 38,
    spread: 20,
    minStat: 10,
    maxStat: 68,
    minScore: 25,
    maxScore: 54,
    minTalents: 1,
    maxTalents: 2,
    gradeWeights: [
      { grade: 'F', weight: 18 },
      { grade: 'D', weight: 54 },
      { grade: 'C', weight: 25 },
      { grade: 'B', weight: 3 },
    ],
  },
  C: {
    mean: 58,
    spread: 17,
    minStat: 28,
    maxStat: 80,
    minScore: 55,
    maxScore: 69,
    minTalents: 2,
    maxTalents: 3,
    gradeWeights: [
      { grade: 'D', weight: 15 },
      { grade: 'C', weight: 52 },
      { grade: 'B', weight: 28 },
      { grade: 'A', weight: 5 },
    ],
  },
  B: {
    mean: 74,
    spread: 14,
    minStat: 46,
    maxStat: 90,
    minScore: 70,
    maxScore: 84,
    minTalents: 3,
    maxTalents: 4,
    gradeWeights: [
      { grade: 'C', weight: 18 },
      { grade: 'B', weight: 50 },
      { grade: 'A', weight: 28 },
      { grade: 'S', weight: 4 },
    ],
  },
  A: {
    mean: 87,
    spread: 10,
    minStat: 68,
    maxStat: 99,
    minScore: 85,
    maxScore: 95,
    minTalents: 4,
    maxTalents: 6,
    gradeWeights: [
      { grade: 'B', weight: 22 },
      { grade: 'A', weight: 56 },
      { grade: 'S', weight: 22 },
    ],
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
  eraConfig: EraConfig,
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
    // 避开公元 0 年，保持历史年号严谨一致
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

function pickWeightedGrade(
  weights: readonly { grade: TalentGrade; weight: number }[],
  rng: () => number,
): TalentGrade {
  const total = weights.reduce((acc, item) => acc + item.weight, 0);
  let cursor = rng() * total;
  for (const entry of weights) {
    cursor -= entry.weight;
    if (cursor <= 0) {
      return entry.grade;
    }
  }
  return weights[weights.length - 1]!.grade;
}

function generateStatsAndScore(
  band: StatBandConfig,
  rng: () => number,
): { stats: CoreStats; totalScore: number } {
  const rawRoll = () => {
    const centered = (rng() + rng() - 1) * band.spread;
    return clampInt(band.mean + centered, band.minStat, band.maxStat);
  };

  const stats: CoreStats = {
    physique: rawRoll(),
    intellect: rawRoll(),
    appearance: rawRoll(),
    wealth: rawRoll(),
    fame: rawRoll(),
    luck: rawRoll(),
  };

  // 赋予每位普通人 1 个擅长项与 1 个短板项，增强个体区分度
  const keys = ['physique', 'intellect', 'appearance', 'wealth', 'fame', 'luck'] as const;
  const strongKey = pickRandom(keys, rng);
  const weakKey = pickRandom(keys, rng);
  stats[strongKey] = clampInt(stats[strongKey] + randomInt(5, 11, rng), band.minStat, band.maxStat);
  if (weakKey !== strongKey) {
    stats[weakKey] = clampInt(stats[weakKey] - randomInt(4, 10, rng), band.minStat, band.maxStat);
  }

  const avg =
    (stats.physique +
      stats.intellect +
      stats.appearance +
      stats.wealth +
      stats.fame +
      stats.luck) /
    6;
  const totalScore = clampInt(avg, band.minScore, band.maxScore);
  return { stats, totalScore };
}

function generateTalents(band: StatBandConfig, rng: () => number): TalentItem[] {
  const count = clampInt(randomInt(band.minTalents, band.maxTalents, rng), 1, 6);
  const usedNames = new Set<string>();
  const talents: TalentItem[] = [];

  for (let i = 0; i < count; i += 1) {
    const grade = pickWeightedGrade(band.gradeWeights, rng);
    const pool = TALENT_POOL_BY_GRADE[grade];
    let picked = pickRandom(pool, rng);
    for (let retry = 0; retry < 12 && usedNames.has(picked.name); retry += 1) {
      picked = pickRandom(pool, rng);
    }
    if (!usedNames.has(picked.name)) {
      usedNames.add(picked.name);
      talents.push({ name: picked.name, grade: picked.grade });
    }
  }

  if (talents.length === 0) {
    const fallback = TALENT_POOL_BY_GRADE.D[0]!;
    talents.push({ ...fallback });
  }

  return talents;
}

export function generateOrdinaryCard(
  rarity: OrdinaryRarity,
  options: GenerateOrdinaryOptions = {},
): HumanCard {
  const rng = options.rng ?? Math.random;
  const now = options.now ?? Date.now();
  const band = RARITY_STAT_BANDS[rarity];
  const meta = RARITY_META[rarity];

  const eraConfig = pickRandom(ERA_CONFIGS, rng);
  const matchingCivs = CIVILIZATION_POOLS.filter((c) => c.allowedEras.includes(eraConfig.era));
  const civ = pickRandom(matchingCivs.length > 0 ? matchingCivs : CIVILIZATION_POOLS, rng);
  const gender = rng() < 0.5 ? '男' : '女';

  const surname = pickRandom(civ.surnames, rng);
  const given = pickRandom(gender === '男' ? civ.maleGiven : civ.femaleGiven, rng);
  const name = civ.nameOrder === 'family-first' ? `${surname.cn}${given.cn}` : `${given.cn}·${surname.cn}`;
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
  const occupationPool = useElitePool ? eraConfig.eliteOccupations : eraConfig.commonOccupations;
  const occupation = pickRandom(occupationPool, rng);

  const bioTemplate = pickRandom(SHORT_BIO_TEMPLATES[rarity], rng);
  const shortBio = bioTemplate
    .replace(/\{era\}/g, eraConfig.era)
    .replace(/\{civilization\}/g, civ.civilization)
    .replace(/\{occupation\}/g, occupation);

  const lifespan = generateLifespanFields(eraConfig, rng);
  const { stats, totalScore } = generateStatsAndScore(band, rng);
  const talents = generateTalents(band, rng);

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
    occupation,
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
