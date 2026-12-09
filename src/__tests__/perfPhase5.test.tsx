import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { CardSpotlight } from '../components/card/CardSpotlight';
import { buildPhase0PreviewCards } from '../data/previewCards';
import { generateOrdinaryCard } from '../engine/ordinaryGenerator';
import {
  createAuthService,
  createDefaultPlayerSave,
  createGuestSession,
  KeyValueDriver,
  resetMemoryFallbackStorage,
} from '../services/authService';
import {
  buildSpecialPortraitAssetPath,
  resolveCardPortraitUrl,
  resolvePublicUrl,
  specialCardToHumanCard,
} from '../services/specialLoader';
import { validateSpecialCardRuntime, validateSpecialCardStrict } from '../services/specialCardSchema';
import { buildSpecialRegistry } from '../services/specialRegistry';
import { useGameStore } from '../store/useGameStore';
import { HumanCard } from '../types/card';
import { SpecialCardSource } from '../types/specialCard';

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  cleanup();
});

describe('PERF Phase 5: cold-start getMany batching, editor compat, subpath safety, and mobile UX edges', () => {
  it('loads 2,500 cards across 40 V3 chunks via batched getMany without duplicate manifest reads', async () => {
    const store = new Map<string, unknown>();
    const getCalls: string[] = [];
    const getManyCalls: string[][] = [];

    const driver: KeyValueDriver = {
      async get<T>(key: string) {
        getCalls.push(key);
        return store.get(key) as T | undefined;
      },
      async getMany<T>(keys: readonly string[]) {
        getManyCalls.push([...keys]);
        return keys.map((k) => store.get(k) as T | undefined);
      },
      async set<T>(key: string, value: T) {
        store.set(key, structuredClone(value));
      },
      async del(key: string) {
        store.delete(key);
      },
    };

    const svc = createAuthService(driver);
    const guest = createGuestSession();
    const baseSave = createDefaultPlayerSave();
    const templateCard = generateOrdinaryCard('D');
    const bulkCards: HumanCard[] = Array.from({ length: 2500 }, (_, i) => ({
      ...templateCard,
      uid: `bulk-v3-${i}`,
      name: `普通卡${i}`,
      serialNumber: String(i + 1).padStart(12, '0'),
      obtainedAt: 1764790000000 + i,
    }));

    await svc.saveCurrentState(guest, {
      ...baseSave,
      collection: bulkCards,
      storedCollection: bulkCards,
    });

    getCalls.length = 0;
    getManyCalls.length = 0;

    const loaded = await svc.loadInitialSessionAndSave();
    expect(loaded.saveState.collection).toHaveLength(2500);
    expect(loaded.saveState.collection[0]?.uid).toBe('bulk-v3-0');
    expect(loaded.saveState.collection[2499]?.uid).toBe('bulk-v3-2499');

    // Meta+manifest fetched in 1 batch, all 40 chunk keys fetched in 1 getMany call, zero chunk-by-chunk driver.get calls
    expect(getManyCalls).toHaveLength(2);
    expect(getManyCalls[0]).toEqual(['hc:v3:meta:guest', 'hc:v3:col_manifest:guest']);
    expect(getManyCalls[1]).toHaveLength(40);
    expect(getCalls.some((k) => k.startsWith('hc:v3:col_chunk:'))).toBe(false);
    expect(getCalls.some((k) => k === 'hc:v3:col_manifest:guest')).toBe(false);
  });

  it('remains 100% compatible with editor-exported special cards lacking Phase 4 optional fields', () => {
    const editorExportedCard: SpecialCardSource = {
      id: 'editor-legacy-hero',
      rarity: 'S',
      name: '编辑器导出测试',
      originalName: 'Editor Legacy Hero',
      gender: '男',
      era: '现代',
      civilization: '中国',
      occupation: '工程师',
      shortBio: '不含 Phase 4 新增可选字段的旧版编辑器导出卡',
      domainName: '工程学',
      domainRank: 1,
      birthYear: 1970,
      deathYear: null,
      stats: { physique: 70, intellect: 95, appearance: 70, wealth: 80, fame: 90, luck: 75 },
      talents: [{ name: '精准工程', grade: 'S' }],
      totalScore: 93,
      drawable: true,
      addedVersion: '1.4.0',
      editorTags: ['现代'],
    };

    expect(validateSpecialCardStrict(editorExportedCard)).toEqual([]);
    const { editorTags: _stripped, ...runtimeCard } = editorExportedCard;
    expect(validateSpecialCardRuntime(runtimeCard)).toEqual([]);

    const registry = buildSpecialRegistry([runtimeCard]);
    expect(registry.byId.get('editor-legacy-hero')?.fxPreset).toBe('prism-burst');
    const hydratedCard = specialCardToHumanCard(runtimeCard, { serialNumber: '000000000001' });
    expect(hydratedCard.portraitPath).toBe('assets/special/full/S/editor-legacy-hero.webp');
  });

  it('resolves data JSON and special portrait URLs safely under GitHub Pages /sab1000/ subpath', () => {
    vi.stubEnv('BASE_URL', './');
    const origHref = window.location.href;
    const origin = window.location.origin;

    for (const subPath of ['/sab1000/', '/sab1000']) {
      window.history.replaceState({}, '', subPath);
      expect(resolvePublicUrl('data/special/manifest.json', './')).toBe(
        `${origin}/sab1000/data/special/manifest.json`,
      );
      expect(resolvePublicUrl('data/ordinary/manifest.json', './')).toBe(
        `${origin}/sab1000/data/ordinary/manifest.json`,
      );
      expect(
        resolveCardPortraitUrl(
          {
            rarity: 'S',
            templateId: 'isaac-newton',
            portraitPath: buildSpecialPortraitAssetPath('S', 'isaac-newton', 'full'),
          },
          'thumbs',
        ),
      ).toContain(`${origin}/sab1000/assets/special/thumbs/S/isaac-newton.webp`);
    }

    window.history.replaceState({}, '', origHref);
  });

  it('resets CardSpotlight image state on card switch and resets ProfileView scrollTop on filter change', () => {
    const samples = buildPhase0PreviewCards();
    const sCard = samples.find((c) => c.rarity === 'S')!;
    const fCard = samples.find((c) => c.rarity === 'F')!;

    // 1. CardSpotlight resets portrait placeholder state when switching cards without unmounting
    const spotlight = render(<CardSpotlight card={sCard} enableTilt={false} />);
    const sImgs = spotlight.container.querySelectorAll('img');
    expect(sImgs).toHaveLength(2);
    fireEvent.load(sImgs[0]!);
    expect(spotlight.container.querySelectorAll('img')).toHaveLength(1);

    spotlight.rerender(<CardSpotlight card={fCard} enableTilt={false} />);
    const fImgs = spotlight.container.querySelectorAll('img');
    expect(fImgs).toHaveLength(2);
    expect(fImgs[0]?.getAttribute('src')).toContain('assets/special/full/F/');
    expect(fImgs[1]?.getAttribute('src')).toContain('assets/special/thumbs/F/');
    spotlight.unmount();

    // 2. ProfileView filter change resets virtual grid scrollTop to 0
    const dTpl = samples.find((c) => c.rarity === 'D')!;
    const bulk: HumanCard[] = Array.from({ length: 40 }, (_, i) => ({
      ...dTpl,
      uid: `scroll-reset-${i}`,
      name: `居民${i}`,
      serialNumber: String(i + 1).padStart(12, '0'),
      obtainedAt: 1764790000000 + i,
    }));
    useGameStore.setState({ hydrated: true, collection: [sCard, ...bulk] });

    render(<App />);
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    const scrollSection = screen.getByTestId('page-profile');
    scrollSection.scrollTop = 420;
    expect(scrollSection.scrollTop).toBe(420);

    fireEvent.click(screen.getByTestId('filter-special'));
    expect(scrollSection.scrollTop).toBe(0);
  });
});
