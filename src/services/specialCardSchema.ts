import { FX_PRESETS } from '../engine/fxPresets';
import {
  CORE_STAT_AXES,
  CoreStats,
  TalentGrade,
  TalentItem,
} from '../types/card';
import {
  SPECIAL_RARITIES,
  SpecialCardRuntime,
  SpecialCardSource,
} from '../types/specialCard';

export const SPECIAL_ID_PATTERN = /^[a-z0-9-]+$/;
export const SPECIAL_BIO_MAX_LENGTH = 48;
export const SPECIAL_STAT_MIN = 0;
export const SPECIAL_STAT_MAX = 150;
export const SPECIAL_TALENTS_MIN = 1;
export const SPECIAL_TALENTS_MAX = 6;
export const MIN_BIRTH_YEAR = -10000;
export const MAX_YEAR = 99999;

const VALID_SPECIAL_RARITIES = new Set<string>(SPECIAL_RARITIES);
const VALID_TALENT_GRADES = new Set<TalentGrade>(['F', 'D', 'C', 'B', 'A', 'S']);
const STAT_ALLOWED_KEYS = new Set<string>(CORE_STAT_AXES.map((a) => a.key));
const TALENT_ALLOWED_KEYS = new Set(['name', 'grade']);

const RUNTIME_ALLOWED_KEYS = new Set([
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
  'birthYear',
  'deathYear',
  'stats',
  'talents',
  'totalScore',
  'customXp',
  'customGold',
  'drawable',
  'addedVersion',
  'portraitVersion',
  'legacyIds',
  'series',
  'fxPreset',
  'themeVariant',
  'portraitMode',
  'assetKey',
]);

const SOURCE_ALLOWED_KEYS = new Set([
  ...RUNTIME_ALLOWED_KEYS,
  'editorTags',
]);

export interface SpecialValidationIssue {
  index: number;
  id: string;
  field: string;
  message: string;
}

export interface SpecialLibraryValidationResult {
  valid: boolean;
  issues: SpecialValidationIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateSpecialCardInternal(
  item: unknown,
  index: number,
  requireEditorTags: boolean,
): SpecialValidationIssue[] {
  const issues: SpecialValidationIssue[] = [];
  const rawId = isRecord(item) && typeof item.id === 'string' ? item.id : `#${index + 1}`;
  const push = (field: string, message: string) => {
    issues.push({ index, id: rawId, field, message });
  };

  if (!isRecord(item)) {
    push('root', '特殊卡条目必须是 JSON 对象');
    return issues;
  }

  const allowedKeys = requireEditorTags ? SOURCE_ALLOWED_KEYS : RUNTIME_ALLOWED_KEYS;
  for (const key of Object.keys(item)) {
    if (!allowedKeys.has(key)) {
      push(key, `存在未定义字段 "${key}"`);
    }
  }

  if (typeof item.id !== 'string' || !SPECIAL_ID_PATTERN.test(item.id)) {
    push('id', 'ID 仅允许小写字母、数字与连字符（^[a-z0-9-]+$）');
  }

  if (typeof item.rarity !== 'string' || !VALID_SPECIAL_RARITIES.has(item.rarity)) {
    push('rarity', '稀有度必须为 S / A / B / C / D / F 之一');
  }

  const requiredStrings: Array<[string, string]> = [
    ['name', '中文名字'],
    ['originalName', '原语言名字'],
    ['gender', '性别'],
    ['era', '时代'],
    ['civilization', '国家/文明'],
    ['occupation', '职业'],
    ['addedVersion', '加入版本号'],
  ];

  for (const [key, label] of requiredStrings) {
    if (!isNonEmptyString(item[key])) {
      push(key, `${label}不能为空`);
    }
  }

  if (typeof item.shortBio !== 'string' || item.shortBio.trim().length < 1) {
    push('shortBio', '一句话简介不能为空');
  } else if (Array.from(item.shortBio).length > SPECIAL_BIO_MAX_LENGTH) {
    push(
      'shortBio',
      `一句话简介长度不能超过 ${SPECIAL_BIO_MAX_LENGTH} 字（当前 ${Array.from(item.shortBio).length}）`,
    );
  }

  if (
    !isInteger(item.birthYear) ||
    item.birthYear === 0 ||
    item.birthYear < MIN_BIRTH_YEAR ||
    item.birthYear > MAX_YEAR
  ) {
    push('birthYear', '出生年份必须是有效的非零整数（公元前用负数）');
  }

  if (item.deathYear !== null) {
    if (
      !isInteger(item.deathYear) ||
      item.deathYear === 0 ||
      item.deathYear < MIN_BIRTH_YEAR ||
      item.deathYear > MAX_YEAR
    ) {
      push('deathYear', '死亡年份必须为 null（健在）或有效的非零整数');
    } else if (isInteger(item.birthYear) && item.deathYear < item.birthYear) {
      push('deathYear', '死亡年份不能早于出生年份');
    }
  }

  if (typeof item.drawable !== 'boolean') {
    push('drawable', '可抽取状态 drawable 必须为布尔值');
  }

  if (requireEditorTags) {
    if (!Array.isArray(item.editorTags)) {
      push('editorTags', 'editorTags 必须为字符串数组');
    } else {
      item.editorTags.forEach((tag, tIdx) => {
        if (!isNonEmptyString(tag)) {
          push(`editorTags[${tIdx}]`, '标签项不能为空字符串');
        }
      });
    }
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

  if (item.portraitVersion !== undefined && !isNonEmptyString(item.portraitVersion)) {
    push('portraitVersion', 'portraitVersion 若提供则不能为空字符串');
  }

  if (item.series !== undefined && !isNonEmptyString(item.series)) {
    push('series', 'series 若提供则不能为空字符串');
  }

  if (item.themeVariant !== undefined && !isNonEmptyString(item.themeVariant)) {
    push('themeVariant', 'themeVariant 若提供则不能为空字符串');
  }

  if (item.assetKey !== undefined && !SPECIAL_ID_PATTERN.test(String(item.assetKey))) {
    push('assetKey', 'assetKey 仅允许小写字母、数字与连字符（^[a-z0-9-]+$）');
  }

  if (
    item.portraitMode !== undefined &&
    item.portraitMode !== 'webp' &&
    item.portraitMode !== 'svg-preset'
  ) {
    push('portraitMode', 'portraitMode 仅允许 webp 或 svg-preset');
  }

  if (
    item.fxPreset !== undefined &&
    (typeof item.fxPreset !== 'string' || !(item.fxPreset in FX_PRESETS))
  ) {
    push('fxPreset', 'fxPreset 必须是受支持的特效配方 ID');
  }

  if (item.legacyIds !== undefined) {
    if (!Array.isArray(item.legacyIds)) {
      push('legacyIds', 'legacyIds 必须为字符串数组');
    } else {
      item.legacyIds.forEach((legacyId, lIdx) => {
        if (typeof legacyId !== 'string' || !SPECIAL_ID_PATTERN.test(legacyId)) {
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
      const val = item.stats[axis.key];
      if (!isFiniteNumber(val)) {
        push(`stats.${axis.key}`, `${axis.label}必须是有效数字`);
      } else if (val < SPECIAL_STAT_MIN || val > SPECIAL_STAT_MAX) {
        push(
          `stats.${axis.key}`,
          `${axis.label}必须在 ${SPECIAL_STAT_MIN}~${SPECIAL_STAT_MAX} 之间`,
        );
      }
    }
  }

  if (!Array.isArray(item.talents)) {
    push('talents', '天赋栏 talents 必须是数组');
  } else {
    if (
      item.talents.length < SPECIAL_TALENTS_MIN ||
      item.talents.length > SPECIAL_TALENTS_MAX
    ) {
      push(
        'talents',
        `天赋数量必须在 ${SPECIAL_TALENTS_MIN}~${SPECIAL_TALENTS_MAX} 条之间`,
      );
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
      if (
        typeof talent.grade !== 'string' ||
        !VALID_TALENT_GRADES.has(talent.grade as TalentGrade)
      ) {
        push(`talents[${tIdx}].grade`, `第 ${tIdx + 1} 条天赋等级必须为 F/D/C/B/A/S`);
      }
    });
  }

  return issues;
}

export function validateSpecialCardStrict(
  item: unknown,
  index = 0,
): SpecialValidationIssue[] {
  return validateSpecialCardInternal(item, index, true);
}

export function validateSpecialCardRuntime(
  item: unknown,
  index = 0,
): SpecialValidationIssue[] {
  return validateSpecialCardInternal(item, index, false);
}

export function isSpecialCardRuntime(item: unknown): item is SpecialCardRuntime {
  return validateSpecialCardRuntime(item, 0).length === 0;
}

export function validateSpecialCardLibrary(
  raw: unknown,
  requireEditorTags = false,
): SpecialLibraryValidationResult {
  if (!Array.isArray(raw)) {
    return {
      valid: false,
      issues: [{ index: -1, id: 'library', field: 'root', message: '特殊卡库必须是数组' }],
    };
  }

  const issues: SpecialValidationIssue[] = [];
  const seenIds = new Map<string, number>();

  raw.forEach((item, index) => {
    issues.push(...validateSpecialCardInternal(item, index, requireEditorTags));
    if (isRecord(item) && typeof item.id === 'string' && item.id.length > 0) {
      const firstIndex = seenIds.get(item.id);
      if (firstIndex !== undefined) {
        issues.push({
          index,
          id: item.id,
          field: 'id',
          message: `ID "${item.id}" 与第 ${firstIndex + 1} 张卡重复，全库必须唯一`,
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

export function normalizeSpecialCard(card: SpecialCardSource): SpecialCardSource {
  const cleanId = card.id.trim();
  const cleanedTalents: TalentItem[] = card.talents.map((t) => ({
    name: t.name.trim(),
    grade: t.grade,
  }));
  const cleanTags = Array.from(
    new Set(
      (Array.isArray(card.editorTags) ? card.editorTags : [])
        .map((t) => (typeof t === 'string' ? t.trim() : ''))
        .filter(Boolean),
    ),
  );
  const rawBirth = Math.trunc(card.birthYear);
  const birthYear = rawBirth === 0 ? 1 : rawBirth;
  const deathYear =
    card.deathYear === null || card.deathYear === undefined
      ? null
      : Math.trunc(card.deathYear) === 0
        ? 1
        : Math.trunc(card.deathYear);

  return {
    id: cleanId,
    rarity: card.rarity,
    name: card.name.trim(),
    originalName: card.originalName.trim(),
    gender: card.gender.trim(),
    era: card.era.trim(),
    civilization: card.civilization.trim(),
    occupation: card.occupation.trim(),
    shortBio: card.shortBio.trim(),
    ...(card.rarity === 'S' && card.domainName?.trim()
      ? { domainName: card.domainName.trim() }
      : {}),
    ...(card.rarity === 'S' && typeof card.domainRank === 'number'
      ? { domainRank: Math.trunc(card.domainRank) }
      : {}),
    birthYear,
    deathYear,
    stats: {
      physique: Number(card.stats.physique),
      intellect: Number(card.stats.intellect),
      appearance: Number(card.stats.appearance),
      wealth: Number(card.stats.wealth),
      fame: Number(card.stats.fame),
      luck: Number(card.stats.luck),
    } satisfies CoreStats,
    talents: cleanedTalents,
    totalScore: Number(card.totalScore),
    ...(typeof card.customXp === 'number' && Number.isFinite(card.customXp)
      ? { customXp: Math.trunc(card.customXp) }
      : {}),
    ...(typeof card.customGold === 'number' && Number.isFinite(card.customGold)
      ? { customGold: Math.trunc(card.customGold) }
      : {}),
    drawable: card.drawable !== false,
    addedVersion: card.addedVersion?.trim() || 'v1.4',
    editorTags: cleanTags,
    ...(card.portraitVersion?.trim()
      ? { portraitVersion: card.portraitVersion.trim() }
      : {}),
    ...(Array.isArray(card.legacyIds)
      ? (() => {
          const cleanLegacy = Array.from(
            new Set(
              card.legacyIds
                .map((x) => (typeof x === 'string' ? x.trim() : ''))
                .filter((x) => x.length > 0 && x !== cleanId),
            ),
          );
          return cleanLegacy.length > 0 ? { legacyIds: cleanLegacy } : {};
        })()
      : {}),
  };
}
