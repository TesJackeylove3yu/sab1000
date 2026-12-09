#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FULL_ROOT = path.join(ROOT, 'public/assets/special/full');
const THUMBS_ROOT = path.join(ROOT, 'public/assets/special/thumbs');

const FULL_MAX_BYTES = 100 * 1024;
const THUMB_MAX_BYTES = 20 * 1024;
const FULL_TARGET_DIM = { width: 600, height: 800 };
const THUMB_TARGET_DIM = { width: 240, height: 320 };

const fixMode = process.argv.includes('--fix');
const strictMode = process.argv.includes('--strict');

/**
 * 纯 Node 读取 WebP 文件宽高（支持 VP8 / VP8L / VP8X），零第三方依赖。
 */
function readWebpDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
}

function listWebpFiles(baseDir) {
  const results = [];
  if (!fs.existsSync(baseDir)) return results;
  for (const rarityDir of fs.readdirSync(baseDir)) {
    const absDir = path.join(baseDir, rarityDir);
    if (!fs.statSync(absDir).isDirectory()) continue;
    for (const file of fs.readdirSync(absDir)) {
      if (file.toLowerCase().endsWith('.webp')) {
        results.push({
          rarity: rarityDir,
          file,
          rel: `${rarityDir}/${file}`,
          absPath: path.join(absDir, file),
        });
      }
    }
  }
  return results;
}

function hasFfmpeg() {
  const res = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  return res.status === 0;
}

function runFfmpegResize(srcPath, destPath, width, height, quality) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp.webp`;
  const res = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      srcPath,
      '-vf',
      `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
      '-c:v',
      'libwebp',
      '-quality',
      String(quality),
      tmpPath,
    ],
    { stdio: 'ignore' },
  );
  if (res.status === 0 && fs.existsSync(tmpPath)) {
    fs.renameSync(tmpPath, destPath);
    return true;
  }
  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  return false;
}

const fullFiles = listWebpFiles(FULL_ROOT);
const thumbFiles = listWebpFiles(THUMBS_ROOT);
const thumbByRel = new Map(thumbFiles.map((t) => [t.rel, t]));

const oversizedFull = [];
const oversizedThumb = [];
const oversizedDimFull = [];
const missingThumbs = [];

for (const item of fullFiles) {
  const size = fs.statSync(item.absPath).size;
  const dims = readWebpDimensions(item.absPath);
  if (size > FULL_MAX_BYTES) {
    oversizedFull.push({ rel: item.rel, size, dims });
  }
  if (dims && (dims.width > FULL_TARGET_DIM.width || dims.height > FULL_TARGET_DIM.height)) {
    oversizedDimFull.push({ rel: item.rel, dims });
  }
  if (!thumbByRel.has(item.rel)) {
    missingThumbs.push(item);
  }
}

for (const item of thumbFiles) {
  const size = fs.statSync(item.absPath).size;
  if (size > THUMB_MAX_BYTES) {
    oversizedThumb.push({ rel: item.rel, size });
  }
}

console.log(
  `[check-assets] full=${fullFiles.length}, thumbs=${thumbFiles.length}, missingThumbs=${missingThumbs.length}, oversizedFull(>${FULL_MAX_BYTES / 1024}KB)=${oversizedFull.length}, oversizedThumbs(>${THUMB_MAX_BYTES / 1024}KB)=${oversizedThumb.length}, oversizedDimFull=${oversizedDimFull.length}`,
);

if (oversizedFull.length > 0) {
  console.warn('  Oversized full/*.webp:');
  for (const f of oversizedFull) {
    console.warn(
      `    - ${f.rel}: ${(f.size / 1024).toFixed(1)} KB (${f.dims ? `${f.dims.width}x${f.dims.height}` : 'unknown'})`,
    );
  }
}

if (oversizedThumb.length > 0) {
  console.warn('  Oversized thumbs/*.webp:');
  for (const t of oversizedThumb) {
    console.warn(`    - ${t.rel}: ${(t.size / 1024).toFixed(1)} KB`);
  }
}

if (missingThumbs.length > 0) {
  console.warn('  Missing thumbs/*.webp:');
  for (const m of missingThumbs) {
    console.warn(`    - ${m.rel}`);
  }
}

if (fixMode && (missingThumbs.length > 0 || oversizedFull.length > 0 || oversizedThumb.length > 0)) {
  if (!hasFfmpeg()) {
    console.error('[check-assets] --fix requested, but ffmpeg is not installed on PATH.');
    process.exit(1);
  }
  for (const m of missingThumbs) {
    const dest = path.join(THUMBS_ROOT, m.rel);
    const ok = runFfmpegResize(m.absPath, dest, THUMB_TARGET_DIM.width, THUMB_TARGET_DIM.height, 76);
    console.log(`  [fix] thumb ${m.rel}: ${ok ? 'ok' : 'failed'}`);
  }
  for (const f of oversizedFull) {
    const src = path.join(FULL_ROOT, f.rel);
    const ok = runFfmpegResize(src, src, FULL_TARGET_DIM.width, FULL_TARGET_DIM.height, 78);
    console.log(`  [fix] full ${f.rel}: ${ok ? 'ok' : 'failed'}`);
  }
  for (const t of oversizedThumb) {
    const src = path.join(THUMBS_ROOT, t.rel);
    const ok = runFfmpegResize(src, src, THUMB_TARGET_DIM.width, THUMB_TARGET_DIM.height, 72);
    console.log(`  [fix] thumb ${t.rel}: ${ok ? 'ok' : 'failed'}`);
  }
}

if (
  strictMode &&
  (missingThumbs.length > 0 || oversizedFull.length > 0 || oversizedThumb.length > 0)
) {
  process.exit(1);
}
