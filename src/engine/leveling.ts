import { PACK_CONFIGS } from '../data/packs';
import { templateToHumanCard } from '../services/celebrityLoader';
import { specialCardToHumanCard } from '../services/specialLoader';
import { CelebrityTemplate, HumanCard, PackTier } from '../types/card';
import { SpecialCardRuntime } from '../types/specialCard';
import { createCardUid, generateUniqueSerialNumber, pickRandom } from './randomUtils';

const FALLBACK_MILESTONE_S: CelebrityTemplate = {
  id: 'isaac-newton',
  rarity: 'S',
  name: '艾萨克·牛顿',
  originalName: 'Isaac Newton',
  gender: '男',
  era: '近代',
  civilization: '英国',
  occupation: '物理学家',
  shortBio: '用微积分与万有引力重写宇宙法则的人',
  domainName: '物理学',
  domainRank: 1,
  birthDate: '1643年1月',
  deathDate: '1727年3月',
  ageDisplay: '44岁',
  remainingLifespan: '剩余40年',
  stats: {
    physique: 68,
    intellect: 100,
    appearance: 64,
    wealth: 78,
    fame: 100,
    luck: 74,
  },
  talents: [
    { name: '万有引力', grade: 'S' },
    { name: '微积分奠基', grade: 'S' },
    { name: '经典力学', grade: 'A' },
    { name: '光学先驱', grade: 'A' },
    { name: '皇家造币督办', grade: 'B' },
    { name: '孤傲执拗', grade: 'C' },
  ],
  totalScore: 99,
  customXp: 600,
  customGold: 0,
};

export interface LevelProgressState {
  level: number;
  currentXp: number;
}

export interface ApplyXpOptions {
  celebrities?: readonly CelebrityTemplate[];
  specialCards?: readonly SpecialCardRuntime[];
  rng?: () => number;
  now?: number;
  usedSerials?: Set<string>;
}

export interface ApplyXpResult {
  level: number;
  currentXp: number;
  xpToNextLevel: number;
  levelsGained: number;
  rewardedPacks: PackTier[];
  milestoneCards: HumanCard[];
}

export const XP_CURVE_VERSION = 2;
export const POST_100_FIXED_XP = 30_000;
const NEW_CURVE_BASE_XP = 30;
const NEW_CURVE_EXPONENT = 1.65;

/**
 * 旧版（V1.0~V1.4）升级所需经验公式：
 * XP_old(L) = round(10 * 10000^((L - 1) / 98))
 */
export function getLegacyXpForNextLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return Math.round(10 * Math.pow(10000, (safeLevel - 1) / 98));
}

function buildCalibratedXpTable(): { table: readonly number[]; total1To100: number; k: number } {
  let totalOld = 0;
  let sumPow = 0;
  for (let lv = 1; lv <= 99; lv += 1) {
    totalOld += getLegacyXpForNextLevel(lv);
    sumPow += Math.pow(lv - 1, NEW_CURVE_EXPONENT);
  }
  const k = (totalOld - 99 * NEW_CURVE_BASE_XP) / sumPow;
  const table: number[] = [];
  let sumNew = 0;
  for (let lv = 1; lv <= 99; lv += 1) {
    const val = Math.round(NEW_CURVE_BASE_XP + k * Math.pow(lv - 1, NEW_CURVE_EXPONENT));
    table.push(val);
    sumNew += val;
  }
  table[98] = (table[98] ?? 0) + (totalOld - sumNew);
  return { table, total1To100: totalOld, k };
}

const CALIBRATED_XP = buildCalibratedXpTable();
export const TOTAL_XP_1_TO_100 = CALIBRATED_XP.total1To100;
export const XP_CURVE_SCALE_K = CALIBRATED_XP.k;
const NEW_XP_TABLE_1_TO_99 = CALIBRATED_XP.table;

/**
 * 计算旧版存档从 Lv 1 到 (level, currentXp) 的历史累计总经验，供一次性无损迁移使用。
 */
export function getLegacyCumulativeXp(level: number, currentXp: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  const safeCurrent = Number.isFinite(currentXp) && currentXp > 0 ? Math.floor(currentXp) : 0;
  let total = safeCurrent;
  for (let lv = 1; lv < safeLevel; lv += 1) {
    total += getLegacyXpForNextLevel(lv);
  }
  return total;
}

/**
 * V1.5.0 平滑升级曲线：
 * - Lv 1 ~ 99：严格单调递增幂曲线 round(30 + K * (L - 1)^1.65)，1->100 累计总经验严格等于旧版 TOTAL_XP_1_TO_100；
 * - Lv 100+：固定 30,000 XP，与 Lv 99->100（~29,689 XP）无缝衔接。
 */
export function getXpForNextLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel >= 100) {
    return POST_100_FIXED_XP;
  }
  return NEW_XP_TABLE_1_TO_99[safeLevel - 1] ?? POST_100_FIXED_XP;
}

/**
 * 将旧版 (level, currentXp) 按旧曲线累计总经验一次性平滑重映射至新版等级与当前经验。
 */
export function migrateLegacyLevelProgress(oldLevel: number, oldCurrentXp: number): LevelProgressState {
  let remaining = getLegacyCumulativeXp(oldLevel, oldCurrentXp);
  let level = 1;
  while (remaining >= getXpForNextLevel(level)) {
    remaining -= getXpForNextLevel(level);
    level += 1;
  }
  return {
    level,
    currentXp: remaining,
  };
}

/**
 * 每升 1 级发放新等级已解锁的最高档位卡包（Lv 2–19 发放绿色入门进阶包）。
 */
export function getLevelRewardPackTier(newLevel: number): PackTier {
  const safeLevel = Math.max(1, Math.floor(newLevel));
  let rewardTier: PackTier = 'white';
  for (const cfg of PACK_CONFIGS) {
    if (safeLevel >= cfg.unlockLevel) {
      rewardTier = cfg.tier;
    }
  }
  return rewardTier;
}

export function drawMilestoneSCelebrity(
  celebrities: readonly CelebrityTemplate[] = [],
  rng: () => number = Math.random,
  now: number = Date.now(),
  usedSerials?: Set<string>,
  specialCards?: readonly SpecialCardRuntime[],
): HumanCard {
  const activeSPool = (specialCards ?? []).filter(
    (item) => item.rarity === 'S' && item.drawable !== false,
  );
  if (activeSPool.length > 0) {
    const picked = pickRandom(activeSPool, rng);
    const serialNumber = generateUniqueSerialNumber(rng, usedSerials);
    const uid = createCardUid(`milestone-s-${picked.id}`, rng, now);
    return specialCardToHumanCard(picked, {
      serialNumber,
      uid,
      quality: 'full',
      rng,
      obtainedAt: now,
    });
  }

  const sPool = celebrities.filter((item) => item.rarity === 'S');
  const template = sPool.length > 0 ? pickRandom(sPool, rng) : FALLBACK_MILESTONE_S;
  const serialNumber = generateUniqueSerialNumber(rng, usedSerials);
  const uid = createCardUid(`milestone-s-${template.id}`, rng, now);
  const card = templateToHumanCard(template, serialNumber, uid);
  return {
    ...card,
    obtainedAt: now,
  };
}

/**
 * 结算获得 XP：支持跨越多级，每级赠送 1 个对应已解锁最高档卡包，每升 10 级必赠 1 张 S 级名人卡。
 * 里程碑赠卡为额外奖励，不消耗或重置抽卡保底计数。
 */
export function applyXpGain(
  state: LevelProgressState,
  gainedXp: number,
  options: ApplyXpOptions = {},
): ApplyXpResult {
  const rng = options.rng ?? Math.random;
  const now = options.now ?? Date.now();
  const safeGained = Number.isFinite(gainedXp) && gainedXp > 0 ? Math.floor(gainedXp) : 0;

  let level = Math.max(1, Math.floor(state.level));
  let currentXp = Math.max(0, Math.floor(state.currentXp)) + safeGained;
  let levelsGained = 0;
  const rewardedPacks: PackTier[] = [];
  const milestoneCards: HumanCard[] = [];

  while (currentXp >= getXpForNextLevel(level)) {
    const need = getXpForNextLevel(level);
    currentXp -= need;
    level += 1;
    levelsGained += 1;
    rewardedPacks.push(getLevelRewardPackTier(level));

    if (level % 10 === 0) {
      milestoneCards.push(
        drawMilestoneSCelebrity(
          options.celebrities,
          rng,
          now,
          options.usedSerials,
          options.specialCards,
        ),
      );
    }
  }

  return {
    level,
    currentXp,
    xpToNextLevel: getXpForNextLevel(level),
    levelsGained,
    rewardedPacks,
    milestoneCards,
  };
}
