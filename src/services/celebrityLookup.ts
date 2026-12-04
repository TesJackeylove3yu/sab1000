import { CelebrityTemplate, CoreStats, TalentGrade, TalentItem } from '../types/card';
import {
  SHORT_BIO_MAX_LENGTH,
  slugifyCelebrityId,
  STAT_MAX_VALUE,
  STAT_MIN_VALUE,
  TALENTS_MAX_ITEMS,
} from './celebritySchema';

export interface EncyclopediaRawPerson {
  queryName: string;
  title?: string;
  originalName?: string;
  description?: string;
  extract?: string;
  gender?: string;
  birthTime?: string | null;
  birthPrecision?: number;
  deathTime?: string | null;
  deathPrecision?: number;
  citizenships?: string[];
  occupations?: string[];
}

export interface LookupPersonSuggestion {
  id: string;
  name: string;
  originalName: string;
  gender: string;
  era: string;
  civilization: string;
  occupation: string;
  shortBio: string;
  domainName?: string;
  domainRank?: number;
  birthDate: string;
  deathDate: string | null;
  ageDisplay: string;
  remainingLifespan?: string;
  stats: CoreStats;
  talents: TalentItem[];
  totalScore: number;
}

export interface ParsedWikidataDate {
  year: number;
  month: number;
  formatted: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * 解析 Wikidata ISO 时间字符串（如 "+0181-01-01T00:00:00Z" 或 "-0259-00-00T00:00:00Z"）。
 */
export function parseWikidataTime(
  rawTime: string | null | undefined,
  precision = 11,
): ParsedWikidataDate | null {
  if (!rawTime || typeof rawTime !== 'string') return null;
  const match = /^([+-])(\d+)-(\d{2})-(\d{2})/.exec(rawTime.trim());
  if (!match) return null;

  const sign = match[1];
  const rawYear = Number.parseInt(match[2] ?? '0', 10);
  const rawMonth = Number.parseInt(match[3] ?? '0', 10);
  if (!Number.isFinite(rawYear) || rawYear === 0) return null;

  const year = sign === '-' ? -rawYear : rawYear;
  const month = rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 0;

  if (year < 0) {
    return {
      year,
      month,
      formatted: `公元前${Math.abs(year)}年`,
    };
  }

  return {
    year,
    month,
    formatted: month > 0 && precision >= 10 ? `${year}年${month}月` : `${year}年`,
  };
}

export function inferEraFromYear(year: number | null, civilization: string, hintText = ''): string {
  const combined = `${civilization} ${hintText}`;
  if (/三国|蜀汉|曹魏|东吴/.test(combined)) return '三国';
  if (/战国/.test(combined)) return '战国';
  if (/春秋/.test(combined)) return '春秋';
  if (/唐代|唐朝|盛唐/.test(combined)) return '唐代';
  if (/宋代|宋朝|北宋|南宋/.test(combined)) return '宋代';
  if (/明代|明朝/.test(combined)) return '明代';
  if (/清代|清朝/.test(combined)) return '清代';
  if (/文艺复兴/.test(combined)) return '文艺复兴';

  if (year === null) {
    if (/古代|上古/.test(combined)) return '古代';
    if (/近代/.test(combined)) return '近代';
    return '现代';
  }

  const isChinese = /中国|汉|唐|宋|元|明|清|三国|蜀|魏|吴|秦|赵|齐|楚|燕|韩|周/.test(combined);
  if (year <= -476) return '上古';
  if (year <= -221) return isChinese ? '战国' : '古典';
  if (year <= 220) return isChinese ? '秦汉' : '古典';
  if (year <= 280) return isChinese ? '三国' : '古典';
  if (year <= 589) return isChinese ? '魏晋南北朝' : '古典';
  if (year <= 907) return isChinese ? '唐代' : '中世纪';
  if (year <= 1279) return isChinese ? '宋代' : '中世纪';
  if (year <= 1368) return isChinese ? '元代' : '中世纪';
  if (year <= 1644) return isChinese ? '明代' : '文艺复兴';
  if (year <= 1911) return '近代';
  if (year <= 1979) return '现代';
  return '当代';
}

export function formatShortBio(raw: string, fallbackName: string): string {
  const cleaned = raw
    .replace(/[“”"「」『』]/g, '')
    .replace(/\([^)]{0,60}\)/g, '')
    .replace(/（[^）]{0,60}）/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return `${fallbackName}，在历史与时代潮流中留下鲜明印记`;
  }

  const firstSentence = cleaned.split(/[。！？!?\n]/)[0]?.trim() || cleaned;
  const chars = Array.from(firstSentence);
  if (chars.length <= SHORT_BIO_MAX_LENGTH) {
    return firstSentence;
  }
  return `${chars.slice(0, SHORT_BIO_MAX_LENGTH - 1).join('')}…`;
}

function deterministicHash(seedText: string): number {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface ArchetypeMatch {
  domainName: string;
  statBias: CoreStats;
  sTalents: TalentItem[];
  fTalents: TalentItem[];
}

const ARCHETYPES: Array<{ pattern: RegExp; match: ArchetypeMatch }> = [
  {
    pattern: /将|帅|军事|兵|战|统帅|元帅|骑士|武|丞相|宰相/,
    match: {
      domainName: '军事谋略',
      statBias: { physique: 84, intellect: 95, appearance: 76, wealth: 74, fame: 98, luck: 74 },
      sTalents: [
        { name: '用兵如神', grade: 'S' },
        { name: '决胜千里', grade: 'S' },
        { name: '治军严明', grade: 'A' },
        { name: '身先士卒', grade: 'B' },
      ],
      fTalents: [
        { name: '纸上谈兵', grade: 'F' },
        { name: '轻敌冒进', grade: 'F' },
        { name: '临阵失措', grade: 'D' },
      ],
    },
  },
  {
    pattern: /物理|数学|化学|科学|发明|工程|天文|计算机|学者|医学/,
    match: {
      domainName: '科学探索',
      statBias: { physique: 64, intellect: 98, appearance: 68, wealth: 65, fame: 96, luck: 74 },
      sTalents: [
        { name: '格物致知', grade: 'S' },
        { name: '理论奠基', grade: 'S' },
        { name: '严谨求证', grade: 'A' },
        { name: '跨代影响', grade: 'A' },
      ],
      fTalents: [
        { name: '纸上推演', grade: 'F' },
        { name: '固执己见', grade: 'D' },
        { name: '生不逢时', grade: 'F' },
      ],
    },
  },
  {
    pattern: /诗|文学|作家|小说|画|艺术|音乐|作曲|导演|演员|哲学|思想/,
    match: {
      domainName: '文艺殿堂',
      statBias: { physique: 66, intellect: 94, appearance: 84, wealth: 58, fame: 97, luck: 68 },
      sTalents: [
        { name: '传世名作', grade: 'S' },
        { name: '灵光迸发', grade: 'S' },
        { name: '审美先驱', grade: 'A' },
        { name: '浪漫不羁', grade: 'B' },
      ],
      fTalents: [
        { name: '附庸风雅', grade: 'F' },
        { name: '怀才不遇', grade: 'D' },
        { name: '言过其实', grade: 'F' },
      ],
    },
  },
  {
    pattern: /电竞|选手|体育|运动|足球|篮球|冠军|棋手|奥运/,
    match: {
      domainName: '竞技巅峰',
      statBias: { physique: 90, intellect: 90, appearance: 78, wealth: 76, fame: 96, luck: 82 },
      sTalents: [
        { name: '大心脏先生', grade: 'S' },
        { name: '巅峰统治力', grade: 'S' },
        { name: '极速反应', grade: 'A' },
        { name: '常青传奇', grade: 'A' },
      ],
      fTalents: [
        { name: '关键手软', grade: 'F' },
        { name: '状态起伏', grade: 'D' },
        { name: '外战拉胯', grade: 'F' },
      ],
    },
  },
  {
    pattern: /商|企业家|银行|金融|富豪|投资|政治|总统|皇帝|宰相|丞相|领袖/,
    match: {
      domainName: '经世权谋',
      statBias: { physique: 70, intellect: 88, appearance: 74, wealth: 96, fame: 98, luck: 72 },
      sTalents: [
        { name: '运筹帷幄', grade: 'S' },
        { name: '时代舵手', grade: 'S' },
        { name: '长袖善舞', grade: 'A' },
        { name: '格局宏阔', grade: 'A' },
      ],
      fTalents: [
        { name: '强行微操', grade: 'F' },
        { name: '战略误判', grade: 'F' },
        { name: '众叛亲离', grade: 'D' },
      ],
    },
  },
];

function selectArchetype(contextText: string): ArchetypeMatch {
  for (const item of ARCHETYPES) {
    if (item.pattern.test(contextText)) {
      return item.match;
    }
  }
  return {
    domainName: '时代风云',
    statBias: { physique: 72, intellect: 86, appearance: 74, wealth: 72, fame: 94, luck: 74 },
    sTalents: [
      { name: '时代印记', grade: 'S' },
      { name: '独树一帜', grade: 'A' },
      { name: '坚毅笃行', grade: 'A' },
      { name: '深远影响', grade: 'B' },
    ],
    fTalents: [
      { name: '争议缠身', grade: 'F' },
      { name: '名实难副', grade: 'F' },
      { name: '戏剧翻车', grade: 'D' },
    ],
  };
}

const PREFERRED_OCCUPATION_RE =
  /物理学家|数学家|化学家|科学家|发明家|计算机科学家|诗人|作家|画家|艺术家|音乐家|作曲家|导演|演员|哲学家|职业选手|运动员|将军|元帅|军事家|统帅|皇帝|君主|丞相|宰相|总统|政治家|商人|企业家/;

function pickPrimaryOccupation(occupations: string[] | undefined, description = ''): string {
  const cleaned = (occupations ?? []).map((s) => s.trim()).filter(Boolean);
  for (const item of cleaned) {
    if (PREFERRED_OCCUPATION_RE.test(item)) {
      return item;
    }
  }
  if (/丞相|宰相/.test(description)) return '丞相';
  if (/皇帝|君主/.test(description)) return '君主';
  if (/总统/.test(description)) return '总统';
  if (/将军|统帅|元帅/.test(description)) return '军事统帅';
  return cleaned[0] || '历史人物';
}

/**
 * 基于公开百科检索结果，生成结构完整且严格符合 Schema 的人物卡建议数据。
 */
export function buildCelebritySuggestionFromEncyclopedia(
  raw: EncyclopediaRawPerson,
  rarity: 'S' | 'F',
  currentYear = new Date().getFullYear(),
): LookupPersonSuggestion {
  const name = (raw.title || raw.queryName).trim();
  const originalName = (raw.originalName || name).trim();
  const id = slugifyCelebrityId(originalName === name ? raw.queryName : originalName);
  const hash = deterministicHash(`${name}:${originalName}`);

  const genderRaw = (raw.gender || '').trim();
  const gender = /女|female/i.test(genderRaw) ? '女' : '男';

  const civilization = (raw.citizenships?.filter(Boolean)[0] || '未知').trim();
  const occupation = pickPrimaryOccupation(raw.occupations, raw.description ?? '');

  const birth = parseWikidataTime(raw.birthTime, raw.birthPrecision);
  const death = parseWikidataTime(raw.deathTime, raw.deathPrecision);

  const birthDate = birth?.formatted ?? '不详';
  const deathDate = death ? death.formatted : null;

  let ageDisplay = '不详';
  let remainingLifespan: string | undefined;
  if (birth && death) {
    const totalLife = Math.max(1, death.year - birth.year);
    const snapshot =
      totalLife <= 25
        ? totalLife
        : Math.max(20, Math.min(totalLife - 2, Math.round(totalLife * 0.58)));
    ageDisplay = `${snapshot}岁`;
    remainingLifespan = `剩余${Math.max(0, totalLife - snapshot)}年`;
  } else if (birth && !death) {
    const age = Math.max(1, currentYear - birth.year);
    ageDisplay = `${age}岁`;
  }

  const refYear = birth?.year ?? death?.year ?? null;
  const era = inferEraFromYear(refYear, civilization, `${raw.description ?? ''} ${raw.extract ?? ''}`);

  const bioSource = raw.description && raw.description.length >= 6
    ? `${raw.description}${raw.extract ? `：${raw.extract}` : ''}`
    : (raw.extract ?? raw.description ?? '');
  const shortBio = formatShortBio(bioSource, name);

  const archetype = selectArchetype(
    `${occupation} ${raw.occupations?.join(' ') ?? ''} ${raw.description ?? ''} ${raw.extract ?? ''}`,
  );
  const jitter = (offset: number, span: number) =>
    ((hash >>> (offset * 4)) % (span * 2 + 1)) - span;

  let stats: CoreStats;
  let totalScore: number;
  let talents: TalentItem[];

  if (rarity === 'S') {
    stats = {
      physique: clamp(archetype.statBias.physique + jitter(0, 6), 45, 100),
      intellect: clamp(archetype.statBias.intellect + jitter(1, 3), 75, 100),
      appearance: clamp(archetype.statBias.appearance + jitter(2, 8), 50, 100),
      wealth: clamp(archetype.statBias.wealth + jitter(3, 10), 40, 100),
      fame: clamp(archetype.statBias.fame + jitter(4, 3), 85, 100),
      luck: clamp(archetype.statBias.luck + jitter(5, 8), 45, 100),
    };
    totalScore = clamp(92 + (hash % 7), 90, 99);
    talents = archetype.sTalents.slice(0, TALENTS_MAX_ITEMS);
  } else {
    stats = {
      physique: clamp(Math.round(archetype.statBias.physique * 0.68) + jitter(0, 8), 25, 85),
      intellect: clamp(Math.round(archetype.statBias.intellect * 0.56) + jitter(1, 8), 20, 75),
      appearance: clamp(Math.round(archetype.statBias.appearance * 0.72) + jitter(2, 8), 25, 80),
      wealth: clamp(archetype.statBias.wealth + jitter(3, 10), 25, 95),
      fame: clamp(archetype.statBias.fame - 10 + jitter(4, 5), 55, 95),
      luck: clamp(14 + (hash % 22), 5, 42),
    };
    totalScore = clamp(12 + (hash % 24), 10, 42);
    talents = archetype.fTalents.slice(0, TALENTS_MAX_ITEMS);
  }

  return {
    id,
    name,
    originalName,
    gender,
    era,
    civilization,
    occupation,
    shortBio,
    ...(rarity === 'S'
      ? { domainName: archetype.domainName, domainRank: 1 }
      : {}),
    birthDate,
    deathDate,
    ageDisplay,
    ...(deathDate !== null && remainingLifespan ? { remainingLifespan } : {}),
    stats,
    talents,
    totalScore,
  };
}

const VALID_TALENT_GRADES = new Set<TalentGrade>(['F', 'D', 'C', 'B', 'A', 'S']);

/**
 * 清洗大模型或混合检索返回的 JSON，保证 100% 符合 celebrities.schema.json 约束。
 */
export function normalizeLookupSuggestion(
  candidate: unknown,
  fallback: LookupPersonSuggestion,
  rarity: 'S' | 'F',
): LookupPersonSuggestion {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return fallback;
  }
  const rec = candidate as Record<string, unknown>;
  const pickStr = (key: string, fb: string) =>
    typeof rec[key] === 'string' && rec[key].trim().length > 0 ? rec[key].trim() : fb;

  const name = pickStr('name', fallback.name);
  const originalName = pickStr('originalName', fallback.originalName);
  const rawId = typeof rec.id === 'string' ? slugifyCelebrityId(rec.id) : '';
  const id = rawId && rawId !== 'new-celebrity' ? rawId : slugifyCelebrityId(originalName);

  const deathDate =
    rec.deathDate === null
      ? null
      : typeof rec.deathDate === 'string' && rec.deathDate.trim().length > 0
        ? rec.deathDate.trim()
        : fallback.deathDate;

  const rawStats =
    typeof rec.stats === 'object' && rec.stats !== null
      ? (rec.stats as Record<string, unknown>)
      : {};
  const statVal = (key: keyof CoreStats) => {
    const num = Number(rawStats[key]);
    return Number.isFinite(num)
      ? Math.max(STAT_MIN_VALUE, Math.min(STAT_MAX_VALUE, Math.round(num)))
      : fallback.stats[key];
  };

  const talents: TalentItem[] = [];
  if (Array.isArray(rec.talents)) {
    for (const item of rec.talents.slice(0, TALENTS_MAX_ITEMS)) {
      if (typeof item === 'object' && item !== null) {
        const t = item as Record<string, unknown>;
        const tName = typeof t.name === 'string' ? t.name.trim() : '';
        const tGrade = typeof t.grade === 'string' ? t.grade.trim().toUpperCase() : '';
        if (tName && VALID_TALENT_GRADES.has(tGrade as TalentGrade)) {
          talents.push({ name: tName, grade: tGrade as TalentGrade });
        }
      }
    }
  }

  const rawBio = pickStr('shortBio', fallback.shortBio);
  const shortBio = formatShortBio(rawBio, name);
  const rawScore = Number(rec.totalScore);
  const totalScore = Number.isFinite(rawScore) && rawScore >= 0 ? Math.round(rawScore) : fallback.totalScore;

  const domainName =
    rarity === 'S'
      ? pickStr('domainName', fallback.domainName ?? '探索领域')
      : undefined;
  const rawRank = Number(rec.domainRank);
  const domainRank =
    rarity === 'S'
      ? Number.isInteger(rawRank) && rawRank >= 1
        ? rawRank
        : (fallback.domainRank ?? 1)
      : undefined;

  const remainingLifespan =
    deathDate !== null && typeof rec.remainingLifespan === 'string' && rec.remainingLifespan.trim()
      ? rec.remainingLifespan.trim()
      : deathDate !== null
        ? fallback.remainingLifespan
        : undefined;

  return {
    id,
    name,
    originalName,
    gender: pickStr('gender', fallback.gender),
    era: pickStr('era', fallback.era),
    civilization: pickStr('civilization', fallback.civilization),
    occupation: pickStr('occupation', fallback.occupation),
    shortBio,
    ...(rarity === 'S' ? { domainName, domainRank } : {}),
    birthDate: pickStr('birthDate', fallback.birthDate),
    deathDate,
    ageDisplay: pickStr('ageDisplay', fallback.ageDisplay),
    ...(remainingLifespan ? { remainingLifespan } : {}),
    stats: {
      physique: statVal('physique'),
      intellect: statVal('intellect'),
      appearance: statVal('appearance'),
      wealth: statVal('wealth'),
      fame: statVal('fame'),
      luck: statVal('luck'),
    },
    talents: talents.length > 0 ? talents : fallback.talents,
    totalScore,
  };
}

/**
 * 将搜索建议回填到现有模板（若为已落盘卡片，默认保留既有 id 避免断开已绑定的 .webp 立绘）。
 */
export function applyLookupSuggestionToTemplate(
  prev: CelebrityTemplate,
  suggestion: LookupPersonSuggestion,
  preserveId: boolean,
): CelebrityTemplate {
  const next: CelebrityTemplate = {
    ...prev,
    id: preserveId ? prev.id : suggestion.id,
    name: suggestion.name,
    originalName: suggestion.originalName,
    gender: suggestion.gender,
    era: suggestion.era,
    civilization: suggestion.civilization,
    occupation: suggestion.occupation,
    shortBio: suggestion.shortBio,
    birthDate: suggestion.birthDate,
    deathDate: suggestion.deathDate,
    ageDisplay: suggestion.ageDisplay,
    stats: { ...suggestion.stats },
    talents: suggestion.talents.map((t) => ({ ...t })),
    totalScore: suggestion.totalScore,
  };

  if (prev.rarity === 'S') {
    next.domainName = suggestion.domainName ?? prev.domainName;
    next.domainRank = suggestion.domainRank ?? prev.domainRank ?? 1;
  }

  if (suggestion.deathDate !== null && suggestion.remainingLifespan) {
    next.remainingLifespan = suggestion.remainingLifespan;
  } else {
    delete next.remainingLifespan;
  }

  return next;
}
