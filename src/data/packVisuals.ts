import { PackTier } from '../types/card';
import { resolvePublicUrl } from '../services/specialLoader';

/**
 * 由 scripts/preprocess-packs.mjs 基于原图精确测得的虚线撕口纵向比例（9.63%）。
 */
export const PACK_TEAR_LINE_RATIO = 0.0963;
export const PACK_TEAR_LINE_PERCENT = `${(PACK_TEAR_LINE_RATIO * 100).toFixed(2)}%`;
export const PACK_ASPECT_RATIO = '480 / 760';

export const PACK_LATIN_MOTTOS: Readonly<Record<PackTier, string>> = {
  white: 'Initium Historiae',
  green: 'Terra et Vita',
  blue: 'Per Astra Ad Mare',
  purple: 'Fatum in Stellis',
  gold: 'Gloria Aeterna',
  orange: 'Solis Ardore',
  prismatic: 'Ad Astra Per Aspera',
};

export interface PackVisualTheme {
  haloBg: string;
  seamGlow: string;
  waterfallBg: string;
  stageBloomBg: string;
  mottoColor: string;
  mottoOpacity: number;
}

export const PACK_VISUAL_THEMES: Readonly<Record<PackTier, PackVisualTheme>> = {
  white: {
    haloBg: 'radial-gradient(closest-side, rgba(226,232,240,0.28) 0%, rgba(226,232,240,0.08) 56%, transparent 100%)',
    seamGlow: 'rgba(241, 245, 249, 0.98)',
    waterfallBg:
      'radial-gradient(ellipse closest-side at 50% 92%, rgba(255,255,255,0.94) 0%, rgba(226,232,240,0.52) 42%, rgba(203,213,225,0.16) 72%, transparent 100%)',
    stageBloomBg:
      'radial-gradient(closest-side, rgba(248,250,252,0.42) 0%, rgba(226,232,240,0.16) 52%, transparent 100%)',
    mottoColor: '#7b8491',
    mottoOpacity: 0.32,
  },
  green: {
    haloBg: 'radial-gradient(closest-side, rgba(52,211,153,0.3) 0%, rgba(52,211,153,0.08) 56%, transparent 100%)',
    seamGlow: 'rgba(110, 231, 183, 0.98)',
    waterfallBg:
      'radial-gradient(ellipse closest-side at 50% 92%, rgba(236,253,245,0.94) 0%, rgba(110,231,183,0.54) 42%, rgba(52,211,153,0.16) 72%, transparent 100%)',
    stageBloomBg:
      'radial-gradient(closest-side, rgba(167,243,208,0.44) 0%, rgba(52,211,153,0.16) 52%, transparent 100%)',
    mottoColor: '#69746f',
    mottoOpacity: 0.32,
  },
  blue: {
    haloBg: 'radial-gradient(closest-side, rgba(96,165,250,0.32) 0%, rgba(96,165,250,0.09) 56%, transparent 100%)',
    seamGlow: 'rgba(147, 197, 253, 0.98)',
    waterfallBg:
      'radial-gradient(ellipse closest-side at 50% 92%, rgba(239,246,255,0.94) 0%, rgba(96,165,250,0.56) 42%, rgba(59,130,246,0.18) 72%, transparent 100%)',
    stageBloomBg:
      'radial-gradient(closest-side, rgba(147,197,253,0.44) 0%, rgba(59,130,246,0.16) 52%, transparent 100%)',
    mottoColor: '#5e6d80',
    mottoOpacity: 0.32,
  },
  purple: {
    haloBg: 'radial-gradient(closest-side, rgba(192,132,252,0.34) 0%, rgba(168,85,247,0.1) 56%, transparent 100%)',
    seamGlow: 'rgba(216, 180, 254, 0.98)',
    waterfallBg:
      'radial-gradient(ellipse closest-side at 50% 92%, rgba(250,245,255,0.95) 0%, rgba(192,132,252,0.58) 42%, rgba(168,85,247,0.18) 72%, transparent 100%)',
    stageBloomBg:
      'radial-gradient(closest-side, rgba(216,180,254,0.44) 0%, rgba(168,85,247,0.17) 52%, transparent 100%)',
    mottoColor: '#635b74',
    mottoOpacity: 0.32,
  },
  gold: {
    haloBg: 'radial-gradient(closest-side, rgba(250,204,21,0.34) 0%, rgba(234,179,8,0.1) 56%, transparent 100%)',
    seamGlow: 'rgba(253, 224, 71, 0.98)',
    waterfallBg:
      'radial-gradient(ellipse closest-side at 50% 92%, rgba(254,252,232,0.96) 0%, rgba(250,204,21,0.6) 42%, rgba(234,179,8,0.2) 72%, transparent 100%)',
    stageBloomBg:
      'radial-gradient(closest-side, rgba(254,240,138,0.46) 0%, rgba(234,179,8,0.18) 52%, transparent 100%)',
    mottoColor: '#6b604d',
    mottoOpacity: 0.33,
  },
  orange: {
    haloBg: 'radial-gradient(closest-side, rgba(251,146,60,0.36) 0%, rgba(249,115,22,0.1) 56%, transparent 100%)',
    seamGlow: 'rgba(253, 186, 116, 0.98)',
    waterfallBg:
      'radial-gradient(ellipse closest-side at 50% 92%, rgba(255,247,237,0.96) 0%, rgba(251,146,60,0.62) 42%, rgba(249,115,22,0.2) 72%, transparent 100%)',
    stageBloomBg:
      'radial-gradient(closest-side, rgba(253,186,116,0.48) 0%, rgba(249,115,22,0.18) 52%, transparent 100%)',
    mottoColor: '#6b5645',
    mottoOpacity: 0.33,
  },
  prismatic: {
    haloBg: 'radial-gradient(closest-side, rgba(56,189,248,0.36) 0%, rgba(236,72,153,0.14) 48%, transparent 100%)',
    seamGlow: 'rgba(186, 230, 253, 0.98)',
    waterfallBg:
      'radial-gradient(ellipse closest-side at 50% 92%, rgba(255,255,255,0.96) 0%, rgba(125,211,252,0.58) 32%, rgba(244,114,182,0.38) 58%, rgba(168,85,247,0.18) 76%, transparent 100%)',
    stageBloomBg:
      'radial-gradient(closest-side, rgba(255,255,255,0.46) 0%, rgba(56,189,248,0.24) 40%, rgba(236,72,153,0.14) 66%, transparent 100%)',
    mottoColor: '#6b7380',
    mottoOpacity: 0.33,
  },
};

export function resolvePackImageUrl(tier: PackTier, variant: 'full' | 'thumbs'): string {
  return resolvePublicUrl(`assets/packs/${variant}/${tier}.webp`);
}
