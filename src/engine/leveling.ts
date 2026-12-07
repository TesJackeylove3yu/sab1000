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

/**
 * 计算当前等级升至下一级所需经验：
 * XP_need(L) = round(10 * 10000^((L - 1) / 98))
 * Lv 1 -> Lv 2 = 10 XP；Lv 99 -> Lv 100 = 100,000 XP；100 级后继续沿指数公式递增。
 */
export function getXpForNextLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return Math.round(10 * Math.pow(10000, (safeLevel - 1) / 98));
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
