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

function readRarityChunks(manifest: SpecialCardsManifest, rarity: 'S' | 'F'): SpecialCardRuntime[] {
  const entries = manifest.chunks?.[rarity] ?? [manifest.shards[rarity]];
  return entries.flatMap((entry) => readJson<SpecialCardRuntime[]>(`public/${entry.path}`));
}

describe('V1.4 Phase 1: special shard loader, 0-age snapshot, external ordinary pools, and V3 chunked incremental saves', () => {
  it('loads manifest + shards incrementally and excludes drawable=false cards from pools and collection stats', async () => {
    const realManifest = readJson<SpecialCardsManifest>('public/data/special/manifest.json');
    const cardsS = readRarityChunks(realManifest, 'S');
    const cardsF = readRarityChunks(realManifest, 'F');
    expect(cardsS.length).toBeGreaterThan(0);
    expect(cardsF.length).toBeGreaterThan(0);

    const fetchedUrls: string[] = [];
    let currentManifest: SpecialCardsManifest = structuredClone(realManifest);
    const sFirstPath = realManifest.chunks?.S?.[0]?.path ?? realManifest.shards.S.path;
    const fFirstPath = realManifest.chunks?.F?.[0]?.path ?? realManifest.shards.F.path;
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
        if (url.includes(sFirstPath)) {
          return new Response(JSON.stringify(currentS), { status: 200 });
        }
        if (url.includes(fFirstPath)) {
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

    // Only update S chunk -> only S chunk should be re-fetched, F chunk reused
    const retiredCard: SpecialCardRuntime = {
      ...cardsS[0]!,
      id: 'retired-s-test',
      name: '已绝版测试卡',
      drawable: false,
    };
    currentS = [...cardsS, retiredCard];
    const nextSChunks = currentManifest.chunks?.S
      ? currentManifest.chunks.S.map((chunk, idx) =>
          idx === 0
            ? {
                ...chunk,
                hash: 's-hash-2',
                total: currentS.length,
                drawable: cardsS.filter((c) => c.drawable !== false).length,
              }
            : chunk,
        )
      : undefined;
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
      ...(nextSChunks && currentManifest.chunks
        ? {
            chunks: {
              ...currentManifest.chunks,
              S: nextSChunks,
            },
          }
        : {}),
      drawableCounts: {
        ...realManifest.drawableCounts,
      },
    };

    fetchedUrls.length = 0;
    const third = await loadSpecialLibraryIfChanged(second.index, { useIdbCache: false });
    expect(third.changed).toBe(true);
    expect(fetchedUrls.some((u) => u.includes(sFirstPath))).toBe(true);
    expect(fetchedUrls.some((u) => u.includes(fFirstPath))).toBe(false);

    // 验证多片定容分片场景：S 共有 2 片，仅第 2 片哈希变动时只重新请求第 2 片
    const chunk0Cards = cardsS.slice(0, 2);
    const chunk1Cards = [cardsS[2]!];
    const twoChunkManifest: SpecialCardsManifest = {
      ...realManifest,
      version: 'two-chunk-v1',
      schemaVersion: 2,
      chunkSize: 2,
      chunks: {
        S: [
          { id: 'S-000', path: 'data/special/cards-S-000.json', hash: 'h0', total: 2, drawable: 2 },
          { id: 'S-001', path: 'data/special/cards-S-001.json', hash: 'h1', total: 1, drawable: 1 },
        ],
        A: [],
        B: [],
        C: [],
        D: [],
        F: [],
      },
      shards: {
        ...realManifest.shards,
        S: { path: 'data/special/cards-S-000.json', hash: 'sum1', total: 3, drawable: 3 },
      },
    };
    let activeChunkManifest = structuredClone(twoChunkManifest);
    let activeChunk1 = [...chunk1Cards];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url.includes('data/special/manifest.json')) {
          return new Response(JSON.stringify(activeChunkManifest), { status: 200 });
        }
        if (url.includes('cards-S-000.json')) {
          return new Response(JSON.stringify(chunk0Cards), { status: 200 });
        }
        if (url.includes('cards-S-001.json')) {
          return new Response(JSON.stringify(activeChunk1), { status: 200 });
        }
        return new Response('[]', { status: 200 });
      }),
    );

    const chunkedInit = await loadSpecialLibraryIfChanged(null, { useIdbCache: false });
    expect(chunkedInit.index.cardsByRarity.S).toHaveLength(3);

    activeChunk1 = [cardsS[2]!, cardsS[3]!];
    activeChunkManifest = {
      ...twoChunkManifest,
      version: 'two-chunk-v2',
      chunks: {
        ...twoChunkManifest.chunks!,
        S: [
          twoChunkManifest.chunks!.S[0]!,
          { id: 'S-001', path: 'data/special/cards-S-001.json', hash: 'h1-next', total: 2, drawable: 2 },
        ],
      },
    };
    fetchedUrls.length = 0;
    const chunkedDelta = await loadSpecialLibraryIfChanged(chunkedInit.index, { useIdbCache: false });
    expect(chunkedDelta.changed).toBe(true);
    expect(chunkedDelta.index.cardsByRarity.S).toHaveLength(4);
    expect(fetchedUrls.some((u) => u.includes('cards-S-000.json'))).toBe(false);
    expect(fetchedUrls.some((u) => u.includes('cards-S-001.json'))).toBe(true);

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

    const realManifest = readJson<SpecialCardsManifest>('public/data/special/manifest.json');
    const baseTpl = readRarityChunks(realManifest, 'S')[0]!;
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

    const realManifest = readJson<SpecialCardsManifest>('public/data/special/manifest.json');
    const sTpl = readRarityChunks(realManifest, 'S')[0]!;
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

  it('splits V3 meta vs incremental chunked collection writes, stores lightweight special refs, and migrates V1/V2 saves losslessly', async () => {
    const { store, setCalls, driver } = createSpyKvDriver();
    const svc = createAuthService(driver);

    const realManifest = readJson<SpecialCardsManifest>('public/data/special/manifest.json');
    const sTpl = readRarityChunks(realManifest, 'S')[0]!;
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
    // Legacy V1 key preserved as fallback, migrated to V3 chunked storage
    expect(store.has('hc:v1:save:guest')).toBe(true);
    expect(store.has('hc:v3:meta:guest')).toBe(true);
    expect(store.has('hc:v3:col_manifest:guest')).toBe(true);
    expect(store.has('hc:v3:col_chunk:guest:c0000')).toBe(true);

    // Collection chunk stores lightweight ref without heavy stats/shortBio
    const storedChunk = store.get('hc:v3:col_chunk:guest:c0000') as { items: Array<Record<string, unknown>> };
    const sRef = storedChunk.items.find((x) => x.uid === 'v1-s-uid')!;
    expect(sRef.isCelebrity).toBe(true);
    expect(sRef.templateId).toBe(sTpl.id);
    expect('stats' in sRef).toBe(false);
    expect('shortBio' in sRef).toBe(false);

    // Hot/cold split: meta-only update must NEVER write collection manifest/chunks
    setCalls.length = 0;
    const baseSave = createDefaultPlayerSave(2000);
    await svc.saveMetaState!(createGuestSession(), {
      version: 3,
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
    expect(setCalls).toEqual(['hc:v3:meta:guest']);

    // Incremental chunked write: 130 cards -> 3 chunks (64 + 64 + 2); updating 1 card only rewrites 1 chunk + manifest
    const bulkItems = Array.from({ length: 130 }, (_, idx) => ({
      ...ordD,
      uid: `bulk-inc-${idx}`,
      serialNumber: String(idx + 1).padStart(12, '0'),
    }));
    await svc.saveCollectionIncremental!(createGuestSession(), bulkItems, { fullSync: true }, 3000);

    setCalls.length = 0;
    const updatedBulk = bulkItems.map((item, idx) =>
      idx === 129 ? { ...item, isLocked: true } : item,
    );
    await svc.saveCollectionIncremental!(
      createGuestSession(),
      updatedBulk,
      { addedOrUpdatedUids: ['bulk-inc-129'] },
      3100,
    );
    expect(setCalls).toContain('hc:v3:col_manifest:guest');
    expect(setCalls).toContain('hc:v3:col_chunk:guest:c0002');
    expect(setCalls).not.toContain('hc:v3:col_chunk:guest:c0000');
    expect(setCalls).not.toContain('hc:v3:col_chunk:guest:c0001');
  });
});
