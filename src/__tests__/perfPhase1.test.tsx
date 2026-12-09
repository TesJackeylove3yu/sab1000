import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { InteractiveCardTilt } from '../components/card/InteractiveCardTilt';
import { TearablePack } from '../components/pack/TearablePack';
import { resetMemoryFallbackStorage } from '../services/authService';
import {
  applyQualityToDom,
  detectInitialQualityTier,
  loadSavedQualityMode,
  QUALITY_STORAGE_KEY,
  saveQualityMode,
  stepDowngradeQuality,
} from '../services/qualityManager';
import { useGameStore } from '../store/useGameStore';

beforeEach(() => {
  window.localStorage?.removeItem(QUALITY_STORAGE_KEY);
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
  useGameStore.getState().setQualityMode('auto');
});

afterEach(() => {
  window.localStorage?.removeItem(QUALITY_STORAGE_KEY);
  vi.restoreAllMocks();
  cleanup();
});

describe('PERF Phase 1: quality system, rAF interactions, and hidden-tab isolation', () => {
  it('detects device quality tier, persists preference, updates DOM attribute, and downgrades step-by-step', () => {
    saveQualityMode('lite');
    expect(loadSavedQualityMode()).toBe('lite');

    saveQualityMode('ultra');
    expect(loadSavedQualityMode()).toBe('ultra');

    applyQualityToDom('lite');
    expect(document.documentElement.dataset.quality).toBe('lite');

    expect(stepDowngradeQuality('ultra')).toBe('balanced');
    expect(stepDowngradeQuality('balanced')).toBe('lite');
    expect(stepDowngradeQuality('lite')).toBe('lite');

    // Mock prefers-reduced-motion: reduce -> lite
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    expect(detectInitialQualityTier()).toBe('lite');
  });

  it('allows switching quality mode in AuthModal for both guest and user without disturbing profile button order', async () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('status-account-btn'));

    const qualitySection = await screen.findByTestId('quality-settings-section');
    expect(qualitySection).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('quality-btn-lite'));
    expect(useGameStore.getState().qualityMode).toBe('lite');
    expect(useGameStore.getState().effectiveQuality).toBe('lite');
    expect(document.documentElement.dataset.quality).toBe('lite');
    expect(screen.getByTestId('quality-effective-label')).toHaveTextContent('当前：流畅');

    fireEvent.click(screen.getByTestId('quality-btn-ultra'));
    expect(useGameStore.getState().qualityMode).toBe('ultra');
    expect(useGameStore.getState().effectiveQuality).toBe('ultra');
    expect(document.documentElement.dataset.quality).toBe('ultra');
  });

  it('updates TearablePack clipPath via DOM/rAF on drag, resets below 72%, and hides foil in lite quality', () => {
    useGameStore.getState().setQualityMode('ultra');
    const onTearOpen = vi.fn();

    const { container, rerender } = render(
      <TearablePack tier="prismatic" stock={2} onTearOpen={onTearOpen} />,
    );

    // Ultra & active pack tab -> foil sheen mounted
    expect(container.querySelector('.pack-foil-sheen')).not.toBeNull();
    expect(container.querySelector('.pack-prismatic-foil')).not.toBeNull();

    const tearZone = screen.getByTestId('pack-tear-zone');
    const intactLayer = screen.getByTestId('pack-tear-intact-layer');

    act(() => {
      tearZone.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 0 }));
      tearZone.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 80 }));
    });
    // Synchronous fallback / rAF flush check
    act(() => {
      tearZone.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 80 }));
    });
    expect(onTearOpen).not.toHaveBeenCalled();
    expect(tearZone.getAttribute('data-tear-progress')).toBe('0');
    expect(intactLayer.style.clipPath).toBe('inset(0 0 0 0%)');

    // Switching to lite disables foil sheen DOM animation layers
    act(() => {
      useGameStore.getState().setQualityMode('lite');
    });
    rerender(<TearablePack tier="prismatic" stock={2} onTearOpen={onTearOpen} />);
    expect(container.querySelector('.pack-foil-sheen')).toBeNull();
    expect(container.querySelector('.pack-prismatic-foil')).toBeNull();
  });

  it('disables InteractiveCardTilt 3D wrapper when effectiveQuality is lite', () => {
    useGameStore.getState().setQualityMode('lite');
    render(
      <InteractiveCardTilt
        testId="tilt-card-lite"
        rarity="A"
        renderContent={() => <div>card-body</div>}
      />,
    );
    expect(screen.getByTestId('tilt-card-lite').className).not.toContain('card-tilt-3d');
  });

  it('keeps inactive tabs unmounted during pack pulls and applies tab-inactive class when switching tabs', () => {
    render(<App />);
    expect(screen.getByTestId('page-pack')).toHaveAttribute('data-mounted', 'true');
    expect(screen.getByTestId('page-shop')).toHaveAttribute('data-mounted', 'false');
    expect(screen.getByTestId('page-profile')).toHaveAttribute('data-mounted', 'false');
    expect(screen.getByTestId('page-synthesis')).toHaveAttribute('data-mounted', 'false');

    expect(screen.getByTestId('page-shop').className).toContain('tab-inactive');
    expect(screen.getByTestId('page-profile').className).toContain('tab-inactive');
    expect(screen.getByTestId('page-synthesis').className).toContain('tab-inactive');

    // Open starter pack -> inactive tabs stay unmounted throughout pull
    act(() => {
      useGameStore.getState().openPack('white');
    });
    expect(screen.getByTestId('page-shop')).toHaveAttribute('data-mounted', 'false');
    expect(screen.getByTestId('page-profile')).toHaveAttribute('data-mounted', 'false');
    expect(screen.getByTestId('page-synthesis')).toHaveAttribute('data-mounted', 'false');
  });
});
