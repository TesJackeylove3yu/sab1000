export interface SpecialAgePreview {
  birthDate: string;
  deathDate: string | null;
  age: number;
  ageDisplay: string;
  remainingYears?: number;
  remainingLifespan?: string;
  lifespan?: number;
  maxAge?: number;
}

export interface RollSpecialAgeOptions {
  rng?: () => number;
  currentYear?: number;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (value >= 1) return 0.999999999999;
  return value;
}

/**
 * 格式化历史年份文本（严格避开不存在的公元 0 年）：
 * - 负数：< 0 → "公元前X年"
 * - 正数：> 0 → "X年"
 */
export function formatHistoricalYear(year: number): string {
  const safe = Math.trunc(year);
  const normalized = safe === 0 ? 1 : safe;
  if (normalized < 0) {
    return `公元前${Math.abs(normalized)}年`;
  }
  return `${normalized}年`;
}

/**
 * 从历史年份字符串或数字中提取整数年份（支持 "1643年1月"、"公元前259年"、"7891" 等）。
 */
export function parseHistoricalYear(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const truncated = Math.trunc(raw);
    return truncated === 0 ? null : truncated;
  }
  const text = raw.trim();
  if (!text) return null;

  const bceMatch = /^公元前\s*(\d+)/.exec(text);
  if (bceMatch) {
    const num = Number.parseInt(bceMatch[1] ?? '', 10);
    return Number.isFinite(num) && num > 0 ? -num : null;
  }

  const ceYearMatch = /^(-?\d+)\s*年/.exec(text);
  if (ceYearMatch) {
    const num = Number.parseInt(ceYearMatch[1] ?? '', 10);
    return Number.isFinite(num) && num !== 0 ? num : null;
  }

  const plainIntMatch = /^(-?\d+)$/.exec(text);
  if (plainIntMatch) {
    const num = Number.parseInt(plainIntMatch[1] ?? '', 10);
    return Number.isFinite(num) && num !== 0 ? num : null;
  }

  return null;
}

/**
 * 计算历史真实享年（跨公元前后自动减去不存在的公元 0 年）：
 * - 若 birthYear < 0 && deathYear > 0：deathYear - birthYear - 1
 * - 否则：deathYear - birthYear
 * 向下兜底 >= 0。
 */
export function calculateHistoricalLifespan(birthYear: number, deathYear: number): number {
  const b = Math.trunc(birthYear) === 0 ? 1 : Math.trunc(birthYear);
  const d = Math.trunc(deathYear) === 0 ? 1 : Math.trunc(deathYear);
  const raw = b < 0 && d > 0 ? d - b - 1 : d - b;
  return Math.max(0, raw);
}

/**
 * 特殊卡 0 岁起全随机年龄系统：
 * - 最小年龄严格为 0 岁
 * - 已故人物：age ∈ [0, lifespan]，remainingYears = lifespan - age
 * - 健在人物：maxAge = Math.max(0, currentYear - birthYear)（跨公元前扣 1），age ∈ [0, maxAge]，不生成 remainingLifespan
 */
export function rollRandomSpecialAge(
  birthYear: number,
  deathYear: number | null,
  options: RollSpecialAgeOptions = {},
): SpecialAgePreview {
  const rng = options.rng ?? Math.random;
  const currentYear = options.currentYear ?? new Date().getFullYear();
  const safeBirth = Math.trunc(birthYear) === 0 ? 1 : Math.trunc(birthYear);
  const birthDate = formatHistoricalYear(safeBirth);

  if (deathYear !== null) {
    const safeDeath = Math.trunc(deathYear) === 0 ? 1 : Math.trunc(deathYear);
    const lifespan = calculateHistoricalLifespan(safeBirth, safeDeath);
    const age = Math.floor(clampUnit(rng()) * (lifespan + 1));
    const remainingYears = Math.max(0, lifespan - age);
    return {
      birthDate,
      deathDate: formatHistoricalYear(safeDeath),
      age,
      ageDisplay: `${age}岁`,
      remainingYears,
      remainingLifespan: `剩余${remainingYears}年`,
      lifespan,
    };
  }

  const rawMaxAge =
    safeBirth < 0 ? currentYear - safeBirth - 1 : currentYear - safeBirth;
  const maxAge = Math.max(0, rawMaxAge);
  const age = Math.floor(clampUnit(rng()) * (maxAge + 1));
  return {
    birthDate,
    deathDate: null,
    age,
    ageDisplay: `${age}岁`,
    maxAge,
  };
}
