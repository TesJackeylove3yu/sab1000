import { FxPresetId } from '../engine/fxPresets';
import { CoreStats, Rarity, TalentItem } from './card';

export type SpecialRarity = Rarity; // 'S' | 'A' | 'B' | 'C' | 'D' | 'F'

export const SPECIAL_RARITIES: readonly SpecialRarity[] = ['S', 'A', 'B', 'C', 'D', 'F'] as const;

export interface EditorTagItem {
  id: string;
  name: string;
  color: string;
}

export interface SpecialCardSource {
  id: string;
  rarity: SpecialRarity;
  name: string;
  originalName: string;
  gender: string;
  era: string;
  civilization: string;
  occupation: string;
  shortBio: string;
  domainName?: string;
  domainRank?: number;
  birthYear: number;
  deathYear: number | null;
  stats: CoreStats;
  talents: TalentItem[];
  totalScore: number;
  customXp?: number;
  customGold?: number;
  drawable: boolean;
  addedVersion: string;
  editorTags: string[];
  portraitVersion?: string;
  legacyIds?: string[];
  series?: string;
  fxPreset?: FxPresetId;
  themeVariant?: string;
  portraitMode?: 'webp' | 'svg-preset';
  assetKey?: string;
}

export type SpecialCardRuntime = Omit<SpecialCardSource, 'editorTags'>;

export interface SpecialShardManifestEntry {
  path: string;
  hash: string;
  total: number;
  drawable: number;
}

export interface SpecialShardChunkEntry extends SpecialShardManifestEntry {
  id: string;
  series?: string;
}

export interface SpecialCardsManifest {
  version: string;
  schemaVersion?: number;
  chunkSize?: number;
  gameVersion?: string;
  generatedAt: number;
  shards: Record<SpecialRarity, SpecialShardManifestEntry>;
  chunks?: Record<SpecialRarity, SpecialShardChunkEntry[]>;
  drawableCounts: Record<SpecialRarity, number> & { total: number };
}
