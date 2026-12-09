import { HumanCard, PackTier } from '../types/card';
import { QualityTier } from '../types/quality';

export type FxPresetId =
  | 'prism-burst'
  | 'dark-void-burst'
  | 'gold-ember'
  | 'foil-spark'
  | 'frost-halo'
  | 'classic-none';

export type FxBurstKind = 'tear' | 'legendary-reveal' | 'synthesis-claim' | 'card-accent';

export type FxParticleShape = 'rect' | 'diamond' | 'spark';

export interface FxPresetSpec {
  id: FxPresetId;
  palette: readonly string[];
  particleCount: Readonly<Record<QualityTier, number>>;
  speedMin: number;
  speedMax: number;
  sizeMin: number;
  sizeMax: number;
  particleDurationMs: number;
  gravity: number;
  drag: number;
  shape: FxParticleShape;
  enableShockwave: boolean;
  ringColor: string;
  ringStrokeWidth: number;
  ringMaxRadiusFactor: number;
  ringDurationMs: number;
}

export const FX_PRESETS: Readonly<Record<FxPresetId, FxPresetSpec>> = {
  'prism-burst': {
    id: 'prism-burst',
    palette: ['#ff2a85', '#ff8800', '#facc15', '#10b981', '#06b6d4', '#6366f1'],
    particleCount: { lite: 0, balanced: 22, ultra: 36 },
    speedMin: 180,
    speedMax: 520,
    sizeMin: 3,
    sizeMax: 7,
    particleDurationMs: 760,
    gravity: 160,
    drag: 0.94,
    shape: 'rect',
    enableShockwave: true,
    ringColor: 'rgba(56, 189, 248, 0.85)',
    ringStrokeWidth: 3,
    ringMaxRadiusFactor: 0.48,
    ringDurationMs: 560,
  },
  'dark-void-burst': {
    id: 'dark-void-burst',
    palette: ['#ffffff', '#d4d4d8', '#a1a1aa', '#71717a'],
    particleCount: { lite: 0, balanced: 18, ultra: 30 },
    speedMin: 160,
    speedMax: 460,
    sizeMin: 2.5,
    sizeMax: 6,
    particleDurationMs: 720,
    gravity: 110,
    drag: 0.93,
    shape: 'diamond',
    enableShockwave: true,
    ringColor: 'rgba(255, 255, 255, 0.88)',
    ringStrokeWidth: 2.5,
    ringMaxRadiusFactor: 0.44,
    ringDurationMs: 540,
  },
  'gold-ember': {
    id: 'gold-ember',
    palette: ['#fef08a', '#fbbf24', '#f59e0b', '#fb923c'],
    particleCount: { lite: 0, balanced: 16, ultra: 26 },
    speedMin: 140,
    speedMax: 410,
    sizeMin: 2.5,
    sizeMax: 5.5,
    particleDurationMs: 680,
    gravity: 130,
    drag: 0.94,
    shape: 'diamond',
    enableShockwave: true,
    ringColor: 'rgba(251, 191, 36, 0.72)',
    ringStrokeWidth: 2,
    ringMaxRadiusFactor: 0.36,
    ringDurationMs: 460,
  },
  'foil-spark': {
    id: 'foil-spark',
    palette: ['#f8fafc', '#e2e8f0', '#94a3b8', '#cbd5e1'],
    particleCount: { lite: 0, balanced: 12, ultra: 20 },
    speedMin: 120,
    speedMax: 340,
    sizeMin: 2,
    sizeMax: 4.5,
    particleDurationMs: 560,
    gravity: 140,
    drag: 0.92,
    shape: 'spark',
    enableShockwave: false,
    ringColor: 'rgba(226, 232, 240, 0.55)',
    ringStrokeWidth: 1.5,
    ringMaxRadiusFactor: 0.28,
    ringDurationMs: 380,
  },
  'frost-halo': {
    id: 'frost-halo',
    palette: ['#bae6fd', '#60a5fa', '#c084fc', '#e0f2fe'],
    particleCount: { lite: 0, balanced: 14, ultra: 22 },
    speedMin: 130,
    speedMax: 360,
    sizeMin: 2,
    sizeMax: 5,
    particleDurationMs: 620,
    gravity: 100,
    drag: 0.94,
    shape: 'spark',
    enableShockwave: true,
    ringColor: 'rgba(96, 165, 250, 0.65)',
    ringStrokeWidth: 2,
    ringMaxRadiusFactor: 0.32,
    ringDurationMs: 420,
  },
  'classic-none': {
    id: 'classic-none',
    palette: [],
    particleCount: { lite: 0, balanced: 0, ultra: 0 },
    speedMin: 0,
    speedMax: 0,
    sizeMin: 0,
    sizeMax: 0,
    particleDurationMs: 0,
    gravity: 0,
    drag: 1,
    shape: 'spark',
    enableShockwave: false,
    ringColor: 'transparent',
    ringStrokeWidth: 0,
    ringMaxRadiusFactor: 0,
    ringDurationMs: 0,
  },
};

export function resolveFxPresetForCard(
  card: Pick<HumanCard, 'rarity'> & { fxPreset?: FxPresetId },
): FxPresetId {
  if (card.fxPreset && card.fxPreset in FX_PRESETS) {
    return card.fxPreset;
  }
  switch (card.rarity) {
    case 'S':
      return 'prism-burst';
    case 'F':
      return 'dark-void-burst';
    case 'A':
      return 'gold-ember';
    case 'B':
    case 'C':
      return 'frost-halo';
    case 'D':
    default:
      return 'classic-none';
  }
}

export function resolveFxPresetForPackTier(tier: PackTier): FxPresetId {
  switch (tier) {
    case 'prismatic':
      return 'prism-burst';
    case 'gold':
    case 'orange':
      return 'gold-ember';
    case 'purple':
    case 'blue':
      return 'frost-halo';
    case 'green':
    case 'white':
    default:
      return 'foil-spark';
  }
}

export function getScaledParticleCount(spec: FxPresetSpec, quality: QualityTier): number {
  return spec.particleCount[quality] ?? 0;
}
