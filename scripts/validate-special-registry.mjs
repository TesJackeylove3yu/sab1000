#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MANIFEST_PATH = path.join(ROOT, 'public/data/special/manifest.json');
const ID_PATTERN = /^[a-z0-9-]+$/;
const VALID_RARITIES = new Set(['S', 'A', 'B', 'C', 'D', 'F']);
const VALID_TALENT_GRADES = new Set(['F', 'D', 'C', 'B', 'A', 'S']);
const VALID_FX_PRESETS = new Set([
  'prism-burst',
  'dark-void-burst',
  'gold-ember',
  'foil-spark',
  'frost-halo',
  'classic-none',
]);
const ALLOWED_KEYS = new Set([
  'id',
  'rarity',
  'name',
  'originalName',
  'gender',
  'era',
  'civilization',
  'occupation',
  'shortBio',
  'domainName',
  'domainRank',
  'birthYear',
  'deathYear',
  'stats',
  'talents',
  'totalScore',
  'customXp',
  'customGold',
  'drawable',
  'addedVersion',
  'portraitVersion',
  'legacyIds',
  'series',
  'fxPreset',
  'themeVariant',
  'portraitMode',
  'assetKey',
]);

const FULL_MAX_BYTES = 100 * 1024;
const THUMB_MAX_BYTES = 20 * 1024;
const strictMode = process.argv.includes('--strict');

if (!fs.existsSync(MANIFEST_PATH)) {
  console.error(`[validate-special] Missing manifest: ${MANIFEST_PATH}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const errors = [];
const warnings = [];
const seenIds = new Set();
const seenLegacyIds = new Map();
const countedDrawable = { S: 0, A: 0, B: 0, C: 0, D: 0, F: 0, total: 0 };

const chunkPaths = new Set();
for (const rarity of VALID_RARITIES) {
  const chunkEntries = manifest.chunks?.[rarity];
  if (Array.isArray(chunkEntries)) {
    for (const entry of chunkEntries) {
      chunkPaths.add(entry.path);
    }
  } else if (manifest.shards?.[rarity]?.path) {
    chunkPaths.add(manifest.shards[rarity].path);
  }
}

let totalCards = 0;

for (const relPath of chunkPaths) {
  const fullJsonPath = path.join(ROOT, 'public', relPath);
  if (!fs.existsSync(fullJsonPath)) {
    errors.push(`Missing chunk JSON: public/${relPath}`);
    continue;
  }
  const cards = JSON.parse(fs.readFileSync(fullJsonPath, 'utf8'));
  if (!Array.isArray(cards)) {
    errors.push(`Chunk is not an array: public/${relPath}`);
    continue;
  }

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    totalCards += 1;
    const tag = `${relPath}[${i}] (${card?.id ?? 'unknown'})`;

    if (!card || typeof card !== 'object' || Array.isArray(card)) {
      errors.push(`${tag}: entry must be an object`);
      continue;
    }

    for (const k of Object.keys(card)) {
      if (!ALLOWED_KEYS.has(k)) {
        errors.push(`${tag}: unknown key "${k}"`);
      }
    }

    if (typeof card.id !== 'string' || !ID_PATTERN.test(card.id)) {
      errors.push(`${tag}: invalid id`);
    } else if (seenIds.has(card.id)) {
      errors.push(`${tag}: duplicate id "${card.id}"`);
    } else {
      seenIds.add(card.id);
    }

    if (!VALID_RARITIES.has(card.rarity)) {
      errors.push(`${tag}: invalid rarity "${card.rarity}"`);
    }

    if (typeof card.drawable !== 'boolean') {
      errors.push(`${tag}: drawable must be boolean`);
    } else if (card.drawable && VALID_RARITIES.has(card.rarity)) {
      countedDrawable[card.rarity] += 1;
      countedDrawable.total += 1;
    }

    if (card.fxPreset !== undefined && !VALID_FX_PRESETS.has(card.fxPreset)) {
      errors.push(`${tag}: invalid fxPreset "${card.fxPreset}"`);
    }

    if (
      card.portraitMode !== undefined &&
      card.portraitMode !== 'webp' &&
      card.portraitMode !== 'svg-preset'
    ) {
      errors.push(`${tag}: invalid portraitMode "${card.portraitMode}"`);
    }

    if (!Array.isArray(card.talents) || card.talents.length < 1 || card.talents.length > 6) {
      errors.push(`${tag}: talents length must be 1..6`);
    } else {
      for (const t of card.talents) {
        if (!t || typeof t.name !== 'string' || !VALID_TALENT_GRADES.has(t.grade)) {
          errors.push(`${tag}: invalid talent item`);
        }
      }
    }

    if (Array.isArray(card.legacyIds)) {
      for (const oldId of card.legacyIds) {
        if (typeof oldId !== 'string' || !ID_PATTERN.test(oldId)) {
          errors.push(`${tag}: invalid legacyId "${oldId}"`);
        } else if (seenLegacyIds.has(oldId)) {
          warnings.push(`${tag}: duplicate legacyId "${oldId}" (already mapped to ${seenLegacyIds.get(oldId)})`);
        } else {
          seenLegacyIds.set(oldId, card.id);
        }
      }
    }

    if (card.portraitMode !== 'svg-preset' && VALID_RARITIES.has(card.rarity) && typeof card.id === 'string') {
      const assetName = `${card.assetKey || card.id}.webp`;
      const fullImg = path.join(ROOT, 'public/assets/special/full', card.rarity, assetName);
      const thumbImg = path.join(ROOT, 'public/assets/special/thumbs', card.rarity, assetName);

      if (!fs.existsSync(fullImg)) {
        warnings.push(`${tag}: missing full portrait ${path.relative(ROOT, fullImg)}`);
      } else {
        const size = fs.statSync(fullImg).size;
        if (size > FULL_MAX_BYTES) {
          warnings.push(
            `${tag}: full portrait ${(size / 1024).toFixed(1)} KB exceeds ${(FULL_MAX_BYTES / 1024).toFixed(0)} KB`,
          );
        }
      }

      if (!fs.existsSync(thumbImg)) {
        warnings.push(`${tag}: missing thumb portrait ${path.relative(ROOT, thumbImg)}`);
      } else {
        const size = fs.statSync(thumbImg).size;
        if (size > THUMB_MAX_BYTES) {
          warnings.push(
            `${tag}: thumb portrait ${(size / 1024).toFixed(1)} KB exceeds ${(THUMB_MAX_BYTES / 1024).toFixed(0)} KB`,
          );
        }
      }
    }
  }
}

if (manifest.drawableCounts) {
  for (const key of ['S', 'A', 'B', 'C', 'D', 'F', 'total']) {
    const expected = manifest.drawableCounts[key] ?? 0;
    if (expected !== countedDrawable[key]) {
      errors.push(
        `manifest.drawableCounts.${key}=${expected} does not match actual ${countedDrawable[key]}`,
      );
    }
  }
}

console.log(
  `[validate-special] Checked ${totalCards} special cards (${chunkPaths.size} chunks). Errors: ${errors.length}, Warnings: ${warnings.length}`,
);

for (const w of warnings.slice(0, 20)) {
  console.warn(`  [WARN] ${w}`);
}
if (warnings.length > 20) {
  console.warn(`  ... and ${warnings.length - 20} more warnings`);
}
for (const e of errors) {
  console.error(`  [ERROR] ${e}`);
}

if (errors.length > 0 || (strictMode && warnings.length > 0)) {
  process.exit(1);
}
