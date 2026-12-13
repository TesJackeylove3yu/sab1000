import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { FxCanvasStage } from '../components/fx/FxCanvasStage';
import { TearablePack } from '../components/pack/TearablePack';
import {
  FX_PRESETS,
  getScaledParticleCount,
  resolveFxPresetForCard,
  resolveFxPresetForPackTier,
} from '../engine/fxPresets';
import { resetMemoryFallbackStorage } from '../services/authService';
import { emitFx, getFxSubscriberCount, subscribeFx } from '../services/fxBus';
import { QUALITY_STORAGE_KEY } from '../services/qualityManager';
import { useGameStore } from '../store/useGameStore';

function createMock2dContext(): CanvasRenderingContext2D {
  return {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    strokeRect: vi.fn(),
    fill: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillRect: vi.fn(),
    globalAlpha: 1,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D;
}

beforeEach(() => {
  window.localStorage?.removeItem(QUALITY_STORAGE_KEY);
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
  useGameStore.getState().setQualityMode('balanced');
});

afterEach(() => {
  window.localStorage?.removeItem(QUALITY_STORAGE_KEY);
  vi.restoreAllMocks();
  cleanup();
});

describe('PERF Phase 3: shared FxCanvasStage, FxPreset recipes, and fxBus', () => {
  it('resolves card and pack presets and scales particle counts strictly by quality tier', () => {
    expect(resolveFxPresetForCard({ rarity: 'S' })).toBe('prism-burst');
    expect(resolveFxPresetForCard({ rarity: 'F' })).toBe('dark-void-burst');
    expect(resolveFxPresetForCard({ rarity: 'A' })).toBe('gold-ember');
    expect(resolveFxPresetForCard({ rarity: 'D' })).toBe('classic-none');
    expect(resolveFxPresetForCard({ rarity: 'S', fxPreset: 'gold-ember' })).toBe('gold-ember');

    expect(resolveFxPresetForPackTier('prismatic')).toBe('prism-burst');
    expect(resolveFxPresetForPackTier('gold')).toBe('gold-ember');
    expect(resolveFxPresetForPackTier('white')).toBe('foil-spark');

    const prism = FX_PRESETS['prism-burst'];
    expect(getScaledParticleCount(prism, 'lite')).toBe(0);
    expect(getScaledParticleCount(prism, 'balanced')).toBeGreaterThan(0);
    expect(getScaledParticleCount(prism, 'ultra')).toBeGreaterThan(
      getScaledParticleCount(prism, 'balanced'),
    );
    expect(getScaledParticleCount(FX_PRESETS['classic-none'], 'ultra')).toBe(0);
  });

  it('caps canvas DPR by quality, sleeps rAF when idle, clamps deltaTime <= 33ms, and pauses when hidden', () => {
    const origDpr = window.devicePixelRatio;
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 3 });

    const mockCtx = createMock2dContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const rafCallbacks: FrameRequestCallback[] = [];
    let rafSeq = 1;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafSeq++;
    });
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    render(<FxCanvasStage />);
    const canvas = screen.getByTestId('fx-canvas-stage') as HTMLCanvasElement;

    // balanced tier caps DPR at 1.5 even when devicePixelRatio = 3
    expect(canvas.width).toBe(Math.round((window.innerWidth || 390) * 1.5));
    // idle stage must NOT spin rAF before emitFx
    expect(rafCallbacks).toHaveLength(0);

    // switch to ultra -> caps at 2
    act(() => {
      useGameStore.getState().setQualityMode('ultra');
    });
    expect(canvas.width).toBe(Math.round((window.innerWidth || 390) * 2));

    // emit prism-burst (ringDurationMs=560, particleDurationMs~760)
    act(() => {
      emitFx({ preset: 'prism-burst', originX: 200, originY: 300, kind: 'legendary-reveal' });
    });
    expect(rafCallbacks.length).toBe(1);

    // Frame 1 at t=100, Frame 2 after huge 5000ms gap -> deltaTime must clamp <= 33ms so particles stay alive!
    act(() => {
      const cb1 = rafCallbacks.shift()!;
      cb1(100);
    });
    expect(rafCallbacks.length).toBe(1);

    act(() => {
      const cb2 = rafCallbacks.shift()!;
      cb2(5100);
    });
    // Still alive because 5000ms gap was clamped to 33ms (< 560ms / 760ms)
    expect(rafCallbacks.length).toBe(1);

    // Switching tab to hidden immediately cancels rAF and clears canvas
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(cancelSpy).toHaveBeenCalled();

    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: origDpr });
  });

  it('mounts exactly one FxCanvasStage in App and emits FxPreset on TearablePack tear', () => {
    vi.useFakeTimers();
    const emitted: string[] = [];
    const unsub = subscribeFx((p) => emitted.push(p.preset));

    render(<App />);
    expect(screen.getAllByTestId('fx-canvas-stage')).toHaveLength(1);
    expect(getFxSubscriberCount()).toBeGreaterThanOrEqual(2);

    const onTear = vi.fn();
    render(<TearablePack tier="prismatic" stock={1} onTearOpen={onTear} />);
    const tearZones = screen.getAllByTestId('pack-tear-zone');
    fireEvent.click(tearZones[tearZones.length - 1]!);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(emitted).toContain('prism-burst');

    act(() => {
      vi.advanceTimersByTime(850);
    });
    expect(onTear).toHaveBeenCalledTimes(1);

    unsub();
    vi.useRealTimers();
  });
});
