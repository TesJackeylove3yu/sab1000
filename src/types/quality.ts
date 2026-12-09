export type QualityTier = 'lite' | 'balanced' | 'ultra';

export type QualityMode = 'auto' | QualityTier;

export interface QualityConfig {
  tier: QualityTier;
  label: string;
  dprCap: number;
  enableParticles: boolean;
  enableHolo: boolean;
  enableTilt: boolean;
  gridDetailLevel: 'minimal' | 'standard' | 'rich';
}

export const QUALITY_TIER_ORDER: readonly QualityTier[] = ['lite', 'balanced', 'ultra'];

export const QUALITY_MODE_OPTIONS: readonly { mode: QualityMode; label: string; shortLabel: string }[] = [
  { mode: 'auto', label: '自动', shortLabel: '自动' },
  { mode: 'lite', label: '流畅', shortLabel: '流畅' },
  { mode: 'balanced', label: '均衡', shortLabel: '均衡' },
  { mode: 'ultra', label: '极致', shortLabel: '极致' },
];

export const QUALITY_CONFIGS: Readonly<Record<QualityTier, QualityConfig>> = {
  lite: {
    tier: 'lite',
    label: '流畅',
    dprCap: 1,
    enableParticles: false,
    enableHolo: false,
    enableTilt: false,
    gridDetailLevel: 'minimal',
  },
  balanced: {
    tier: 'balanced',
    label: '均衡',
    dprCap: 1.5,
    enableParticles: true,
    enableHolo: true,
    enableTilt: true,
    gridDetailLevel: 'standard',
  },
  ultra: {
    tier: 'ultra',
    label: '极致',
    dprCap: 2,
    enableParticles: true,
    enableHolo: true,
    enableTilt: true,
    gridDetailLevel: 'rich',
  },
};
