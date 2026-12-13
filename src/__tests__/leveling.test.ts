import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PACK_TIER_ORDER } from '../data/packs';
import { computePullProbabilities } from '../engine/gacha';
import {
  applyXpGain,
  getLegacyCumulativeXp,
  getLegacyXpForNextLevel,
  getLevelRewardPackTier,
  getXpForNextLevel,
  migrateLegacyLevelProgress,
  POST_100_FIXED_XP,
  TOTAL_XP_1_TO_100,
} from '../engine/leveling';
import { getShopTierWeights } from '../engine/shop';
import { RARITY_META, PackTier } from '../types/card';
import { SpecialCardRuntime, SpecialCardsManifest } from '../types/specialCard';

function loadSpecialSFromDisk(): SpecialCardRuntime[] {
  const manifest = JSON.parse(
    readFileSync(resolve(process.cwd(), 'public/data/special/manifest.json'), 'utf-8'),
  ) as SpecialCardsManifest;
  const entries = manifest.chunks?.S ?? (manifest.shards.S.total > 0 ? [manifest.shards.S] : []);
  return entries.flatMap(
    (entry) =>
      JSON.parse(readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8')) as SpecialCardRuntime[],
  );
}

function legacyShopWeights(level: number): Partial<Record<PackTier, number>> {
  const unlocks: Record<PackTier, number> = {
    white: 1, green: 1, blue: 20, purple: 40, gold: 60, orange: 80, prismatic: 100,
  };
  const unlocked = PACK_TIER_ORDER.filter((t) => level >= unlocks[t]);
  const whiteW = Math.max(0.12, 0.6 - (level - 1) * 0.005);
  const mid = unlocked.filter((t) => t !== 'white' && t !== 'prismatic');
  const exp = 1 + Math.min(2, (level - 1) / 50);
  const raw = mid.map((t, idx) => ({ t, r: Math.pow(idx + 1, exp) }));
  const sum = raw.reduce((s, x) => s + x.r, 0);
  const out: Partial<Record<PackTier, number>> = { white: whiteW };
  for (const item of raw) {
    out[item.t] = (item.r / sum) * (1 - whiteW);
  }
  return out;
}

function legacyProbs(tier: PackTier, level: number) {
  const base: Record<PackTier, { s: number; f: number; a: number; b: number; c: number }> = {
    white: { s: 0.0008, f: 0.0008, a: 0.006, b: 0.035, c: 0.16 },
    green: { s: 0.0015, f: 0.0015, a: 0.01, b: 0.05, c: 0.2 },
    blue: { s: 0.0025, f: 0.0025, a: 0.016, b: 0.07, c: 0.24 },
    purple: { s: 0.004, f: 0.004, a: 0.023, b: 0.09, c: 0.27 },
    gold: { s: 0.006, f: 0.006, a: 0.03, b: 0.11, c: 0.3 },
    orange: { s: 0.008, f: 0.008, a: 0.036, b: 0.125, c: 0.32 },
    prismatic: { s: 0.01, f: 0.01, a: 0.042, b: 0.14, c: 0.34 },
  };
  const cfg = base[tier];
  const lp = (level - 1) / 99;
  const sfM = 1 + 0.22 * Math.min(1, lp);
  const s = Math.min(0.01, cfg.s * sfM);
  const f = Math.min(0.01, cfg.f * sfM);
  const cbaM = 1 + 0.25 * (1 - Math.exp(-1.8 * lp));
  const a = cfg.a * cbaM;
  const b = cfg.b * cbaM;
  const c = cfg.c * cbaM;
  const d = Math.max(0, 1 - s - f - a - b - c);
  return { S: s, F: f, A: a, B: b, C: c, D: d };
}

describe('V1.5.0 smooth leveling curve, simulation speedup, legacy migration & milestone rewards', () => {
  it('matches calibrated power curve Lv1->99 summing to exact legacy TOTAL_XP_1_TO_100 and 30,000 fixed at Lv100+', () => {
    expect(getXpForNextLevel(1)).toBe(30);
    expect(getXpForNextLevel(40)).toBeGreaterThan(6000);
    expect(getXpForNextLevel(40)).toBeLessThan(7000);
    expect(getXpForNextLevel(99)).toBeGreaterThan(28500);
    expect(getXpForNextLevel(99)).toBeLessThan(30500);
    expect(getXpForNextLevel(100)).toBe(POST_100_FIXED_XP);
    expect(getXpForNextLevel(150)).toBe(POST_100_FIXED_XP);

    let newSum = 0;
    let oldSum = 0;
    for (let lv = 1; lv <= 99; lv += 1) {
      newSum += getXpForNextLevel(lv);
      oldSum += getLegacyXpForNextLevel(lv);
      if (lv < 99) {
        expect(getXpForNextLevel(lv + 1)).toBeGreaterThan(getXpForNextLevel(lv));
      }
    }
    expect(oldSum).toBe(TOTAL_XP_1_TO_100);
    expect(newSum).toBe(TOTAL_XP_1_TO_100);
  });

  it('reduces average packs needed to reach Lv 100 by ~30%~35% (~50% faster leveling)', () => {
    const oldXp = { D: 1, C: 5, B: 20, A: 80, S: 500, F: 300 };
    const newXp = {
      D: RARITY_META.D.defaultXp,
      C: RARITY_META.C.defaultXp,
      B: RARITY_META.B.defaultXp,
      A: RARITY_META.A.defaultXp,
      S: RARITY_META.S.defaultXp,
      F: RARITY_META.F.defaultXp,
    };

    const simulatePacksTo100 = (isNew: boolean) => {
      let level = 1;
      let xp = 0;
      let packs = 0;
      while (level < 100) {
        const weights = isNew ? getShopTierWeights(level) : legacyShopWeights(level);
        let expectedPackXp = 0;
        for (const [tier, w] of Object.entries(weights) as [PackTier, number][]) {
          const p = isNew ? computePullProbabilities(tier, level) : legacyProbs(tier, level);
          const xpTbl = isNew ? newXp : oldXp;
          const singleEv =
            p.D * xpTbl.D +
            p.C * xpTbl.C +
            p.B * xpTbl.B +
            p.A * xpTbl.A +
            p.S * xpTbl.S +
            p.F * xpTbl.F;
          expectedPackXp += w * singleEv * 10;
        }
        xp += expectedPackXp;
        packs += 1;
        while (
          level < 100 &&
          xp >= (isNew ? getXpForNextLevel(level) : getLegacyXpForNextLevel(level))
        ) {
          xp -= isNew ? getXpForNextLevel(level) : getLegacyXpForNextLevel(level);
          level += 1;
        }
      }
      return packs;
    };

    const oldPacks = simulatePacksTo100(false);
    const newPacks = simulatePacksTo100(true);
    const reduction = (oldPacks - newPacks) / oldPacks;
    expect(reduction).toBeGreaterThanOrEqual(0.28);
    expect(reduction).toBeLessThanOrEqual(0.38);
  });

  it('migrates legacy level & currentXp cleanly preserving exact cumulative total XP', () => {
    const oldLevel = 50;
    const oldCurrentXp = 450;
    const legacyTotal = getLegacyCumulativeXp(oldLevel, oldCurrentXp);
    const migrated = migrateLegacyLevelProgress(oldLevel, oldCurrentXp);

    let newCumulative = migrated.currentXp;
    for (let lv = 1; lv < migrated.level; lv += 1) {
      newCumulative += getXpForNextLevel(lv);
    }
    expect(newCumulative).toBe(legacyTotal);
    expect(migrated.level).toBeLessThan(oldLevel);
    expect(migrated.currentXp).toBeLessThan(getXpForNextLevel(migrated.level));
  });

  it('grants highest unlocked pack tier on every level up and 1 S celebrity at every 10th level', () => {
    expect(getLevelRewardPackTier(2)).toBe('green');
    expect(getLevelRewardPackTier(19)).toBe('green');
    expect(getLevelRewardPackTier(20)).toBe('blue');
    expect(getLevelRewardPackTier(39)).toBe('blue');
    expect(getLevelRewardPackTier(40)).toBe('purple');
    expect(getLevelRewardPackTier(60)).toBe('gold');
    expect(getLevelRewardPackTier(80)).toBe('orange');
    expect(getLevelRewardPackTier(100)).toBe('prismatic');
    expect(getLevelRewardPackTier(150)).toBe('prismatic');

    const specialCards = loadSpecialSFromDisk();
    const sIds = new Set(specialCards.filter((c) => c.rarity === 'S').map((c) => c.id));

    let totalXpFor1To21 = 0;
    for (let lv = 1; lv <= 20; lv += 1) {
      totalXpFor1To21 += getXpForNextLevel(lv);
    }

    const result = applyXpGain(
      { level: 1, currentXp: 0 },
      totalXpFor1To21 + 5,
      { specialCards, now: 1764790000000 },
    );

    expect(result.level).toBe(21);
    expect(result.currentXp).toBe(5);
    expect(result.levelsGained).toBe(20);
    expect(result.rewardedPacks).toHaveLength(20);
    expect(result.rewardedPacks.slice(0, 18).every((t) => t === 'green')).toBe(true);
    expect(result.rewardedPacks.slice(18)).toEqual(['blue', 'blue']);

    expect(result.milestoneCards).toHaveLength(2);
    for (const card of result.milestoneCards) {
      expect(card.rarity).toBe('S');
      expect(card.isCelebrity).toBe(true);
      expect(sIds.has(card.templateId ?? '')).toBe(true);
    }
  });
});
