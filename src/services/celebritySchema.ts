import {
  CORE_STAT_AXES,
  CelebrityTemplate,
  CoreStats,
  TalentGrade,
  TalentItem,
} from '../types/card';

export const CELEBRITY_ID_PATTERN = /^[a-z0-9-]+$/;
export const SHORT_BIO_MAX_LENGTH = 48;
export const STAT_MIN_VALUE = 0;
export const STAT_MAX_VALUE = 150;
export const TALENTS_MIN_ITEMS = 1;
export const TALENTS_MAX_ITEMS = 6;

const VALID_RARITIES = new Set(['S', 'F']);
const VALID_GRADES = new Set<TalentGrade>(['F', 'D', 'C', 'B', 'A', 'S']);

const TOP_LEVEL_ALLOWED_KEYS = new Set([
  'id',
  'rarity',
  'name',
  'originalName',
  'gender',
  'era',
  'civilization',
  'occupation',
  'shortBio',
  'domainName',
  'domainRank',
  'birthDate',
  'deathDate',
  'ageDisplay',
  'remainingLifespan',
  'stats',
  'talents',
  'totalScore',
  'customXp',
  'customGold',
  'portraitPath',
  'portraitVersion',
  'legacyIds',
]);

const STAT_ALLOWED_KEYS = new Set<string>(CORE_STAT_AXES.map((axis) => axis.key));
const TALENT_ALLOWED_KEYS = new Set(['name', 'grade']);

export interface SchemaValidationIssue {
  index: number;
  id: string;
  field: string;
  message: string;
}

export interface LibraryValidationResult {
  valid: boolean;
  issues: SchemaValidationIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

/**
 * 按 celebrities.schema.json 严格校验单条名人模板（不含跨条目 ID 唯一性）。
 */
export function validateCelebrityTemplateStrict(
  item: unknown,
  index = 0,
): SchemaValidationIssue[] {
  const issues: SchemaValidationIssue[] = [];
  const rawId = isRecord(item) && typeof item.id === 'string' ? item.id : `#${index + 1}`;
  const push = (field: string, message: string) => {
    issues.push({ index, id: rawId, field, message });
  };

  if (!isRecord(item)) {
    push('root', '名人条目必须是 JSON 对象');
    return issues;
  }

  for (const key of Object.keys(item)) {
    if (!TOP_LEVEL_ALLOWED_KEYS.has(key)) {
      push(key, `存在 Schema 未定义字段 "${key}"`);
    }
  }

  if (typeof item.id !== 'string' || !CELEBRITY_ID_PATTERN.test(item.id)) {
    push('id', 'ID 仅允许小写字母、数字与连字符（^[a-z0-9-]+$）');
  }

  if (typeof item.rarity !== 'string' || !VALID_RARITIES.has(item.rarity)) {
    push('rarity', '稀有度必须为 "S" 或 "F"');
  }

  const requiredStrings: Array<[string, string]> = [
    ['name', '中文名字'],
    ['originalName', '原语言名字'],
    ['gender', '性别'],
    ['era', '时代'],
    ['civilization', '国家/文明'],
    ['occupation', '职业'],
    ['birthDate', '出生年月'],
    ['ageDisplay', '现年龄'],
  ];

  for (const [key, label] of requiredStrings) {
    if (!isNonEmptyString(item[key])) {
      push(key, `${label}不能为空`);
    }
  }

  if (typeof item.shortBio !== 'string' || item.shortBio.length < 1) {
    push('shortBio', '一句话简介不能为空');
  } else if (item.shortBio.length > SHORT_BIO_MAX_LENGTH) {
    push('shortBio', `一句话简介长度不能超过 ${SHORT_BIO_MAX_LENGTH} 字（当前 ${item.shortBio.length}）`);
  }

  if (item.deathDate !== null && typeof item.deathDate !== 'string') {
    push('deathDate', '死亡日期必须为字符串或 null（在世）');
  } else if (typeof item.deathDate === 'string' && item.deathDate.trim().length === 0) {
    push('deathDate', '已故状态下的死亡日期不能为空（若在世请设为 null）');
  }

  if (item.remainingLifespan !== undefined && typeof item.remainingLifespan !== 'string') {
    push('remainingLifespan', '剩余寿命必须为字符串');
  }

  if (item.domainName !== undefined && !isNonEmptyString(item.domainName)) {
    push('domainName', '领域名称若填写则不能为空');
  }

  if (item.domainRank !== undefined && (!isInteger(item.domainRank) || item.domainRank < 1)) {
    push('domainRank', '领域排名必须是 >= 1 的整数');
  }

  if (!isFiniteNumber(item.totalScore) || item.totalScore < 0) {
    push('totalScore', '总评分必须是 >= 0 的有效数字');
  }

  if (item.customXp !== undefined && (!isInteger(item.customXp) || item.customXp < 1)) {
    push('customXp', '自定义 XP 必须是 >= 1 的整数');
  }

  if (item.customGold !== undefined && (!isInteger(item.customGold) || item.customGold < 0)) {
    push('customGold', '自定义金币价值必须是 >= 0 的整数');
  }

  if (item.portraitPath !== undefined && typeof item.portraitPath !== 'string') {
    push('portraitPath', 'portraitPath 必须为字符串');
  } else if (typeof item.portraitPath === 'string' && item.portraitPath.trim().length > 0) {
    const trimmedPath = item.portraitPath.trim();
    if (/^(https?:|\/\/|data:|blob:)/i.test(trimmedPath)) {
      push('portraitPath', '禁止填写外链或 data/blob 地址，请使用站内相对路径（如 assets/celebrities/xxx.webp）');
    } else if (trimmedPath.startsWith('/')) {
      push('portraitPath', '路径不能以 "/" 开头（GitHub Pages /sab1000/ 子路径会 404），请改为 assets/celebrities/...');
    } else if (trimmedPath.includes('..') || !/^[a-z0-9._/-]+$/.test(trimmedPath)) {
      push('portraitPath', '自定义 portraitPath 仅允许小写字母、数字、点、下划线、连字符和 "/"，禁止空格、中文或大写');
    }
  }

  if (item.portraitVersion !== undefined && !isNonEmptyString(item.portraitVersion)) {
    push('portraitVersion', 'portraitVersion 若提供则不能为空字符串');
  }

  if (item.legacyIds !== undefined) {
    if (!Array.isArray(item.legacyIds)) {
      push('legacyIds', 'legacyIds 必须为字符串数组');
    } else {
      item.legacyIds.forEach((legacyId, lIdx) => {
        if (typeof legacyId !== 'string' || !CELEBRITY_ID_PATTERN.test(legacyId)) {
          push(`legacyIds[${lIdx}]`, 'legacyIds 条目仅允许小写字母、数字与连字符');
        }
      });
    }
  }

  if (!isRecord(item.stats)) {
    push('stats', '六维属性 stats 必须是对象');
  } else {
    for (const key of Object.keys(item.stats)) {
      if (!STAT_ALLOWED_KEYS.has(key)) {
        push(`stats.${key}`, `六维存在未定义字段 "${key}"`);
      }
    }
    for (const axis of CORE_STAT_AXES) {
      const value = item.stats[axis.key];
      if (!isFiniteNumber(value)) {
        push(`stats.${axis.key}`, `${axis.label}必须是有效数字`);
      } else if (value < STAT_MIN_VALUE || value > STAT_MAX_VALUE) {
        push(`stats.${axis.key}`, `${axis.label}必须在 ${STAT_MIN_VALUE}~${STAT_MAX_VALUE} 之间`);
      }
    }
  }

  if (!Array.isArray(item.talents)) {
    push('talents', '天赋栏 talents 必须是数组');
  } else {
    if (item.talents.length < TALENTS_MIN_ITEMS || item.talents.length > TALENTS_MAX_ITEMS) {
      push('talents', `天赋数量必须在 ${TALENTS_MIN_ITEMS}~${TALENTS_MAX_ITEMS} 条之间`);
    }
    item.talents.forEach((talent, tIdx) => {
      if (!isRecord(talent)) {
        push(`talents[${tIdx}]`, `第 ${tIdx + 1} 条天赋必须是对象`);
        return;
      }
      for (const key of Object.keys(talent)) {
        if (!TALENT_ALLOWED_KEYS.has(key)) {
          push(`talents[${tIdx}].${key}`, `天赋条目存在未定义字段 "${key}"`);
        }
      }
      if (!isNonEmptyString(talent.name)) {
        push(`talents[${tIdx}].name`, `第 ${tIdx + 1} 条天赋名称不能为空`);
      }
      if (typeof talent.grade !== 'string' || !VALID_GRADES.has(talent.grade as TalentGrade)) {
        push(`talents[${tIdx}].grade`, `第 ${tIdx + 1} 条天赋等级必须为 F/D/C/B/A/S`);
      }
    });
  }

  return issues;
}

/**
 * 校验整份 celebrities.json 库（含 minItems: 1 与全库 ID 唯一性）。
 */
export function validateCelebrityLibrary(raw: unknown): LibraryValidationResult {
  if (!Array.isArray(raw)) {
    return {
      valid: false,
      issues: [{ index: -1, id: 'library', field: 'root', message: 'celebrities.json 根节点必须是数组' }],
    };
  }

  if (raw.length < 1) {
    return {
      valid: false,
      issues: [{ index: -1, id: 'library', field: 'root', message: '名人库至少需要保留 1 张卡牌（minItems: 1）' }],
    };
  }

  const issues: SchemaValidationIssue[] = [];
  const seenIds = new Map<string, number>();

  raw.forEach((item, index) => {
    issues.push(...validateCelebrityTemplateStrict(item, index));
    if (isRecord(item) && typeof item.id === 'string' && item.id.length > 0) {
      const firstIndex = seenIds.get(item.id);
      if (firstIndex !== undefined) {
        issues.push({
          index,
          id: item.id,
          field: 'id',
          message: `ID "${item.id}" 与第 ${firstIndex + 1} 张卡重复，必须唯一`,
        });
      } else {
        seenIds.set(item.id, index);
      }
    }
  });

  return {
    valid: issues.length === 0,
    issues,
  };
}

/**
 * 将英文/原名转换为合法的 ^[a-z0-9-]+$ ID。
 */
export function slugifyCelebrityId(raw: string): string {
  const normalized = raw
    .replace(/[łŁ]/g, 'l')
    .replace(/[øØ]/g, 'o')
    .replace(/[đĐ]/g, 'd')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return normalized || 'new-celebrity';
}

/**
 * 根据六维平均值估算总评分（0~100）。
 */
export function estimateTotalScoreFromStats(stats: CoreStats): number {
  const sum =
    stats.physique +
    stats.intellect +
    stats.appearance +
    stats.wealth +
    stats.fame +
    stats.luck;
  return Math.round(sum / 6);
}

/**
 * 清理并规范化模板对象以输出干净的 JSON（剔除冗余空白可选字段，保持严格契合 Schema）。
 */
export function normalizeCelebrityTemplate(template: CelebrityTemplate): CelebrityTemplate {
  const cleanedTalents: TalentItem[] = template.talents.map((t) => ({
    name: t.name.trim(),
    grade: t.grade,
  }));

  const normalized: CelebrityTemplate = {
    id: template.id.trim(),
    rarity: template.rarity,
    name: template.name.trim(),
    originalName: template.originalName.trim(),
    gender: template.gender.trim(),
    era: template.era.trim(),
    civilization: template.civilization.trim(),
    occupation: template.occupation.trim(),
    shortBio: template.shortBio.trim(),
    ...(template.rarity === 'S' && template.domainName?.trim()
      ? { domainName: template.domainName.trim() }
      : {}),
    ...(template.rarity === 'S' && typeof template.domainRank === 'number'
      ? { domainRank: Math.trunc(template.domainRank) }
      : {}),
    birthDate: template.birthDate.trim(),
    deathDate: template.deathDate === null ? null : template.deathDate.trim(),
    ageDisplay: template.ageDisplay.trim(),
    ...(template.deathDate !== null && template.remainingLifespan?.trim()
      ? { remainingLifespan: template.remainingLifespan.trim() }
      : {}),
    stats: {
      physique: Number(template.stats.physique),
      intellect: Number(template.stats.intellect),
      appearance: Number(template.stats.appearance),
      wealth: Number(template.stats.wealth),
      fame: Number(template.stats.fame),
      luck: Number(template.stats.luck),
    },
    talents: cleanedTalents,
    totalScore: Number(template.totalScore),
    ...(typeof template.customXp === 'number' && Number.isFinite(template.customXp)
      ? { customXp: Math.trunc(template.customXp) }
      : {}),
    ...(typeof template.customGold === 'number' && Number.isFinite(template.customGold)
      ? { customGold: Math.trunc(template.customGold) }
      : {}),
    ...(template.portraitPath?.trim()
      ? { portraitPath: template.portraitPath.trim() }
      : {}),
    ...(template.portraitVersion?.trim()
      ? { portraitVersion: template.portraitVersion.trim() }
      : {}),
    ...(Array.isArray(template.legacyIds)
      ? (() => {
          const cleanLegacy = Array.from(
            new Set(
              template.legacyIds
                .map((x) => (typeof x === 'string' ? x.trim() : ''))
                .filter((x) => x.length > 0 && x !== template.id.trim()),
            ),
          );
          return cleanLegacy.length > 0 ? { legacyIds: cleanLegacy } : {};
        })()
      : {}),
  };

  return normalized;
}

/**
 * 创建新建 S / F 名人卡默认模板。
 */
export function createEmptyCelebrityTemplate(
  rarity: 'S' | 'F',
  existingIds: ReadonlySet<string>,
): CelebrityTemplate {
  const basePrefix = rarity === 'S' ? 'new-hero' : 'new-fool';
  let candidate = `${basePrefix}-1`;
  let counter = 1;
  while (existingIds.has(candidate)) {
    counter += 1;
    candidate = `${basePrefix}-${counter}`;
  }

  if (rarity === 'S') {
    return {
      id: candidate,
      rarity: 'S',
      name: '新晋传奇',
      originalName: 'New Legend',
      gender: '男',
      era: '现代',
      civilization: '中国',
      occupation: '科学家',
      shortBio: '请填写不超过 48 字的人物一句话简介',
      domainName: '科学探索',
      domainRank: 1,
      birthDate: '1900年1月',
      deathDate: '1980年1月',
      ageDisplay: '45岁',
      remainingLifespan: '剩余35年',
      stats: {
        physique: 72,
        intellect: 96,
        appearance: 74,
        wealth: 70,
        fame: 95,
        luck: 80,
      },
      talents: [
        { name: '时代灯塔', grade: 'S' },
        { name: '博学多才', grade: 'A' },
        { name: '坚毅笃行', grade: 'B' },
      ],
      totalScore: 92,
      customXp: 500,
    };
  }

  return {
    id: candidate,
    rarity: 'F',
    name: '新晋区王',
    originalName: 'New Infamous',
    gender: '男',
    era: '近代',
    civilization: '未知城邦',
    occupation: '投机客',
    shortBio: '请填写不超过 48 字的荒诞或翻车一句话简介',
    birthDate: '1880年1月',
    deathDate: '1940年1月',
    ageDisplay: '35岁',
    remainingLifespan: '剩余25年',
    stats: {
      physique: 45,
      intellect: 42,
      appearance: 40,
      wealth: 68,
      fame: 82,
      luck: 12,
    },
    talents: [
      { name: '盲目自信', grade: 'F' },
      { name: '反向指标', grade: 'F' },
      { name: '勉强求生', grade: 'D' },
    ],
    totalScore: 15,
    customXp: 300,
    customGold: 0,
  };
}
