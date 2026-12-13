import { HumanCard, PackTier } from '../types/card';
import { QualityTier } from '../types/quality';

export type FxPresetId =
  | 'prism-burst'
  | 'dark-void-burst'
  | 'gold-ember'
  | 'emerald-spark'
  | 'foil-spark'
  | 'frost-halo'
  | 'classic-none';

export type FxBurstKind = 'tear' | 'legendary-reveal' | 'synthesis-claim' | 'card-accent';

export type FxParticleShape = 'rect' | 'diamond' | 'spark' | 'star4' | 'star8';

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
    palette: ['#ffffff', '#fef08a', '#ff2a85', '#ff8800', '#10b981', '#38bdf8', '#a855f7'],
    particleCount: { lite: 0, balanced: 32, ultra: 40 },
    speedMin: 200,
    speedMax: 560,
    sizeMin: 4,
    sizeMax: 9,
    particleDurationMs: 820,
    gravity: 165,
    drag: 0.94,
    shape: 'star8',
    enableShockwave: true,
    ringColor: 'rgba(56, 189, 248, 0.9)',
    ringStrokeWidth: 3.5,
    ringMaxRadiusFactor: 0.52,
    ringDurationMs: 600,
  },
  'dark-void-burst': {
    id: 'dark-void-burst',
    palette: ['#fbbf24', '#fef08a', '#18181b', '#f59e0b', '#e4e4e7'],
    particleCount: { lite: 0, balanced: 30, ultra: 38 },
    speedMin: 185,
    speedMax: 510,
    sizeMin: 4,
    sizeMax: 8.5,
    particleDurationMs: 780,
    gravity: 135,
    drag: 0.93,
    shape: 'star4',
    enableShockwave: true,
    ringColor: 'rgba(251, 191, 36, 0.92)',
    ringStrokeWidth: 3,
    ringMaxRadiusFactor: 0.48,
    ringDurationMs: 560,
  },
  'gold-ember': {
    id: 'gold-ember',
    palette: ['#ffffff', '#fef08a', '#fbbf24', '#f59e0b', '#fb923c'],
    particleCount: { lite: 0, balanced: 30, ultra: 36 },
    speedMin: 165,
    speedMax: 460,
    sizeMin: 3.5,
    sizeMax: 8,
    particleDurationMs: 740,
    gravity: 140,
    drag: 0.94,
    shape: 'star4',
    enableShockwave: true,
    ringColor: 'rgba(251, 191, 36, 0.82)',
    ringStrokeWidth: 2.5,
    ringMaxRadiusFactor: 0.42,
    ringDurationMs: 500,
  },
  'emerald-spark': {
    id: 'emerald-spark',
    palette: ['#ffffff', '#ecfdf5', '#a7f3d0', '#6ee7b7', '#34d399'],
    particleCount: { lite: 0, balanced: 28, ultra: 34 },
    speedMin: 155,
    speedMax: 420,
    sizeMin: 3.5,
    sizeMax: 7.5,
    particleDurationMs: 700,
    gravity: 135,
    drag: 0.93,
    shape: 'star4',
    enableShockwave: true,
    ringColor: 'rgba(110, 231, 183, 0.8)',
    ringStrokeWidth: 2.5,
    ringMaxRadiusFactor: 0.38,
    ringDurationMs: 460,
  },
  'foil-spark': {
    id: 'foil-spark',
    palette: ['#ffffff', '#f8fafc', '#e2e8f0', '#cbd5e1', '#94a3b8'],
    particleCount: { lite: 0, balanced: 26, ultra: 32 },
    speedMin: 150,
    speedMax: 410,
    sizeMin: 3.5,
    sizeMax: 7.5,
    particleDurationMs: 680,
    gravity: 145,
    drag: 0.93,
    shape: 'star4',
    enableShockwave: true,
    ringColor: 'rgba(226, 232, 240, 0.72)',
    ringStrokeWidth: 2,
    ringMaxRadiusFactor: 0.36,
    ringDurationMs: 440,
  },
  'frost-halo': {
    id: 'frost-halo',
    palette: ['#ffffff', '#e0f2fe', '#7dd3fc', '#a78bfa', '#c084fc'],
    particleCount: { lite: 0, balanced: 28, ultra: 34 },
    speedMin: 160,
    speedMax: 430,
    sizeMin: 3.5,
    sizeMax: 8,
    particleDurationMs: 710,
    gravity: 120,
    drag: 0.94,
    shape: 'star4',
    enableShockwave: true,
    ringColor: 'rgba(125, 211, 252, 0.78)',
    ringStrokeWidth: 2.5,
    ringMaxRadiusFactor: 0.39,
    ringDurationMs: 470,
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
      return 'emerald-spark';
    case 'white':
    default:
      return 'foil-spark';
  }
}

export function getScaledParticleCount(spec: FxPresetSpec, quality: QualityTier): number {
  return spec.particleCount[quality] ?? 0;
}
