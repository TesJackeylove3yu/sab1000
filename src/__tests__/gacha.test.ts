import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PACK_TIER_ORDER } from '../data/packs';
import {
  computePullProbabilities,
  drawSingleCard,
  HARD_PITY_LIMIT,
  openPackTenPull,
  SF_PROBABILITY_CAP,
} from '../engine/gacha';
import { Rarity } from '../types/card';
import { SpecialCardRuntime, SpecialCardsManifest, SpecialRarity } from '../types/specialCard';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readRarityFromManifest(manifest: SpecialCardsManifest, rarity: SpecialRarity): SpecialCardRuntime[] {
  const entries = manifest.chunks?.[rarity] ?? (manifest.shards[rarity].total > 0 ? [manifest.shards[rarity]] : []);
  const out: SpecialCardRuntime[] = [];
  for (const entry of entries) {
    const arr = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8'),
    ) as SpecialCardRuntime[];
    out.push(...arr);
  }
  return out;
}

function loadSpecialsFromDisk(): SpecialCardRuntime[] {
  const manifest = JSON.parse(
    readFileSync(resolve(process.cwd(), 'public/data/special/manifest.json'), 'utf-8'),
  ) as SpecialCardsManifest;
  return [...readRarityFromManifest(manifest, 'S'), ...readRarityFromManifest(manifest, 'F')];
}

describe('gacha probability bounds, 100k simulations, and 1000-pull hard pity', () => {
  const specialCards = loadSpecialsFromDisk();
  const sTemplateIds = new Set(specialCards.filter((c) => c.rarity === 'S').map((c) => c.id));
  const fTemplateIds = new Set(specialCards.filter((c) => c.rarity === 'F').map((c) => c.id));

  it('strictly caps S <= 1% and F <= 1% across all 7 packs and levels up to 250', () => {
    for (const tier of PACK_TIER_ORDER) {
      for (const level of [1, 10, 20, 50, 80, 100, 150, 250]) {
        const probs = computePullProbabilities(tier, level);
        expect(probs.S).toBeLessThanOrEqual(SF_PROBABILITY_CAP);
        expect(probs.F).toBeLessThanOrEqual(SF_PROBABILITY_CAP);
        expect(probs.S).toBeGreaterThan(0);
        expect(probs.F).toBeGreaterThan(0);
        expect(probs.D).toBeGreaterThanOrEqual(0);
        const sum = probs.S + probs.F + probs.A + probs.B + probs.C + probs.D;
        expect(sum).toBeCloseTo(1, 10);
      }
    }

    // Check tier & per-level progression preserves strict S/F gradient and <= 1% cap
    const orange80 = computePullProbabilities('orange', 80);
    const orange99 = computePullProbabilities('orange', 99);
    const orange100 = computePullProbabilities('orange', 100);
    const prismatic100 = computePullProbabilities('prismatic', 100);
    const prismatic120 = computePullProbabilities('prismatic', 120);
    expect(orange80.S).toBeLessThan(orange99.S);
    expect(orange100.S).toBeLessThan(prismatic100.S);
    expect(prismatic100.S).toBeLessThan(prismatic120.S);
    expect(prismatic120.S).toBeLessThanOrEqual(SF_PROBABILITY_CAP);
    expect(prismatic120.F).toBeLessThanOrEqual(SF_PROBABILITY_CAP);

    for (let lv = 1; lv < 150; lv += 1) {
      const pCur = computePullProbabilities('orange', lv);
      const pNext = computePullProbabilities('orange', lv + 1);
      expect(pNext.S).toBeGreaterThan(pCur.S);
      expect(pNext.S).toBeLessThanOrEqual(SF_PROBABILITY_CAP);
    }
  });

  it('validates 100,000 pulls at Lv 1 green pack: C≈20%, B≈5%, A≈1%, S/F 100% celebrities, D/C/B/A 100% ordinary', () => {
    const rng = createSeededRng(20260401);
    const counts: Record<Rarity, number> = { F: 0, D: 0, C: 0, B: 0, A: 0, S: 0 };
    let pity = 0;

    for (let i = 0; i < 100_000; i += 1) {
      const res = drawSingleCard({
        packTier: 'green',
        level: 1,
        pityCounter: pity,
        specialCards,
        rng,
        now: 1764790000000 + i,
      });
      pity = res.nextPityCounter;
      counts[res.card.rarity] += 1;

      if (res.card.rarity === 'S') {
        expect(res.card.isCelebrity).toBe(true);
        expect(sTemplateIds.has(res.card.templateId ?? '')).toBe(true);
      } else if (res.card.rarity === 'F') {
        expect(res.card.isCelebrity).toBe(true);
        expect(fTemplateIds.has(res.card.templateId ?? '')).toBe(true);
      } else {
        expect(res.card.isCelebrity).toBe(false);
        expect(res.card.templateId).toBeUndefined();
      }
    }

    const cRate = counts.C / 100_000;
    const bRate = counts.B / 100_000;
    const aRate = counts.A / 100_000;
    const sRate = counts.S / 100_000;
    const fRate = counts.F / 100_000;

    expect(cRate).toBeGreaterThan(0.192);
    expect(cRate).toBeLessThan(0.208);
    expect(bRate).toBeGreaterThan(0.046);
    expect(bRate).toBeLessThan(0.054);
    expect(aRate).toBeGreaterThan(0.0085);
    expect(aRate).toBeLessThan(0.0115);
    expect(sRate).toBeLessThanOrEqual(0.003);
    expect(fRate).toBeLessThanOrEqual(0.003);
  }, 30_000);

  it('validates 100,000 pulls at Lv 120 prismatic pack never exceed 1% S/F natural probability cap', () => {
    const rng = createSeededRng(884219);
    const counts: Record<Rarity, number> = { F: 0, D: 0, C: 0, B: 0, A: 0, S: 0 };
    let pity = 0;
    let pityHits = 0;

    for (let i = 0; i < 100_000; i += 1) {
      const res = drawSingleCard({
        packTier: 'prismatic',
        level: 120,
        pityCounter: pity,
        specialCards,
        rng,
        now: 1764790000000 + i,
      });
      pity = res.nextPityCounter;
      if (res.triggeredPity) pityHits += 1;
      counts[res.card.rarity] += 1;
    }

    expect(pityHits).toBe(0);
    expect(counts.S / 100_000).toBeLessThanOrEqual(0.0108);
    expect(counts.S / 100_000).toBeGreaterThan(0.0085);
    expect(counts.F / 100_000).toBeLessThanOrEqual(0.0108);
    expect(counts.F / 100_000).toBeGreaterThan(0.0085);
  });

  it('guarantees S or F on the exact 1000th pull without S/F and resets pityCounter to 0', () => {
    // 0.9999 always lands in D when not pity-triggered, and lands in F on pity (S/F = 0.5)
    const worstLuckRng = () => 0.9999;
    let pity = 0;

    for (let i = 1; i < HARD_PITY_LIMIT; i += 1) {
      const draw = drawSingleCard({
        packTier: 'white',
        level: 1,
        pityCounter: pity,
        specialCards,
        rng: worstLuckRng,
      });
      expect(draw.triggeredPity).toBe(false);
      expect(draw.card.rarity).toBe('D');
      expect(draw.nextPityCounter).toBe(i);
      pity = draw.nextPityCounter;
    }

    expect(pity).toBe(999);

    // 1000th pull MUST force S or F and reset pityCounter to 0
    const thousandth = drawSingleCard({
      packTier: 'white',
      level: 1,
      pityCounter: pity,
      specialCards,
      rng: worstLuckRng,
    });
    expect(thousandth.triggeredPity).toBe(true);
    expect(['S', 'F']).toContain(thousandth.card.rarity);
    expect(thousandth.card.isCelebrity).toBe(true);
    expect(thousandth.nextPityCounter).toBe(0);
  });

  it('draws exactly 10 cards per ten-pull and accumulates XP and Gold', () => {
    const rng = createSeededRng(777);
    const result = openPackTenPull({
      packTier: 'blue',
      level: 25,
      pityCounter: 995,
      specialCards,
      rng,
      now: 1764790000000,
    });

    expect(result.cards).toHaveLength(10);
    const sumXp = result.cards.reduce((sum, c) => sum + c.xpValue, 0);
    const sumGold = result.cards.reduce((sum, c) => sum + c.goldValue, 0);
    expect(result.totalXp).toBe(sumXp);
    expect(result.totalGold).toBe(sumGold);
    expect(new Set(result.cards.map((c) => c.uid)).size).toBe(10);
  });
});
