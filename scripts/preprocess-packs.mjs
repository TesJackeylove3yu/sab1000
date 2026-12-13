#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('d:/gmn/YuanQu_editor/node_modules/sharp');

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'raw-assets', 'packs');
const FULL_OUT_DIR = path.join(ROOT, 'public', 'assets', 'packs', 'full');
const THUMB_OUT_DIR = path.join(ROOT, 'public', 'assets', 'packs', 'thumbs');

// 实图目测校验后的严格映射表
const PACK_SOURCE_MAP = [
  { tier: 'white', file: 'Create_plastic_packaging_product…_489b4a7b.png' },
  { tier: 'green', file: 'Create_colored_card_packaging_va…_dc1e856f.png' },
  { tier: 'blue', file: 'Create_blue_card_packaging_10bede27.png' },
  { tier: 'purple', file: 'Create_purple_card_pack_3e131758.png' },
  { tier: 'gold', file: 'Generating_colored_card_packs_9cb03575.png' },
  { tier: 'orange', file: 'Creating_orange_card_package_34b2917c.png' },
  { tier: 'prismatic', file: 'Creating_iridescent_constellatio…_2ec711d5.png' },
];

const CANONICAL_W = 1752;
const CANONICAL_H = 2336;
const FULL_WIDTH = 480;
const THUMB_WIDTH = 180;

async function main() {
  fs.mkdirSync(FULL_OUT_DIR, { recursive: true });
  fs.mkdirSync(THUMB_OUT_DIR, { recursive: true });

  // 1. 使用高对比度 orange 原图提取统一外围透明蒙版与紧密裁剪框
  const orangePath = path.join(RAW_DIR, 'Creating_orange_card_package_34b2917c.png');
  const { data: refData, info: refInfo } = await sharp(orangePath)
    .resize(CANONICAL_W, CANONICAL_H, { kernel: 'lanczos3' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = refInfo.width;
  const h = refInfo.height;
  const alphaMask = new Uint8Array(w * h);

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const r = refData[idx];
      const g = refData[idx + 1];
      const b = refData[idx + 2];
      const a = refData[idx + 3];
      const isOuterWhite = a < 20 || (r > 250 && g > 250 && b > 250 && a < 200);
      const maskedAlpha = isOuterWhite ? 0 : a;
      alphaMask[y * w + x] = maskedAlpha;
      if (maskedAlpha >= 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const cropLeft = Math.max(0, minX);
  const cropTop = Math.max(0, minY);
  const cropW = maxX - cropLeft + 1;
  const cropH = maxY - cropTop + 1;

  // 计算虚线撕口在紧密裁剪框内的精确纵向比例 TEAR_LINE_RATIO
  const cxStart = cropLeft + Math.floor(cropW * 0.25);
  const cxEnd = cropLeft + Math.floor(cropW * 0.75);
  let bestY = cropTop + Math.floor(cropH * 0.1);
  let lowestLum = Number.POSITIVE_INFINITY;
  for (let y = cropTop + Math.floor(cropH * 0.05); y <= cropTop + Math.floor(cropH * 0.2); y += 1) {
    let sumLum = 0;
    for (let x = cxStart; x <= cxEnd; x += 1) {
      const idx = (y * w + x) * 4;
      sumLum += 0.299 * refData[idx] + 0.587 * refData[idx + 1] + 0.114 * refData[idx + 2];
    }
    const avgLum = sumLum / (cxEnd - cxStart + 1);
    if (avgLum < lowestLum) {
      lowestLum = avgLum;
      bestY = y;
    }
  }
  const tearLineRatio = Number(((bestY - cropTop) / cropH).toFixed(4));
  const fullHeight = Math.round((FULL_WIDTH * cropH) / cropW);
  const thumbHeight = Math.round((THUMB_WIDTH * cropH) / cropW);

  console.log(
    `[preprocess-packs] crop=${cropW}x${cropH} at (${cropLeft},${cropTop}), TEAR_LINE_RATIO=${tearLineRatio}, full=${FULL_WIDTH}x${fullHeight}, thumb=${THUMB_WIDTH}x${thumbHeight}`,
  );

  // 2. 将同一套蒙版与裁剪框套用到全部 7 档卡包，输出双尺寸 WebP
  for (const { tier, file } of PACK_SOURCE_MAP) {
    const srcPath = path.join(RAW_DIR, file);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing raw pack asset: ${srcPath}`);
    }

    const { data: rawBuf } = await sharp(srcPath)
      .resize(CANONICAL_W, CANONICAL_H, { kernel: 'lanczos3' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    // 套用统一 alpha 蒙版，彻底保护白包边缘不被误啃
    for (let p = 0; p < w * h; p += 1) {
      const m = alphaMask[p];
      if (m === 0) {
        rawBuf[p * 4 + 3] = 0;
      } else if (rawBuf[p * 4 + 3] > m) {
        rawBuf[p * 4 + 3] = m;
      }
    }

    const cropped = sharp(rawBuf, {
      raw: { width: w, height: h, channels: 4 },
    }).extract({ left: cropLeft, top: cropTop, width: cropW, height: cropH });

    const fullOut = path.join(FULL_OUT_DIR, `${tier}.webp`);
    const thumbOut = path.join(THUMB_OUT_DIR, `${tier}.webp`);

    await cropped
      .clone()
      .resize(FULL_WIDTH, fullHeight, { kernel: 'lanczos3' })
      .webp({ quality: 86, alphaQuality: 95, effort: 5 })
      .toFile(fullOut);

    await cropped
      .clone()
      .resize(THUMB_WIDTH, thumbHeight, { kernel: 'lanczos3' })
      .webp({ quality: 82, alphaQuality: 92, effort: 5 })
      .toFile(thumbOut);

    const fullKb = (fs.statSync(fullOut).size / 1024).toFixed(1);
    const thumbKb = (fs.statSync(thumbOut).size / 1024).toFixed(1);
    console.log(`  - ${tier}: full=${fullKb} KB, thumb=${thumbKb} KB`);
  }
}

main().catch((err) => {
  console.error('[preprocess-packs] Failed:', err);
  process.exit(1);
});
