import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HumanCardView } from '../components/card/HumanCardView';
import { OrdinaryRarity } from '../types/ordinaryPool';
import { decodeGiftCard, encodeGiftCard, GiftCodeError } from '../engine/giftCodec';
import { generateOrdinaryCard } from '../engine/ordinaryGenerator';
import { specialCardToHumanCard } from '../services/specialLoader';
import { HumanCard } from '../types/card';
import { SpecialCardRuntime } from '../types/specialCard';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

afterEach(() => {
  cleanup();
});

describe('ordinaryGenerator invariants and HumanCardView lifespan format', () => {
  it('generates 1,000 ordinary cards across D/C/B/A with valid stats, 1~6 talents, 12-digit serials, and strict rarity score tiers', () => {
    const rng = createSeededRng(100001);
    const usedSerials = new Set<string>();
    const start = performance.now();
    const rarities: readonly OrdinaryRarity[] = ['D', 'C', 'B', 'A'];
    const scoreTotals: Record<OrdinaryRarity, number> = { D: 0, C: 0, B: 0, A: 0 };
    const cards: HumanCard[] = [];

    for (let i = 0; i < 1000; i += 1) {
      const rarity = rarities[i % rarities.length]!;
      const card = generateOrdinaryCard(rarity, { rng, usedSerials, now: 1764790000000 + i });
      cards.push(card);
      scoreTotals[rarity] += card.totalScore;
    }

    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(1000);
    expect(usedSerials.size).toBe(1000);

    for (let i = 0; i < cards.length; i += 1) {
      const rarity = rarities[i % rarities.length]!;
      const card = cards[i]!;

      expect(card.isCelebrity).toBe(false);
      expect(card.rarity).toBe(rarity);
      expect(card.serialNumber).toMatch(/^\d{12}$/);
      const serialNum = Number(card.serialNumber);
      expect(serialNum).toBeGreaterThanOrEqual(1);
      expect(serialNum).toBeLessThanOrEqual(100_000_000_000);

      expect(card.talents.length).toBeGreaterThanOrEqual(1);
      expect(card.talents.length).toBeLessThanOrEqual(6);
      expect(new Set(card.talents.map((t) => t.name)).size).toBe(card.talents.length);

      for (const value of Object.values(card.stats)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }

      if (card.deathDate === null) {
        expect(card.remainingLifespan).toBeUndefined();
      } else {
        expect(card.remainingLifespan).toMatch(/^剩余\d+年$/);
      }
    }

    expect(scoreTotals.D / 250).toBeLessThan(scoreTotals.C / 250);
    expect(scoreTotals.C / 250).toBeLessThan(scoreTotals.B / 250);
    expect(scoreTotals.B / 250).toBeLessThan(scoreTotals.A / 250);
  });

  it('renders exact 2-segment lifespan for living ordinary cards and 3-segment for deceased ordinary cards in HumanCardView', () => {
    const rng = createSeededRng(4242);
    let livingCard: HumanCard | null = null;
    let deceasedCard: HumanCard | null = null;

    for (let i = 0; i < 300 && (!livingCard || !deceasedCard); i += 1) {
      const card = generateOrdinaryCard((['D', 'C', 'B', 'A'] as const)[i % 4]!, { rng });
      if (card.deathDate === null && !livingCard) livingCard = card;
      if (card.deathDate !== null && !deceasedCard) deceasedCard = card;
    }

    expect(livingCard).not.toBeNull();
    expect(deceasedCard).not.toBeNull();

    const { rerender } = render(<HumanCardView card={livingCard!} enableTilt={false} />);
    const livingText = screen.getByTestId('card-lifespan-line').textContent ?? '';
    expect(livingText.split(' | ')).toHaveLength(2);
    expect(livingText).toBe(`${livingCard!.birthDate} | ${livingCard!.ageDisplay}`);
    expect(livingText).not.toContain('~');
    expect(livingText).not.toContain('剩余');

    rerender(<HumanCardView card={deceasedCard!} enableTilt={false} />);
    const deceasedText = screen.getByTestId('card-lifespan-line').textContent ?? '';
    expect(deceasedText.split(' | ')).toHaveLength(3);
    expect(deceasedText).toBe(
      `${deceasedCard!.birthDate} ~ ${deceasedCard!.deathDate} | ${deceasedCard!.ageDisplay} | ${deceasedCard!.remainingLifespan}`,
    );
  });
});

describe('giftCodec compact encoding & tamper detection', () => {
  it('round-trips both ordinary cards and S/F celebrity cards losslessly', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/data/special/manifest.json'), 'utf-8'),
    ) as { chunks?: { S?: Array<{ path: string }>; F?: Array<{ path: string }> }; shards: { S: { path: string }; F: { path: string } } };
    const sTemplates = (manifest.chunks?.S ?? [manifest.shards.S]).flatMap(
      (entry) =>
        JSON.parse(readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8')) as SpecialCardRuntime[],
    );
    const fTemplates = (manifest.chunks?.F ?? [manifest.shards.F]).flatMap(
      (entry) =>
        JSON.parse(readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8')) as SpecialCardRuntime[],
    );

    const sCard = specialCardToHumanCard(sTemplates[0]!, { serialNumber: '100000000000', uid: 'orig-s' });
    const fCard = specialCardToHumanCard(fTemplates[0]!, { serialNumber: '000000000001', uid: 'orig-f' });
    const ordLiving = generateOrdinaryCard('A', { rng: createSeededRng(99) });
    const ordDeceased = generateOrdinaryCard('B', { rng: createSeededRng(1234) });

    for (const card of [sCard, fCard, ordLiving, ordDeceased]) {
      const code = encodeGiftCard(card);
      expect(code.startsWith('HC1:')).toBe(true);

      const decoded = decodeGiftCard(code, { uid: `recv-${card.uid}`, now: 1764799999000 });
      expect(decoded.uid).toBe(`recv-${card.uid}`);
      expect(decoded.serialNumber).toBe(card.serialNumber);
      expect(decoded.rarity).toBe(card.rarity);
      expect(decoded.isCelebrity).toBe(card.isCelebrity);
      expect(decoded.templateId).toBe(card.templateId);
      expect(decoded.name).toBe(card.name);
      expect(decoded.originalName).toBe(card.originalName);
      expect(decoded.birthDate).toBe(card.birthDate);
      expect(decoded.deathDate).toBe(card.deathDate);
      expect(decoded.ageDisplay).toBe(card.ageDisplay);
      expect(decoded.remainingLifespan).toBe(card.remainingLifespan);
      expect(decoded.stats).toEqual(card.stats);
      expect(decoded.talents).toEqual(card.talents);
      expect(decoded.totalScore).toBe(card.totalScore);
      expect(decoded.xpValue).toBe(card.xpValue);
      expect(decoded.goldValue).toBe(card.goldValue);
      expect(decoded.domainName).toBe(card.domainName);
      expect(decoded.domainRank).toBe(card.domainRank);
    }
  });

  it('rejects malformed or tampered gift codes with GiftCodeError', () => {
    const card = generateOrdinaryCard('C', { rng: createSeededRng(555) });
    const valid = encodeGiftCard(card);

    expect(() => decodeGiftCard('BAD:123.456')).toThrow(GiftCodeError);
    expect(() => decodeGiftCard('HC1:missingdot')).toThrow(GiftCodeError);

    // Flip last hex digit of checksum
    const tamperedChecksum = valid.slice(0, -1) + (valid.endsWith('0') ? '1' : '0');
    expect(() => decodeGiftCard(tamperedChecksum)).toThrow(GiftCodeError);

    // Tamper payload character
    const [prefixBody, checksum] = valid.split('.');
    const tamperedBody = `${prefixBody!.slice(0, -1)}${prefixBody!.endsWith('A') ? 'B' : 'A'}.${checksum}`;
    expect(() => decodeGiftCard(tamperedBody)).toThrow(GiftCodeError);
  });
});
