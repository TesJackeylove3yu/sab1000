import { CoreStats, TalentGrade } from './card';

export type OrdinaryEra = '上古' | '古典' | '古代' | '近代' | '现代' | '当代';
export type OrdinaryRarity = 'D' | 'C' | 'B' | 'A';
export type EraLayer = 'ancient' | 'modern';
export type KnownCultureGroup =
  | 'east-asia'
  | 'mediterranean-classical'
  | 'europe'
  | 'middle-east'
  | 'south-asia'
  | 'americas';
export type CultureGroup = KnownCultureGroup | (string & {});

export interface OrdinaryEraConfig {
  era: OrdinaryEra;
  layer: EraLayer;
  minBirthYear: number;
  maxBirthYear: number;
  minLifespan: number;
  maxLifespan: number;
  livingChance: number;
}

export interface LocalizedNamePart {
  cn: string;
  orig: string;
}

export interface LayeredCivilizationNames {
  surnames: LocalizedNamePart[];
  maleGiven: LocalizedNamePart[];
  femaleGiven: LocalizedNamePart[];
}

export interface OrdinaryCivilizationConfig {
  id: string;
  civilization: string;
  nameOrder: 'family-first' | 'given-first';
  cultureGroup: CultureGroup;
  portraitStyle?: KnownCultureGroup;
  allowedEras: OrdinaryEra[];
  names: {
    ancient: LayeredCivilizationNames;
    modern: LayeredCivilizationNames;
  };
}

export interface OrdinaryOccupationConfig {
  id: string;
  name: string;
  allowedEras: OrdinaryEra[];
  allowedCultures: CultureGroup[] | 'all';
  tier: 'common' | 'elite';
}

export interface StoryBlockItem {
  id: string;
  text: string;
  allowedEras: OrdinaryEra[] | 'all';
  allowedCultures: CultureGroup[] | 'all';
  allowedRarities: OrdinaryRarity[] | 'all';
  statMods: Partial<CoreStats>;
  talentTags: string[];
}

export interface StoryBlocksPool {
  openings: StoryBlockItem[];
  events: StoryBlockItem[];
  closings: StoryBlockItem[];
}

export interface OrdinaryTalentEntry {
  id: string;
  name: string;
  grade: TalentGrade;
  tags: string[];
}

export interface OrdinaryPoolManifest {
  version: string;
  gameVersion?: string;
  generatedAt: number;
  counts: {
    eras: number;
    civilizations: number;
    surnames: number;
    maleGiven: number;
    femaleGiven: number;
    occupations: number;
    openings: number;
    events: number;
    closings: number;
    talents: number;
  };
  files: Record<string, { path: string; hash: string }>;
}

export interface OrdinaryPoolBundle {
  eras: OrdinaryEraConfig[];
  civilizations: OrdinaryCivilizationConfig[];
  occupations: OrdinaryOccupationConfig[];
  storyBlocks: StoryBlocksPool;
  talents: OrdinaryTalentEntry[];
  manifest?: OrdinaryPoolManifest;
}
