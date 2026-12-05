export type PortraitFilterMode = 'none' | 'high-contrast' | 'woodcut';

export interface PortraitFilterOptions {
  mode: PortraitFilterMode;
  contrast: number;  // 0.6 ~ 2.4，默认 1.45
  threshold: number; // 60 ~ 200，默认 128
  invert: boolean;   // 反色开关（适配 F 卡暗黑底色）
}

export const DEFAULT_PORTRAIT_FILTER: PortraitFilterOptions = {
  mode: 'none',
  contrast: 1.45,
  threshold: 128,
  invert: false,
};

// 4×4 Bayer 有序抖动矩阵，配合斜线排线呈现版画明暗过渡
const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

/**
 * 纯函数 RGBA 像素滤镜处理器（高对比黑白 / 黑白木刻版画 + 可选反色）。
 * 直接原地修改传入的 Uint8ClampedArray 并返回，便于 Canvas 与 Vitest 共用。
 */
export function applyPortraitFilterToPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: PortraitFilterOptions,
): Uint8ClampedArray {
  const { mode, contrast, threshold, invert } = options;
  if (mode === 'none' && !invert) {
    return data;
  }

  const safeContrast = Number.isFinite(contrast) ? Math.max(0.5, Math.min(3.0, contrast)) : 1.45;
  const safeThreshold = Number.isFinite(threshold) ? Math.max(40, Math.min(220, threshold)) : 128;

  for (let y = 0; y < height; y += 1) {
    const bayerRow = BAYER_4X4[y & 3]!;
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const r = data[idx] ?? 0;
      const g = data[idx + 1] ?? 0;
      const b = data[idx + 2] ?? 0;

      if (mode === 'none') {
        if (invert) {
          data[idx] = 255 - r;
          data[idx + 1] = 255 - g;
          data[idx + 2] = 255 - b;
        }
        continue;
      }

      // 感知灰度 + 围绕阈值中心做对比度拉伸
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const bias = 128 - safeThreshold;
      const contrasted = (luma + bias - 128) * safeContrast + 128;

      let outputByte: number;
      if (mode === 'high-contrast') {
        // S 形高对比铜版灰阶（保留柔和纸墨过渡）
        const norm = Math.max(0, Math.min(1, contrasted / 255));
        const sCurve = norm * norm * (3 - 2 * norm);
        outputByte = clampByte(sCurve * 255);
      } else {
        // woodcut：斜向木刻刀痕与 4×4 有序抖动调制二值墨色
        const bayerNorm = ((bayerRow[x & 3] ?? 0) / 15 - 0.5) * 44;
        const hatchWave = ((x + y) % 4 === 0 ? -10 : 6);
        const inkLevel = contrasted + bayerNorm + hatchWave;
        outputByte = inkLevel >= 128 ? 248 : 18;
      }

      if (invert) {
        outputByte = 255 - outputByte;
      }

      data[idx] = outputByte;
      data[idx + 1] = outputByte;
      data[idx + 2] = outputByte;
    }
  }

  return data;
}

export interface CropTransform {
  offsetX: number; // 相对画布中心的偏移（输出像素坐标）
  offsetY: number;
  zoom: number;    // 1.0 ~ 4.0（1.0 为正好填满 3:4 框）
}

export const PORTRAIT_EXPORT_WIDTH = 600;
export const PORTRAIT_EXPORT_HEIGHT = 800;
export const MAX_PORTRAIT_TARGET_BYTES = 450 * 1024;

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const b64 = dataUrl.slice(commaIdx + 1);
  if (!b64) return 0;
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

/**
 * 计算图片在目标 3:4 画布中以 cover 方式铺满的基础缩放比例与绘制矩形。
 */
export function computePortraitDrawRect(
  imageWidth: number,
  imageHeight: number,
  targetWidth: number,
  targetHeight: number,
  transform: CropTransform,
): { drawX: number; drawY: number; drawW: number; drawH: number } {
  const safeW = Math.max(1, imageWidth);
  const safeH = Math.max(1, imageHeight);
  const coverScale = Math.max(targetWidth / safeW, targetHeight / safeH);
  const effectiveScale = coverScale * Math.max(1, transform.zoom);
  const drawW = safeW * effectiveScale;
  const drawH = safeH * effectiveScale;
  const drawX = (targetWidth - drawW) / 2 + transform.offsetX;
  const drawY = (targetHeight - drawH) / 2 + transform.offsetY;
  return { drawX, drawY, drawW, drawH };
}

/**
 * 将图片按 3:4 裁切与滤镜配置绘制到指定 Canvas 上。
 */
export function renderPortraitToCanvas(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  transform: CropTransform,
  filter: PortraitFilterOptions,
  targetWidth = PORTRAIT_EXPORT_WIDTH,
  targetHeight = PORTRAIT_EXPORT_HEIGHT,
): void {
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.fillStyle = filter.invert ? '#17171c' : '#fafafa';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  const { drawX, drawY, drawW, drawH } = computePortraitDrawRect(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
    targetWidth,
    targetHeight,
    transform,
  );

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, drawX, drawY, drawW, drawH);

  if (filter.mode !== 'none' || filter.invert) {
    const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
    applyPortraitFilterToPixels(imgData.data, targetWidth, targetHeight, filter);
    ctx.putImageData(imgData, 0, 0);
  }
}

export function exportCanvasAsWebpDataUrl(
  canvas: HTMLCanvasElement,
  quality = 0.88,
  maxBytes = MAX_PORTRAIT_TARGET_BYTES,
): string {
  const candidates = Array.from(
    new Set([quality, 0.82, 0.74, 0.65, 0.55, 0.45].filter((q) => q <= quality && q > 0)),
  );
  let latest = canvas.toDataURL('image/webp', quality);
  if (!latest.startsWith('data:image/webp;base64,')) {
    return latest;
  }
  for (const q of candidates) {
    latest = canvas.toDataURL('image/webp', q);
    if (estimateDataUrlBytes(latest) <= maxBytes) {
      return latest;
    }
  }
  return latest;
}
