import { FX_PRESETS, FxPresetId, resolveFxPresetForCard } from '../engine/fxPresets';
import { HumanCard, Rarity } from '../types/card';
import { SpecialCardRuntime, SpecialCardsManifest } from '../types/specialCard';

export type CelebrityHairStyle =
  | 'newton-curls'
  | 'einstein-wild'
  | 'davinci-beard'
  | 'curie-updo'
  | 'tang-scholar'
  | 'turing-part'
  | 'mesopotamian'
  | 'warring-states'
  | 'gatsby-suit'
  | 'roman-laurel';

export interface CelebrityVisualSpec {
  bgTop: string;
  bgBottom: string;
  skin: string;
  coat: string;
  collar: string;
  hair: string;
  accent: string;
  hairStyle: CelebrityHairStyle;
  hasBeard?: boolean;
  hasMustache?: boolean;
}

/**
 * 特殊卡 SVG 兜底肖像外观数据表（从组件 TSX 抽离至数据注册层，新增特殊卡无需改动组件代码）。
 */
export const SPECIAL_PORTRAIT_FALLBACK_SPECS: Readonly<Record<string, CelebrityVisualSpec>> = {
  'isaac-newton': {
    bgTop: '#1f2b38',
    bgBottom: '#111820',
    skin: '#f3d6c1',
    coat: '#7c242b',
    collar: '#f8fafc',
    hair: '#6b4732',
    accent: '#c9a46c',
    hairStyle: 'newton-curls',
  },
  'albert-einstein': {
    bgTop: '#2a3342',
    bgBottom: '#161b24',
    skin: '#f1d4be',
    coat: '#4a433d',
    collar: '#e5e7eb',
    hair: '#e5e7eb',
    accent: '#94a3b8',
    hairStyle: 'einstein-wild',
    hasMustache: true,
  },
  'leonardo-da-vinci': {
    bgTop: '#3a2c24',
    bgBottom: '#1f1612',
    skin: '#f0cfb6',
    coat: '#422922',
    collar: '#d6c3a5',
    hair: '#e2e8f0',
    accent: '#a82d2d',
    hairStyle: 'davinci-beard',
    hasBeard: true,
  },
  'marie-curie': {
    bgTop: '#1d2d35',
    bgBottom: '#111a20',
    skin: '#f5dbd0',
    coat: '#262b34',
    collar: '#f1f5f9',
    hair: '#5c4033',
    accent: '#5eead4',
    hairStyle: 'curie-updo',
  },
  'li-bai': {
    bgTop: '#233b42',
    bgBottom: '#152329',
    skin: '#f2d3ba',
    coat: '#dbe6e4',
    collar: '#294852',
    hair: '#1f2937',
    accent: '#cbd5e1',
    hairStyle: 'tang-scholar',
    hasMustache: true,
  },
  'alan-turing': {
    bgTop: '#243045',
    bgBottom: '#151c29',
    skin: '#f4d9c6',
    coat: '#1e293b',
    collar: '#f8fafc',
    hair: '#3b2f2f',
    accent: '#60a5fa',
    hairStyle: 'turing-part',
  },
  'ea-nasir': {
    bgTop: '#4a2e20',
    bgBottom: '#261710',
    skin: '#dfb38e',
    coat: '#8b4528',
    collar: '#d99b52',
    hair: '#221814',
    accent: '#c87533',
    hairStyle: 'mesopotamian',
    hasBeard: true,
  },
  'zhao-kuo': {
    bgTop: '#362326',
    bgBottom: '#1b1113',
    skin: '#eecbaf',
    coat: '#6b2226',
    collar: '#4b5563',
    hair: '#18181b',
    accent: '#b45309',
    hairStyle: 'warring-states',
  },
  'charles-ponzi': {
    bgTop: '#2b2d36',
    bgBottom: '#15161b',
    skin: '#f0d0b8',
    coat: '#27272a',
    collar: '#fafafa',
    hair: '#201b18',
    accent: '#d97706',
    hairStyle: 'gatsby-suit',
  },
  'nero-claudius': {
    bgTop: '#3f2035',
    bgBottom: '#1e0e19',
    skin: '#f1cfb8',
    coat: '#f5f0e6',
    collar: '#6d214f',
    hair: '#5c3a21',
    accent: '#eab308',
    hairStyle: 'roman-laurel',
  },
};

export function getDefaultPortraitFallbackSpec(rarity: Rarity): CelebrityVisualSpec {
  switch (rarity) {
    case 'F':
      return {
        bgTop: '#2c252b',
        bgBottom: '#141116',
        skin: '#e8c4a8',
        coat: '#3f3f46',
        collar: '#e4e4e7',
        hair: '#27272a',
        accent: '#a1a1aa',
        hairStyle: 'turing-part',
      };
    case 'A':
      return {
        bgTop: '#3c2b16',
        bgBottom: '#1c1409',
        skin: '#f3d6c1',
        coat: '#78350f',
        collar: '#fef3c7',
        hair: '#451a03',
        accent: '#f59e0b',
        hairStyle: 'turing-part',
      };
    case 'B':
      return {
        bgTop: '#2e1d44',
        bgBottom: '#160d24',
        skin: '#f3d6c1',
        coat: '#4c1d95',
        collar: '#ede9fe',
        hair: '#2e1065',
        accent: '#a78bfa',
        hairStyle: 'turing-part',
      };
    case 'C':
      return {
        bgTop: '#1d324d',
        bgBottom: '#0f1b2b',
        skin: '#f3d6c1',
        coat: '#1e3a8a',
        collar: '#e0f2fe',
        hair: '#1e293b',
        accent: '#60a5fa',
        hairStyle: 'turing-part',
      };
    case 'D':
      return {
        bgTop: '#2b333d',
        bgBottom: '#14181f',
        skin: '#f1d4be',
        coat: '#334155',
        collar: '#e2e8f0',
        hair: '#1e293b',
        accent: '#94a3b8',
        hairStyle: 'turing-part',
      };
    default:
      return {
        bgTop: '#1f324d',
        bgBottom: '#101929',
        skin: '#f3d6c1',
        coat: '#334155',
        collar: '#f8fafc',
        hair: '#4a3728',
        accent: '#38bdf8',
        hairStyle: 'turing-part',
      };
  }
}

export function getPortraitFallbackSpec(
  card: Pick<HumanCard, 'templateId' | 'assetKey' | 'rarity'>,
): CelebrityVisualSpec {
  const key = card.assetKey ?? card.templateId;
  if (key && SPECIAL_PORTRAIT_FALLBACK_SPECS[key]) {
    return SPECIAL_PORTRAIT_FALLBACK_SPECS[key]!;
  }
  if (card.templateId && SPECIAL_PORTRAIT_FALLBACK_SPECS[card.templateId]) {
    return SPECIAL_PORTRAIT_FALLBACK_SPECS[card.templateId]!;
  }
  return getDefaultPortraitFallbackSpec(card.rarity);
}

export interface SpecialRegistryEntry {
  card: SpecialCardRuntime;
  series: string;
  fxPreset: FxPresetId;
  themeVariant: string;
  portraitMode: 'webp' | 'svg-preset';
  assetKey: string;
  chunkId?: string;
  fallbackSpec: CelebrityVisualSpec;
}

export interface SpecialRegistry {
  entries: SpecialRegistryEntry[];
  byId: Map<string, SpecialRegistryEntry>;
  byLegacyId: Map<string, SpecialRegistryEntry>;
  bySeries: Map<string, SpecialRegistryEntry[]>;
  manifest: SpecialCardsManifest | null;
}

export function buildSpecialRegistry(
  cards: readonly SpecialCardRuntime[],
  manifest: SpecialCardsManifest | null = null,
): SpecialRegistry {
  const byId = new Map<string, SpecialRegistryEntry>();
  const byLegacyId = new Map<string, SpecialRegistryEntry>();
  const bySeries = new Map<string, SpecialRegistryEntry[]>();
  const entries: SpecialRegistryEntry[] = [];

  for (const card of cards) {
    const series = card.series?.trim() || 'core';
    const fxPreset =
      card.fxPreset && card.fxPreset in FX_PRESETS
        ? card.fxPreset
        : resolveFxPresetForCard({ rarity: card.rarity });
    const assetKey = card.assetKey?.trim() || card.id;
    const themeVariant = card.themeVariant?.trim() || card.rarity.toLowerCase();
    const portraitMode = card.portraitMode === 'svg-preset' ? 'svg-preset' : 'webp';
    const fallbackSpec =
      SPECIAL_PORTRAIT_FALLBACK_SPECS[assetKey] ??
      SPECIAL_PORTRAIT_FALLBACK_SPECS[card.id] ??
      getDefaultPortraitFallbackSpec(card.rarity);

    const entry: SpecialRegistryEntry = {
      card,
      series,
      fxPreset,
      themeVariant,
      portraitMode,
      assetKey,
      fallbackSpec,
    };

    entries.push(entry);
    byId.set(card.id, entry);

    if (Array.isArray(card.legacyIds)) {
      for (const oldId of card.legacyIds) {
        if (!byLegacyId.has(oldId)) {
          byLegacyId.set(oldId, entry);
        }
      }
    }

    const list = bySeries.get(series);
    if (list) {
      list.push(entry);
    } else {
      bySeries.set(series, [entry]);
    }
  }

  return {
    entries,
    byId,
    byLegacyId,
    bySeries,
    manifest,
  };
}

export function resolveRegistryEntry(
  registry: SpecialRegistry,
  idOrLegacyId: string,
): SpecialRegistryEntry | undefined {
  const key = idOrLegacyId.trim();
  if (!key) return undefined;
  return registry.byId.get(key) ?? registry.byLegacyId.get(key);
}
