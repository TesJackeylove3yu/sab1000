import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type PointerEvent } from 'react';
import { Check, ClipboardPaste, ImagePlus, RotateCcw, Sparkles, Upload, X } from 'lucide-react';
import { readImageFileFromNavigatorClipboard } from './clipboardImage';
import {
  CropTransform,
  DEFAULT_PORTRAIT_FILTER,
  estimateDataUrlBytes,
  exportCanvasAsWebpDataUrl,
  MAX_PORTRAIT_TARGET_BYTES,
  PORTRAIT_EXPORT_HEIGHT,
  PORTRAIT_EXPORT_WIDTH,
  PortraitFilterMode,
  PortraitFilterOptions,
  renderPortraitToCanvas,
} from './portraitFilters';

interface PortraitCropperModalProps {
  open: boolean;
  cardName: string;
  cardId: string;
  rarity: 'S' | 'F';
  initialImageUrl?: string | null;
  externalImageFile?: File | null;
  onClose: () => void;
  onConfirm: (webpDataUrl: string) => void;
}

const DEFAULT_TRANSFORM: CropTransform = {
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
};

const FILTER_MODE_OPTIONS: Array<{ value: PortraitFilterMode; label: string; desc: string }> = [
  { value: 'none', label: '原图彩色', desc: '保留原始色彩与影调' },
  { value: 'high-contrast', label: '高对比黑白', desc: '铜版灰阶，强化明暗轮廓' },
  { value: 'woodcut', label: '黑白木刻版画', desc: '刀刻排线与锐利黑白墨感' },
];

export function PortraitCropperModal({
  open,
  cardName,
  cardId,
  rarity,
  initialImageUrl,
  externalImageFile,
  onClose,
  onConfirm,
}: PortraitCropperModalProps) {
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [transform, setTransform] = useState<CropTransform>(DEFAULT_TRANSFORM);
  const [filter, setFilter] = useState<PortraitFilterOptions>(DEFAULT_PORTRAIT_FILTER);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originOffsetX: number;
    originOffsetY: number;
  } | null>(null);

  const revokeOwnedObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      objectUrlRef.current = null;
    }
  }, []);

  const loadLocalImageFile = useCallback(
    (file: File) => {
      const lowerName = file.name.toLowerCase();
      const lowerType = file.type.toLowerCase();
      if (
        /^(image\/(heic|heif|tiff|bmp|x-ms-bmp))$/.test(lowerType) ||
        /\.(heic|heif|tif|tiff|bmp)$/i.test(lowerName)
      ) {
        setLoadError('不支持 HEIC / TIFF / BMP 格式（iOS/移动端兼容性差），请先转为 PNG / JPG / WebP 或截图后按 Ctrl+V 粘贴');
        return;
      }
      if (!lowerType.startsWith('image/')) {
        setLoadError('请选择图片文件（PNG / JPG / WebP 等）');
        return;
      }
      revokeOwnedObjectUrl();
      const nextUrl = URL.createObjectURL(file);
      objectUrlRef.current = nextUrl;
      setSourceUrl(nextUrl);
      setTransform(DEFAULT_TRANSFORM);
      setLoadError(null);
    },
    [revokeOwnedObjectUrl],
  );

  useEffect(() => {
    if (!open) {
      revokeOwnedObjectUrl();
      setLoadedImage(null);
      setSourceUrl(null);
      setLoadError(null);
      return;
    }

    setTransform(DEFAULT_TRANSFORM);
    setFilter({
      ...DEFAULT_PORTRAIT_FILTER,
      invert: false,
    });
    setLoadError(null);
    if (externalImageFile) {
      loadLocalImageFile(externalImageFile);
    } else if (initialImageUrl) {
      setSourceUrl(initialImageUrl);
    } else {
      setSourceUrl(null);
    }
  }, [open, initialImageUrl, externalImageFile, revokeOwnedObjectUrl, loadLocalImageFile]);

  useEffect(() => {
    return () => {
      revokeOwnedObjectUrl();
    };
  }, [revokeOwnedObjectUrl]);

  useEffect(() => {
    if (!open || !sourceUrl) {
      setLoadedImage(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    if (/^https?:\/\//i.test(sourceUrl)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (cancelled) return;
      setLoadedImage(img);
      setLoadError(null);
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadedImage(null);
      setLoadError('图片读取失败，请上传有效的 PNG / JPG / WebP 图片');
    };
    img.src = sourceUrl;

    return () => {
      cancelled = true;
    };
  }, [open, sourceUrl]);

  useEffect(() => {
    if (!open || !loadedImage || !canvasRef.current) return;
    renderPortraitToCanvas(
      canvasRef.current,
      loadedImage,
      transform,
      filter,
      PORTRAIT_EXPORT_WIDTH,
      PORTRAIT_EXPORT_HEIGHT,
    );
  }, [open, loadedImage, transform, filter]);

  const handleFile = (file: File) => {
    loadLocalImageFile(file);
  };

  const handleClipboardButtonClick = async () => {
    const res = await readImageFileFromNavigatorClipboard();
    if (res.ok) {
      loadLocalImageFile(res.file);
    } else {
      setLoadError(res.error);
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFile(file);
    }
    e.target.value = '';
  };

  const handleDropFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFile(file);
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!loadedImage || !canvasRef.current) return;
    canvasRef.current.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originOffsetX: transform.offsetX,
      originOffsetY: transform.offsetY,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = rect.width > 0 ? PORTRAIT_EXPORT_WIDTH / rect.width : 1;
    const scaleY = rect.height > 0 ? PORTRAIT_EXPORT_HEIGHT / rect.height : 1;
    const dx = (e.clientX - drag.startX) * scaleX;
    const dy = (e.clientY - drag.startY) * scaleY;
    setTransform((prev) => ({
      ...prev,
      offsetX: drag.originOffsetX + dx,
      offsetY: drag.originOffsetY + dy,
    }));
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
    }
  };

  const handleConfirmCrop = () => {
    if (!loadedImage || !canvasRef.current) return;
    renderPortraitToCanvas(
      canvasRef.current,
      loadedImage,
      transform,
      filter,
      PORTRAIT_EXPORT_WIDTH,
      PORTRAIT_EXPORT_HEIGHT,
    );
    const dataUrl = exportCanvasAsWebpDataUrl(
      canvasRef.current,
      0.88,
      MAX_PORTRAIT_TARGET_BYTES,
    );
    if (!dataUrl.startsWith('data:image/webp;base64,')) {
      setLoadError('当前浏览器不支持导出 WebP 图片，请使用现代 Chromium / Firefox 浏览器');
      return;
    }
    if (estimateDataUrlBytes(dataUrl) > 500 * 1024) {
      setLoadError('导出图片体积仍超过 500KB，请放大裁剪区域或降低画面噪点后重试');
      return;
    }
    onConfirm(dataUrl);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="人物立绘 3:4 裁切与滤镜"
      data-testid="portrait-cropper-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-[820px] flex-col overflow-hidden rounded-xl border border-white/15 bg-[#1b1c20] text-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold">
              人物立绘 3:4 裁切与风格滤镜 — <span className="font-songti-name">{cardName || '未命名'}</span>
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              导出规格：600×800 WebP（自动压缩至 &lt;450KB）· 目标 <code className="text-sky-300">public/assets/celebrities/{cardId || '{id}'}.webp</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭立绘裁切器"
            className="cursor-pointer rounded-[7px] p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-[320px_1fr]">
          {/* 左侧：3:4 交互裁切框 */}
          <div className="flex flex-col items-center gap-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={handleDropFile}
              className={`relative aspect-[3/4] w-[280px] overflow-hidden rounded-lg border-2 transition sm:w-[300px] ${
                isDraggingFile
                  ? 'border-sky-400 bg-sky-500/10'
                  : 'border-white/25 bg-[#111215]'
              }`}
            >
              {loadedImage ? (
                <canvas
                  ref={canvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onWheel={(e) => {
                    e.preventDefault();
                    const delta = e.deltaY < 0 ? 0.1 : -0.1;
                    setTransform((prev) => ({
                      ...prev,
                      zoom: Math.max(1, Math.min(4, Number((prev.zoom + delta).toFixed(2)))),
                    }));
                  }}
                  data-testid="portrait-crop-canvas"
                  className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 p-4 text-center text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200"
                >
                  <ImagePlus className="h-9 w-9 text-zinc-500" />
                  <span className="text-xs font-medium">点击上传 / 拖拽 / Ctrl+V 粘贴图片</span>
                  <span className="text-[11px] text-zinc-500">支持 JPG / PNG / WebP / 剪贴板截图</span>
                </button>
              )}

              {/* 三分辅助线（仅视觉参考） */}
              {loadedImage && (
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  <div className="border-r border-b border-white/15" />
                  <div className="border-r border-b border-white/15" />
                  <div className="border-b border-white/15" />
                  <div className="border-r border-b border-white/15" />
                  <div className="border-r border-b border-white/15" />
                  <div className="border-b border-white/15" />
                  <div className="border-r border-white/15" />
                  <div className="border-r border-white/15" />
                  <div />
                </div>
              )}
            </div>

            <div className="flex w-full max-w-[300px] flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileInputChange}
                className="hidden"
                data-testid="portrait-file-input"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border border-white/15 bg-white/8 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/15"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{loadedImage ? '更换图片' : '选择文件'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleClipboardButtonClick()}
                data-testid="cropper-clipboard-paste-btn"
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>剪贴板粘贴</span>
              </button>
              <button
                type="button"
                onClick={() => setTransform(DEFAULT_TRANSFORM)}
                disabled={!loadedImage}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-white/15 bg-white/5 px-2.5 py-2 text-xs text-zinc-300 transition hover:bg-white/12 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置</span>
              </button>
            </div>

            {loadError && (
              <p className="w-full max-w-[300px] rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {loadError}
              </p>
            )}
          </div>

          {/* 右侧：缩放与滤镜控制 */}
          <div className="flex flex-col gap-4">
            <section className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
              <h3 className="text-xs font-semibold text-zinc-200">裁切缩放与位置</h3>
              <p className="mt-1 text-[11px] text-zinc-400">
                在左侧 3:4 画框内拖拽平移构图，滚轮或拖动滑块缩放。
              </p>
              <div className="mt-3 flex items-center gap-3">
                <span className="w-12 text-xs text-zinc-400">缩放</span>
                <input
                  type="range"
                  min="1"
                  max="4"
                  step="0.02"
                  value={transform.zoom}
                  disabled={!loadedImage}
                  onChange={(e) =>
                    setTransform((prev) => ({
                      ...prev,
                      zoom: Number(e.target.value),
                    }))
                  }
                  className="flex-1 accent-sky-400"
                />
                <span className="w-12 text-right text-xs font-semibold tabular-nums">
                  {transform.zoom.toFixed(2)}x
                </span>
              </div>
            </section>

            <section className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-zinc-200">风格滤镜</h3>
                {rarity === 'F' && (
                  <span className="inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300">
                    <Sparkles className="h-3 w-3" />
                    F 卡可勾选下方「反色」适配暗黑卡面
                  </span>
                )}
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {FILTER_MODE_OPTIONS.map((opt) => {
                  const active = filter.mode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFilter((prev) => ({ ...prev, mode: opt.value }))}
                      data-testid={`filter-mode-${opt.value}`}
                      className={`cursor-pointer rounded-[7px] border p-2.5 text-left transition ${
                        active
                          ? 'border-sky-400 bg-sky-500/15 text-white'
                          : 'border-white/10 bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-400">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>

              {filter.mode !== 'none' && (
                <div className="mt-4 space-y-3 border-t border-white/10 pt-3">
                  <div className="flex items-center gap-3">
                    <span className="w-16 text-xs text-zinc-400">对比度</span>
                    <input
                      type="range"
                      min="0.8"
                      max="2.5"
                      step="0.05"
                      value={filter.contrast}
                      onChange={(e) =>
                        setFilter((prev) => ({
                          ...prev,
                          contrast: Number(e.target.value),
                        }))
                      }
                      className="flex-1 accent-sky-400"
                    />
                    <span className="w-12 text-right text-xs tabular-nums">
                      {filter.contrast.toFixed(2)}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="w-16 text-xs text-zinc-400">黑白阈值</span>
                    <input
                      type="range"
                      min="60"
                      max="200"
                      step="1"
                      value={filter.threshold}
                      onChange={(e) =>
                        setFilter((prev) => ({
                          ...prev,
                          threshold: Number(e.target.value),
                        }))
                      }
                      className="flex-1 accent-sky-400"
                    />
                    <span className="w-12 text-right text-xs tabular-nums">
                      {filter.threshold}
                    </span>
                  </div>
                </div>
              )}

              <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-[7px] border border-white/12 bg-black/25 px-3 py-2.5 transition hover:border-white/25">
                <input
                  type="checkbox"
                  checked={filter.invert}
                  onChange={(e) =>
                    setFilter((prev) => ({
                      ...prev,
                      invert: e.target.checked,
                    }))
                  }
                  data-testid="filter-invert-checkbox"
                  className="h-4 w-4 accent-sky-400"
                />
                <div>
                  <div className="text-xs font-medium text-white">反色（适配 F 卡暗黑底色）</div>
                  <div className="text-[11px] text-zinc-400">
                    将像素明暗反转，黑白木刻配合反色可获得黑底白线条效果
                  </div>
                </div>
              </label>
            </section>
          </div>
        </div>

        <footer className="flex items-center justify-end gap-2.5 border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-[7px] border border-white/15 bg-transparent px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/10"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirmCrop}
            disabled={!loadedImage}
            data-testid="confirm-portrait-crop-btn"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-sky-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" />
            <span>应用裁切（待保存写入 .webp）</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
