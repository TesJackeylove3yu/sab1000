import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { CardSpotlight } from '../components/card/CardSpotlight';
import { CardThumbnail } from '../components/card/CardThumbnail';
import { buildPhase0PreviewCards } from '../data/previewCards';
import { resetMemoryFallbackStorage } from '../services/authService';
import { validateSpecialCardRuntime } from '../services/specialCardSchema';
import { buildSpecialRegistry, resolveRegistryEntry } from '../services/specialRegistry';
import { useGameStore } from '../store/useGameStore';
import { HumanCard } from '../types/card';
import { SpecialCardRuntime } from '../types/specialCard';

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('PERF Phase 4: specialRegistry, CardThumbnail/CardSpotlight split, and VirtualizedCardGrid', () => {
  it('builds data-driven specialRegistry with fxPreset/series/assetKey and validates schema extensions', () => {
    const sampleRuntime: SpecialCardRuntime = {
      id: 'custom-star',
      rarity: 'S',
      name: '定制星辰',
      originalName: 'Custom Star',
      gender: '女',
      era: '现代',
      civilization: '全球',
      occupation: '科学家',
      shortBio: '以数据配置驱动特效与立绘的扩展卡',
      domainName: '天文学',
      domainRank: 2,
      birthYear: 1980,
      deathYear: null,
      stats: { physique: 70, intellect: 99, appearance: 80, wealth: 75, fame: 92, luck: 85 },
      talents: [{ name: '观测先驱', grade: 'S' }],
      totalScore: 95,
      drawable: true,
      addedVersion: '1.5.0',
      legacyIds: ['old-custom-star'],
      series: 'cosmos',
      fxPreset: 'gold-ember',
      themeVariant: 'celestial',
      portraitMode: 'webp',
      assetKey: 'custom-star-art',
    };

    expect(validateSpecialCardRuntime(sampleRuntime)).toEqual([]);
    expect(
      validateSpecialCardRuntime({ ...sampleRuntime, fxPreset: 'unknown-fx' }).some(
        (i) => i.field === 'fxPreset',
      ),
    ).toBe(true);

    const registry = buildSpecialRegistry([sampleRuntime]);
    expect(registry.bySeries.get('cosmos')).toHaveLength(1);
    const resolved = resolveRegistryEntry(registry, 'old-custom-star');
    expect(resolved?.card.id).toBe('custom-star');
    expect(resolved?.fxPreset).toBe('gold-ember');
    expect(resolved?.assetKey).toBe('custom-star-art');
  });

  it('keeps CardThumbnail visually consistent with CardSpotlight while avoiding pre-mounted portrait SVGs', () => {
    const samples = buildPhase0PreviewCards();
    const sCard = samples.find((c) => c.rarity === 'S')!;
    const dCard = samples.find((c) => c.rarity === 'D')!;

    // Special thumbnail: only thumb img mounted, NO pre-mounted CelebrityPortrait SVG until onError;
    // still shows full 6 talents + non-interactive 6-axis radar chart to match CardSpotlight
    const sThumb = render(<CardThumbnail card={sCard} />);
    const sImg = sThumb.container.querySelector('img');
    expect(sImg).not.toBeNull();
    expect(sImg).toHaveAttribute('loading', 'lazy');
    expect(sImg).toHaveAttribute('decoding', 'async');
    expect(sImg?.getAttribute('src')).toContain('assets/special/thumbs/');
    expect(sThumb.queryByTestId('celebrity-portrait-svg')).not.toBeInTheDocument();
    expect(sThumb.getByTestId('card-talents-list').children).toHaveLength(6);
    expect(sThumb.getByTestId('radar-chart-box')).toBeInTheDocument();
    expect(sThumb.queryByTestId('radar-chart-trigger')).not.toBeInTheDocument();

    fireEvent.error(sImg!);
    expect(sThumb.getByTestId('celebrity-portrait-svg')).toBeInTheDocument();
    sThumb.unmount();

    // Ordinary thumbnail: cached data:image/svg+xml portrait img + full talents + non-interactive 6-axis radar chart
    const dThumb = render(<CardThumbnail card={dCard} />);
    expect(dThumb.getByTestId('card-talents-list').children).toHaveLength(
      Math.min(6, dCard.talents.length),
    );
    expect(dThumb.getByTestId('radar-chart-box')).toBeInTheDocument();
    expect(dThumb.queryByTestId('radar-chart-trigger')).not.toBeInTheDocument();
    const dImg = dThumb.getByTestId('ordinary-thumb-portrait');
    expect(dImg).toHaveAttribute('decoding', 'async');
    expect(dImg.getAttribute('src')).toContain('data:image/svg+xml');
    dThumb.unmount();
  });

  it('renders thumb placeholder behind full/*.webp in CardSpotlight to avoid flash and removes it after load', () => {
    const sCard = buildPhase0PreviewCards().find((c) => c.rarity === 'S')!;
    const view = render(<CardSpotlight card={sCard} enableTilt={false} />);

    const imgs = view.container.querySelectorAll('img');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]?.getAttribute('src')).toContain('assets/special/full/');
    expect(imgs[0]).toHaveAttribute('decoding', 'async');
    expect(imgs[1]?.getAttribute('src')).toContain('assets/special/thumbs/');
    expect(imgs[1]).toHaveAttribute('aria-hidden', 'true');

    fireEvent.load(imgs[0]!);
    expect(view.container.querySelectorAll('img')).toHaveLength(1);
  });

  it('virtualizes 1,000 collection cards in ProfileView to a constant small DOM window', () => {
    const dTpl = buildPhase0PreviewCards().find((c) => c.rarity === 'D')!;
    const bulk: HumanCard[] = Array.from({ length: 1000 }, (_, i) => ({
      ...dTpl,
      uid: `virt-${i}`,
      name: `测试居民${i}`,
      serialNumber: String(i + 1).padStart(12, '0'),
      obtainedAt: 1764790000000 + i,
    }));

    useGameStore.setState({
      hydrated: true,
      collection: bulk,
    });

    render(<App />);
    fireEvent.click(screen.getByTestId('nav-tab-profile'));

    const outer = screen.getByTestId('collection-grid-virtual-outer');
    expect(outer).toHaveAttribute('data-virtual-total-count', '1000');

    const grid = screen.getByTestId('collection-grid');
    expect(grid.children.length).toBeGreaterThan(0);
    expect(grid.children.length).toBeLessThanOrEqual(36);
  });
});
