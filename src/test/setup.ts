import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import path from 'node:path';
import { setActiveOrdinaryPool } from '../services/ordinaryLoader';
import type {
  OrdinaryCivilizationConfig,
  OrdinaryEraConfig,
  OrdinaryOccupationConfig,
  OrdinaryPoolManifest,
  OrdinaryTalentEntry,
  StoryBlocksPool,
} from '../types/ordinaryPool';

const ordinaryDir = path.resolve(process.cwd(), 'public/data/ordinary');
if (fs.existsSync(path.join(ordinaryDir, 'manifest.json'))) {
  const readJson = <T,>(filename: string): T =>
    JSON.parse(fs.readFileSync(path.join(ordinaryDir, filename), 'utf8')) as T;

  setActiveOrdinaryPool({
    manifest: readJson<OrdinaryPoolManifest>('manifest.json'),
    eras: readJson<OrdinaryEraConfig[]>('eras.json'),
    civilizations: readJson<OrdinaryCivilizationConfig[]>('civilizations.json'),
    occupations: readJson<OrdinaryOccupationConfig[]>('occupations.json'),
    storyBlocks: readJson<StoryBlocksPool>('story-blocks.json'),
    talents: readJson<OrdinaryTalentEntry[]>('talents.json'),
  });
}
