import { ReactNode } from 'react';
import { CORE_STAT_AXES, HumanCard, Rarity } from '../../types/card';

export const FRAME_CLASS_MAP: Readonly<Record<Rarity, string>> = {
  F: 'rarity-frame-F',
  D: 'rarity-frame-D',
  C: 'rarity-frame-C',
  B: 'rarity-frame-B',
  A: 'rarity-frame-A',
  S: 's-card-prism-ring',
};

export const GRID_FRAME_CLASS_MAP: Readonly<Record<Rarity, string>> = {
  F: 'rarity-frame-F rarity-frame-grid',
  D: 'rarity-frame-D rarity-frame-grid',
  C: 'rarity-frame-C rarity-frame-grid',
  B: 'rarity-frame-B rarity-frame-grid',
  A: 'rarity-frame-A rarity-frame-grid',
  S: 's-card-prism-ring-grid',
};

export function getChineseNameFontSizeClass(name: string): string {
  const len = Array.from(name).length;
  if (len <= 4) return 'text-[9.4cqw]';
  if (len <= 6) return 'text-[8.0cqw]';
  if (len <= 8) return 'text-[6.8cqw]';
  return 'text-[5.8cqw]';
}

export function formatQuotedBio(bio: string): string {
  const trimmed = bio.trim();
  const stripped = trimmed.replace(/^[“"「]+|[”"」]+$/g, '');
  return `“${stripped}”`;
}

export function formatLifespanLine(card: HumanCard): string {
  if (card.deathDate === null) {
    return `${card.birthDate} | ${card.ageDisplay}`;
  }
  const base = `${card.birthDate} ~ ${card.deathDate} | ${card.ageDisplay}`;
  return card.remainingLifespan ? `${base} | ${card.remainingLifespan}` : base;
}

export function renderChineseName(name: string): ReactNode {
  if (!name.includes('·')) {
    return name;
  }
  const parts = name.split('·');
  return parts.map((part, idx) => (
    <span key={`${part}-${idx}`}>
      {part}
      {idx < parts.length - 1 && (
        <span
          className="font-sans-ui inline-flex w-[0.333em] items-center justify-center overflow-visible align-baseline leading-none"
          data-testid="card-name-dot"
        >
          ·
        </span>
      )}
    </span>
  ));
}

export function getInkBorder(isDark: boolean): string {
  return isDark ? 'border-white/80' : 'border-[#2d2d2d]';
}

export function resolveInnerRimBorder(rarity: Rarity, isDark: boolean): string {
  if (isDark) return 'border-white/30';
  switch (rarity) {
    case 'D':
      return 'border-slate-500/35';
    case 'C':
      return 'border-blue-600/40';
    case 'B':
      return 'border-purple-600/40';
    case 'A':
      return 'border-amber-600/45';
    case 'S':
    default:
      return 'border-sky-500/45';
  }
}

export function getPeakStatSummary(card: HumanCard): { label: string; value: number } {
  let best = CORE_STAT_AXES[0]!;
  let bestVal = card.stats[best.key];
  for (let i = 1; i < CORE_STAT_AXES.length; i += 1) {
    const axis = CORE_STAT_AXES[i]!;
    const val = card.stats[axis.key];
    if (val > bestVal) {
      best = axis;
      bestVal = val;
    }
  }
  return { label: best.label, value: bestVal };
}
