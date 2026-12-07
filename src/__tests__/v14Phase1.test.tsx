import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HumanCardView } from '../components/card/HumanCardView';
import { WoodcutPortrait } from '../components/card/WoodcutPortrait';
import { computeSpecialCollectionProgress } from '../engine/collectionStats';
import { drawSingleCard } from '../engine/gacha';
import { generateOrdinaryCard } from '../engine/ordinaryGenerator';
import {
  createAuthService,
  createDefaultPlayerSave,
  createGuestSession,
  KeyValueDriver,
  resetMemoryFallbackStorage,
} from '../services/authService';
import { loadOrdinaryPoolBundle } from '../services/ordinaryLoader';
import { rollRandomSpecialAge } from '../services/specialAge';
import {
  buildSpecialLibraryIndex,
  loadSpecialLibraryIfChanged,
  specialCardToHumanCard,
} from '../services/specialLoader';
import { useGameStore } from '../store/useGameStore';
import { KnownCultureGroup, OrdinaryPoolBundle } from '../types/ordinaryPool';
import { SpecialCardRuntime, SpecialCardsManifest } from '../types/specialCard';

function readJson<T>(relPath: string): T {
  return JSON.parse(readFileSync(resolve(process.cwd(), relPath), 'utf8')) as T;
}

function createSpyKvDriver() {
  const store = new Map<string, unknown>();
  const setCalls: string[] = [];
  const driver: KeyValueDriver = {
    async get<T>(key: string) {
      return store.get(key) as T | undefined;
    },
    async set<T>(key: string, value: T) {
      setCalls.push(key);
      store.set(key, structuredClone(value));
    },
    async del(key: string) {
      store.delete(key);
    },
  };
  return { store, setCalls, driver };
}

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('V1.4 Phase 1: special shard loader, 0-age snapshot, external ordinary pools, and V2 hot/cold saves', () => {
  it('loads manifest + shards incrementally and excludes drawable=false cards from pools and collection stats', async () => {
    const realManifest = readJson<SpecialCardsManifest>('public/data/special/manifest.json');
    const cardsS = readJson<SpecialCardRuntime[]>('public/data/special/cards-S.json');
    const cardsF = readJson<SpecialCardRuntime[]>('public/data/special/cards-F.json');
    expect(cardsS.length).toBeGreaterThan(0);
    expect(cardsF.length).toBeGreaterThan(0);

    const fetchedUrls: string[] = [];
    let currentManifest: SpecialCardsManifest = structuredClone(realManifest);
    let currentS = structuredClone(cardsS);
    const currentF = structuredClone(cardsF);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url.includes('data/special/manifest.json')) {
          return new Response(JSON.stringify(currentManifest), { status: 200 });
        }
        if (url.includes('data/special/cards-S.json')) {
          return new Response(JSON.stringify(currentS), { status: 200 });
        }
        if (url.includes('data/special/cards-F.json')) {
          return new Response(JSON.stringify(currentF), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      }),
    );

    const first = await loadSpecialLibraryIfChanged(null, { useIdbCache: false });
    expect(first.changed).toBe(true);
    expect(first.index.cards.length).toBe(cardsS.length + cardsF.length);

    fetchedUrls.length = 0;
    const second = await loadSpecialLibraryIfChanged(first.index, { useIdbCache: false });
    expect(second.changed).toBe(false);
    expect(fetchedUrls.length).toBe(1);
    expect(fetchedUrls[0]).toContain('manifest.json');

    // Only update S shard hash -> only S shard should be re-fetched, F shard reused
    const retiredCard: SpecialCardRuntime = {
      ...cardsS[0]!,
      id: 'retired-s-test',
      name: '已绝版测试卡',
      drawable: false,
    };
    currentS = [...cardsS, retiredCard];
    currentManifest = {
      ...realManifest,
      version: 'next-ver-2',
      shards: {
        ...realManifest.shards,
        S: {
          ...realManifest.shards.S,
          hash: 's-hash-2',
          total: currentS.length,
          drawable: cardsS.filter((c) => c.drawable !== false).length,
        },
      },
      drawableCounts: {
        ...realManifest.drawableCounts,
      },
    };

    fetchedUrls.length = 0;
    const third = await loadSpecialLibraryIfChanged(second.index, { useIdbCache: false });
    expect(third.changed).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('cards-S.json'))).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('cards-F.json'))).toBe(false);

    // drawable: false must be ignored in pull pool AND collection denominator/numerator
    const smallIndex = buildSpecialLibraryIndex(
      [cardsS[0]!, retiredCard, cardsF[0]!],
      {
        ...realManifest,
        drawableCounts: { S: 1, A: 0, B: 0, C: 0, D: 0, F: 1, total: 2 },
      },
    );
    const statsWithRetiredOwned = computeSpecialCollectionProgress(
      smallIndex.cards,
      [cardsS[0]!.id, retiredCard.id],
      smallIndex.manifest,
    );
    expect(statsWithRetiredOwned.totalSpecial).toBe(2);
    expect(statsWithRetiredOwned.unlockedSpecial).toBe(1);

    for (let i = 0; i < 20; i += 1) {
      const pull = drawSingleCard({
        packTier: 'prismatic',
        level: 100,
        pityCounter: 999,
        specialCards: [retiredCard, cardsS[0]!],
      });
      if (pull.card.rarity === 'S') {
        expect(pull.card.templateId).not.toBe(retiredCard.id);
      }
    }
  });

  it('supports 0-age special snapshots, skips year 0 across BCE/CE, and freezes age snapshot across template updates', () => {
    const zeroRoll = rollRandomSpecialAge(-20, 10, { rng: () => 0 });
    expect(zeroRoll.age).toBe(0);
    expect(zeroRoll.ageDisplay).toBe('0岁');
    expect(zeroRoll.birthDate).toBe('公元前20年');
    expect(zeroRoll.deathDate).toBe('10年');

    const crossZeroAtBirthYear = rollRandomSpecialAge(-5, 20, { rng: () => 0.25 });
    expect(crossZeroAtBirthYear.age).toBeGreaterThanOrEqual(0);
    expect(crossZeroAtBirthYear.birthDate).not.toBe('0年');

    const baseTpl = readJson<SpecialCardRuntime[]>('public/data/special/cards-S.json')[0]!;
    const card = specialCardToHumanCard(baseTpl, {
      serialNumber: '000000000042',
      uid: 'owned-age-freeze',
      rng: () => 0,
    });
    expect(card.snapshotAge).toBe(0);
    expect(card.ageDisplay).toBe('0岁');

    const updatedTpl: SpecialCardRuntime = {
      ...baseTpl,
      name: '模板热更名字',
      shortBio: '模板热更简介',
    };
    const nextIndex = buildSpecialLibraryIndex([updatedTpl]);
    useGameStore.setState({ collection: [card], hydrated: true });
    useGameStore.getState().setSpecialLibrary(nextIndex);

    const synced = useGameStore.getState().collection[0]!;
    expect(synced.name).toBe('模板热更名字');
    expect(synced.snapshotAge).toBe(0);
    expect(synced.ageDisplay).toBe('0岁');
  });

  it('renders 6 culture-group WoodcutPortraits under 20 SVG shapes, distinguishes grid thumbs vs full portraits, and keeps A-tier peak stats 96..100', async () => {
    const manifest = readJson<OrdinaryPoolBundle['manifest']>('public/data/ordinary/manifest.json')!;
    const fetched: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        fetched.push(url);
        if (url.includes('data/ordinary/manifest.json')) {
          return new Response(JSON.stringify(manifest), { status: 200 });
        }
        const match = url.match(/data\/ordinary\/[^?]+/);
        const rel = match ? `public/${match[0]}` : 'public/data/ordinary/eras.json';
        return new Response(readFileSync(resolve(process.cwd(), rel), 'utf8'), { status: 200 });
      }),
    );

    const loaded = await loadOrdinaryPoolBundle(null, { useIdbCache: false });
    expect(loaded.changed).toBe(true);
    expect(loaded.pool.civilizations.length).toBeGreaterThanOrEqual(12);

    const second = await loadOrdinaryPoolBundle(loaded.pool, { useIdbCache: false });
    expect(second.changed).toBe(false);

    const cultures: KnownCultureGroup[] = [
      'east-asia',
      'mediterranean-classical',
      'europe',
      'middle-east',
      'south-asia',
      'americas',
    ];
    for (const cultureGroup of cultures) {
      const { container, unmount } = render(
        <WoodcutPortrait seed={12345} gender="女" era="古代" cultureGroup={cultureGroup} />,
      );
      const shapes = container.querySelectorAll('svg path, svg circle, svg rect, svg ellipse, svg line, svg polygon');
      expect(shapes.length).toBeGreaterThan(3);
      expect(shapes.length).toBeLessThan(20);
      unmount();
    }

    const sTpl = readJson<SpecialCardRuntime[]>('public/data/special/cards-S.json')[0]!;
    const sCard = specialCardToHumanCard(sTpl, { serialNumber: '000000000001' });

    const gridView = render(<HumanCardView card={sCard} variant="grid" enableTilt={false} />);
    const gridImg = gridView.container.querySelector('img');
    expect(gridImg).toHaveAttribute('loading', 'lazy');
    expect(gridImg).toHaveAttribute('decoding', 'async');
    expect(gridImg?.getAttribute('src')).toContain('assets/special/thumbs/');
    gridView.unmount();

    const fullView = render(<HumanCardView card={sCard} variant="full" enableTilt={false} />);
    const fullImg = fullView.container.querySelector('img');
    expect(fullImg?.getAttribute('src')).toContain('assets/special/full/');
    fullView.unmount();

    for (let i = 0; i < 40; i += 1) {
      const aCard = generateOrdinaryCard('A');
      const maxStat = Math.max(...Object.values(aCard.stats));
      expect(maxStat).toBeGreaterThanOrEqual(96);
      expect(aCard.totalScore).toBeGreaterThanOrEqual(85);
      expect(aCard.totalScore).toBeLessThanOrEqual(95);
    }
  });

  it('splits V2 meta vs collection writes, stores lightweight special refs, and migrates V1 saves losslessly while keeping legacy key', async () => {
    const { store, setCalls, driver } = createSpyKvDriver();
    const svc = createAuthService(driver);

    const sTpl = readJson<SpecialCardRuntime[]>('public/data/special/cards-S.json')[0]!;
    const ownedS = specialCardToHumanCard(sTpl, {
      serialNumber: '000000000099',
      uid: 'v1-s-uid',
      rng: () => 0,
    });
    const ordD = generateOrdinaryCard('D');

    // Legacy V1 save under guest slot
    await driver.set('hc:v1:save:guest', {
      version: 1,
      level: 8,
      currentXp: 15,
      gold: 640,
      pityCounter: 321,
      packInventory: { white: 2, green: 1, blue: 0, purple: 0, pink: 0, orange: 0, prismatic: 0 },
      collection: [ownedS, ordD],
      discoveredSpecialIds: [sTpl.id],
      updatedAt: 1700000000000,
    });

    const loaded = await svc.loadInitialSessionAndSave();
    expect(loaded.saveState.pityNewSCounter).toBe(321);
    expect(loaded.saveState.specialDupStreak).toBe(0);
    // Legacy V1 key preserved as fallback
    expect(store.has('hc:v1:save:guest')).toBe(true);
    expect(store.has('hc:v2:meta:guest')).toBe(true);
    expect(store.has('hc:v2:collection:guest')).toBe(true);

    // Collection stores lightweight ref without heavy stats/shortBio
    const storedCol = store.get('hc:v2:collection:guest') as { items: Array<Record<string, unknown>> };
    const sRef = storedCol.items.find((x) => x.uid === 'v1-s-uid')!;
    expect(sRef.isCelebrity).toBe(true);
    expect(sRef.templateId).toBe(sTpl.id);
    expect('stats' in sRef).toBe(false);
    expect('shortBio' in sRef).toBe(false);

    // Hot/cold split: meta-only update must NEVER write hc:v2:collection:*
    setCalls.length = 0;
    const baseSave = createDefaultPlayerSave(2000);
    await svc.saveMetaState!(createGuestSession(), {
      version: 2,
      level: baseSave.level,
      currentXp: baseSave.currentXp,
      gold: 999,
      pityNewSCounter: 12,
      specialDupStreak: 1,
      packInventory: baseSave.packInventory,
      shop: baseSave.shop,
      activePull: null,
      legendaryQueue: [],
      discoveredSpecialIds: [],
      updatedAt: 2000,
    });
    expect(setCalls).toEqual(['hc:v2:meta:guest']);
  });
});
