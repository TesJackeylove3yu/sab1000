import { QUALITY_CONFIGS, QualityConfig, QualityMode, QualityTier } from '../types/quality';

export const QUALITY_STORAGE_KEY = 'hc:v1:quality-mode';

function isValidQualityMode(value: unknown): value is QualityMode {
  return value === 'auto' || value === 'lite' || value === 'balanced' || value === 'ultra';
}

export function detectInitialQualityTier(): QualityTier {
  if (typeof window === 'undefined') {
    return 'balanced';
  }

  try {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return 'lite';
    }
  } catch {
    // 忽略部分旧浏览器 matchMedia 异常
  }

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const cores = typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 4;
  const rawDeviceMemory =
    nav && 'deviceMemory' in nav ? (nav as { deviceMemory?: unknown }).deviceMemory : undefined;
  const mem = typeof rawDeviceMemory === 'number' ? rawDeviceMemory : 4;
  const ua = typeof nav?.userAgent === 'string' ? nav.userAgent : '';
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

  let isCoarsePointer = false;
  try {
    isCoarsePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
  } catch {
    isCoarsePointer = false;
  }
  const isMobileDevice = isMobileUa || isCoarsePointer;

  if (mem <= 2 || cores <= 2) {
    return 'lite';
  }
  if (isMobileDevice) {
    if (mem <= 3 || cores <= 4) {
      return 'lite';
    }
    return 'balanced';
  }

  if (cores >= 8 && mem >= 8) {
    return 'ultra';
  }
  return 'balanced';
}

let memoryFallbackQualityMode: QualityMode = 'auto';

function hasWorkingLocalStorage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ls = window.localStorage;
    return Boolean(
      ls &&
        typeof ls.getItem === 'function' &&
        typeof ls.setItem === 'function',
    );
  } catch {
    return false;
  }
}

export function loadSavedQualityMode(): QualityMode {
  if (!hasWorkingLocalStorage()) {
    return memoryFallbackQualityMode;
  }
  try {
    const raw = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    return isValidQualityMode(raw) ? raw : 'auto';
  } catch {
    return memoryFallbackQualityMode;
  }
}

export function saveQualityMode(mode: QualityMode): void {
  memoryFallbackQualityMode = mode;
  if (!hasWorkingLocalStorage()) {
    return;
  }
  try {
    window.localStorage.setItem(QUALITY_STORAGE_KEY, mode);
  } catch {
    // 无痕模式或存储受限环境忽略
  }
}

export function resolveEffectiveQuality(mode: QualityMode, detectedTier?: QualityTier): QualityTier {
  if (mode !== 'auto') {
    return mode;
  }
  return detectedTier ?? detectInitialQualityTier();
}

export function getQualityConfig(tier: QualityTier): QualityConfig {
  return QUALITY_CONFIGS[tier];
}

export function applyQualityToDom(tier: QualityTier): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.dataset.quality = tier;
}

export function stepDowngradeQuality(tier: QualityTier): QualityTier {
  if (tier === 'ultra') return 'balanced';
  return 'lite';
}

export interface QualityFpsMonitorOptions {
  /** 触发降级的 FPS 阈值，默认 42 */
  minFps?: number;
  /** 每个采样窗口统计的最小耗时（毫秒），默认 1500 */
  windowMs?: number;
  /** 连续低帧率窗口数阈值，默认 2 */
  consecutiveLowWindows?: number;
  /** 最多采集多少个窗口后自动休眠，默认 3（避免空转耗电） */
  maxWindows?: number;
  onDowngrade: () => void;
}

/**
 * 轻量运行期 rAF 帧率采样器：
 * 仅在自动画质且非 lite 档位时启动有限窗口采样，检测到连续低 FPS 时回调降级。
 */
export function startQualityFpsMonitor({
  minFps = 42,
  windowMs = 1500,
  consecutiveLowWindows = 2,
  maxWindows = 3,
  onDowngrade,
}: QualityFpsMonitorOptions): () => void {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    return () => {};
  }

  let rafId: number | null = null;
  let stopped = false;
  let windowStart = 0;
  let lastFrame = 0;
  let frames = 0;
  let lowStreak = 0;
  let windowsDone = 0;

  const stop = () => {
    stopped = true;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const tick = (now: number) => {
    if (stopped) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      windowStart = 0;
      lastFrame = 0;
      frames = 0;
      rafId = window.requestAnimationFrame(tick);
      return;
    }

    if (windowStart === 0) {
      windowStart = now;
      lastFrame = now;
      rafId = window.requestAnimationFrame(tick);
      return;
    }

    const dt = now - lastFrame;
    lastFrame = now;
    // 忽略切后台/调试断点导致的超大间隔
    if (dt > 0 && dt < 500) {
      frames += 1;
    }

    const elapsed = now - windowStart;
    if (elapsed >= windowMs) {
      const fps = frames > 0 ? (frames * 1000) / elapsed : 60;
      windowsDone += 1;
      if (fps < minFps) {
        lowStreak += 1;
        if (lowStreak >= consecutiveLowWindows) {
          onDowngrade();
          stop();
          return;
        }
      } else {
        lowStreak = 0;
      }

      if (windowsDone >= maxWindows) {
        stop();
        return;
      }

      windowStart = now;
      frames = 0;
    }

    rafId = window.requestAnimationFrame(tick);
  };

  rafId = window.requestAnimationFrame(tick);
  return stop;
}
