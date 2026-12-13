import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateOrdinaryCard } from '../engine/ordinaryGenerator';
import {
  OrdinaryCivilizationConfig,
  OrdinaryEraConfig,
  OrdinaryOccupationConfig,
  OrdinaryPoolBundle,
  OrdinaryRarity,
  OrdinaryTalentEntry,
  StoryBlockItem,
  StoryBlocksPool,
} from '../types/ordinaryPool';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readOrdinaryJson<T>(filename: string): T {
  const fullPath = path.resolve(process.cwd(), 'public/data/ordinary', filename);
  return JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as T;
}

function computeWorstCaseLength(
  blk: StoryBlockItem,
  eras: readonly OrdinaryEraConfig[],
  civs: readonly OrdinaryCivilizationConfig[],
  occs: readonly OrdinaryOccupationConfig[],
): number {
  const matchingEras =
    blk.allowedEras === 'all' ? eras.map((e) => e.era) : blk.allowedEras;
  const matchingCivs = civs.filter(
    (c) => blk.allowedCultures === 'all' || blk.allowedCultures.includes(c.cultureGroup),
  );
  const matchingOccs = occs.filter(
    (o) =>
      o.allowedEras.some((e) => matchingEras.includes(e)) &&
      (blk.allowedCultures === 'all' ||
        o.allowedCultures === 'all' ||
        o.allowedCultures.some((c) => blk.allowedCultures.includes(c))),
  );
  const maxEra = Math.max(0, ...matchingEras.map((e) => Array.from(e).length));
  const maxCiv = Math.max(0, ...matchingCivs.map((c) => Array.from(c.civilization).length));
  const occCandidates = matchingOccs.length > 0 ? matchingOccs : occs;
  const maxOcc = Math.max(0, ...occCandidates.map((o) => Array.from(o.name).length));

  const expanded = blk.text
    .replace(/\{era\}/g, 'X'.repeat(maxEra))
    .replace(/\{civilization\}/g, 'X'.repeat(maxCiv))
    .replace(/\{occupation\}/g, 'X'.repeat(maxOcc));
  return Array.from(expanded).length;
}

describe('V1.3 ordinary pool flat names & <=48-char story-blocks verification', () => {
  const eras = readOrdinaryJson<OrdinaryEraConfig[]>('eras.json');
  const civilizations = readOrdinaryJson<OrdinaryCivilizationConfig[]>('civilizations.json');
  const occupations = readOrdinaryJson<OrdinaryOccupationConfig[]>('occupations.json');
  const storyBlocks = readOrdinaryJson<StoryBlocksPool>('story-blocks.json');
  const talents = readOrdinaryJson<OrdinaryTalentEntry[]>('talents.json');
  const pool: OrdinaryPoolBundle = { eras, civilizations, occupations, storyBlocks, talents };

  it('uses flattened surnames / maleGiven / femaleGiven per civilization without ancient/modern split', () => {
    expect(civilizations.length).toBeGreaterThanOrEqual(13);
    for (const civ of civilizations) {
      expect(Array.isArray(civ.names.surnames)).toBe(true);
      expect(Array.isArray(civ.names.maleGiven)).toBe(true);
      expect(Array.isArray(civ.names.femaleGiven)).toBe(true);
      expect(civ.names.surnames.length).toBeGreaterThan(0);
      expect(civ.names.maleGiven.length).toBeGreaterThan(0);
      expect(civ.names.femaleGiven.length).toBeGreaterThan(0);
      expect('ancient' in (civ.names as unknown as Record<string, unknown>)).toBe(false);
      expect('modern' in (civ.names as unknown as Record<string, unknown>)).toBe(false);
    }
  });

  it('exhaustively guarantees opening<=12, event<=22, closing<=14, and worst-case sum<=48', () => {
    let maxOp = 0;
    let maxEv = 0;
    let maxCl = 0;

    for (const op of storyBlocks.openings) {
      const len = computeWorstCaseLength(op, eras, civilizations, occupations);
      expect(len, `opening ${op.id}: ${op.text}`).toBeLessThanOrEqual(12);
      if (len > maxOp) maxOp = len;
    }

    for (const ev of storyBlocks.events) {
      const len = computeWorstCaseLength(ev, eras, civilizations, occupations);
      expect(len, `event ${ev.id}: ${ev.text}`).toBeLessThanOrEqual(22);
      if (len > maxEv) maxEv = len;
    }

    for (const cl of storyBlocks.closings) {
      const len = computeWorstCaseLength(cl, eras, civilizations, occupations);
      expect(len, `closing ${cl.id}: ${cl.text}`).toBeLessThanOrEqual(14);
      if (len > maxCl) maxCl = len;
    }

    expect(maxOp + maxEv + maxCl).toBeLessThanOrEqual(48);
  });

  it('generates 10,000 ordinary cards with <=48-char bios, valid names, and zero placeholders', () => {
    const rng = createSeededRng(20261213);
    const rarities: readonly OrdinaryRarity[] = ['D', 'C', 'B', 'A'];
    for (let i = 0; i < 10_000; i += 1) {
      const rarity = rarities[i % rarities.length]!;
      const card = generateOrdinaryCard(rarity, { rng, pool, now: 1_790_000_000_000 + i });
      expect(card.name.length).toBeGreaterThan(0);
      expect(card.name).not.toContain('undefined');
      expect(card.originalName.length).toBeGreaterThan(0);
      expect(card.originalName).not.toContain('undefined');
      expect(card.shortBio).not.toContain('undefined');
      expect(card.shortBio).not.toMatch(/\{(?:era|civilization|occupation)\}/);
      expect(Array.from(card.shortBio).length).toBeLessThanOrEqual(48);
    }
  }, 15000);
});
