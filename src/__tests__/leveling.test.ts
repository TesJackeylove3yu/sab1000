import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyXpGain, getLevelRewardPackTier, getXpForNextLevel } from '../engine/leveling';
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

describe('leveling curve & milestone rewards', () => {
  it('matches exact exponential XP requirements (Lv1->2 = 10, Lv99->100 = 100,000)', () => {
    expect(getXpForNextLevel(1)).toBe(10);
    expect(getXpForNextLevel(20)).toBe(60);
    expect(getXpForNextLevel(50)).toBe(1000);
    expect(getXpForNextLevel(99)).toBe(100000);

    for (let lv = 1; lv < 140; lv += 1) {
      expect(getXpForNextLevel(lv + 1)).toBeGreaterThan(getXpForNextLevel(lv));
    }
  });

  it('grants highest unlocked pack tier on every level up', () => {
    expect(getLevelRewardPackTier(2)).toBe('green');
    expect(getLevelRewardPackTier(19)).toBe('green');
    expect(getLevelRewardPackTier(20)).toBe('blue');
    expect(getLevelRewardPackTier(39)).toBe('blue');
    expect(getLevelRewardPackTier(40)).toBe('purple');
    expect(getLevelRewardPackTier(60)).toBe('gold');
    expect(getLevelRewardPackTier(80)).toBe('orange');
    expect(getLevelRewardPackTier(100)).toBe('prismatic');
    expect(getLevelRewardPackTier(150)).toBe('prismatic');
  });

  it('awards 1 pack per level and 1 S-tier celebrity at every 10th level milestone', () => {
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
    // Lv 2..19 -> green (18 packs), Lv 20..21 -> blue (2 packs)
    expect(result.rewardedPacks.slice(0, 18).every((t) => t === 'green')).toBe(true);
    expect(result.rewardedPacks.slice(18)).toEqual(['blue', 'blue']);

    // Crossed Lv 10 and Lv 20 -> 2 guaranteed S celebrities
    expect(result.milestoneCards).toHaveLength(2);
    for (const card of result.milestoneCards) {
      expect(card.rarity).toBe('S');
      expect(card.isCelebrity).toBe(true);
      expect(sIds.has(card.templateId ?? '')).toBe(true);
    }
  });
});
