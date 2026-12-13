import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type TouchEvent,
} from 'react';
import { Rarity } from '../../types/card';

interface InteractiveCardTiltProps {
  onClick?: () => void;
  className?: string;
  testId: string;
  rarity: Rarity;
  renderContent: (holoOverlay: ReactNode) => ReactNode;
  disabled?: boolean;
  enablePointerHover?: boolean;
  enableTouchDrag?: boolean;
  enableGyro?: boolean;
  dataCardVariant?: string;
}

let cachedFineHover: boolean | null = null;
const fineHoverListeners = new Set<(val: boolean) => void>();
let fineHoverBound = false;

function getSupportsFineHover(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  if (cachedFineHover === null) {
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    cachedFineHover = mq.matches;
    if (!fineHoverBound) {
      fineHoverBound = true;
      mq.addEventListener?.('change', (event) => {
        cachedFineHover = event.matches;
        for (const cb of fineHoverListeners) {
          cb(event.matches);
        }
      });
    }
  }
  return cachedFineHover;
}

interface DeviceOrientationWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function needsIosGyroPermission(): boolean {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return false;
  }
  const ctor = DeviceOrientationEvent as unknown as DeviceOrientationWithPermission;
  return typeof ctor.requestPermission === 'function';
}

/**
 * 独立 3D 倾角交互外壳（双仓库共享纯净组件，禁止引入主游戏 Store）：
 * - 桌面端：鼠标悬停 rAF 3D 倾角 + 反射偏移
 * - 移动端（大图 Spotlight）：默认直接支持手指滑移跟手 3D 倾斜 + 弹性回正，免授权设备静默启用陀螺仪（界面无多余按键）
 * - 开包台主卡包：仅启用鼠标悬停与静默陀螺仪，不绑定触摸拖拽，绝不抢占横向滑动切页
 */
export function InteractiveCardTilt({
  onClick,
  className = '',
  testId,
  rarity,
  renderContent,
  disabled = false,
  enablePointerHover = true,
  enableTouchDrag = false,
  enableGyro = false,
  dataCardVariant,
}: InteractiveCardTiltProps) {
  const [supportsFineHover, setSupportsFineHover] = useState<boolean>(getSupportsFineHover);
  const [silentGyroSupported] = useState<boolean>(() => !needsIosGyroPermission());

  const containerRef = useRef<HTMLDivElement | null>(null);
  const targetRef = useRef({ rx: 0, ry: 0, hx: 50, hy: 50, lift: 0 });
  const currentRef = useRef({ rx: 0, ry: 0, hx: 50, hy: 50, lift: 0 });
  const rafIdRef = useRef<number | null>(null);
  const activeInteractionRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const gyroBaseRef = useRef<{ beta: number; gamma: number } | null>(null);
  const gyroOffsetRef = useRef({ rx: 0, ry: 0, active: false });

  useEffect(() => {
    const cb = (val: boolean) => setSupportsFineHover(val);
    fineHoverListeners.add(cb);
    setSupportsFineHover(getSupportsFineHover());
    return () => {
      fineHoverListeners.delete(cb);
    };
  }, []);

  const hoverEnabled = !disabled && enablePointerHover && supportsFineHover;
  const touchEnabled = !disabled && enableTouchDrag;
  const gyroActive =
    !disabled &&
    enableGyro &&
    silentGyroSupported &&
    typeof window !== 'undefined' &&
    'DeviceOrientationEvent' in window;
  const anyTiltEnabled = hoverEnabled || touchEnabled || gyroActive;

  const scheduleTick = useCallback(() => {
    if (
      rafIdRef.current !== null ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      return;
    }

    const step = () => {
      rafIdRef.current = null;
      const el = containerRef.current;
      if (!el) return;

      const t = targetRef.current;
      const g = gyroOffsetRef.current;
      const c = currentRef.current;
      const lerp = 0.22;

      const targetRx = activeInteractionRef.current ? t.rx : g.active ? g.rx : t.rx;
      const targetRy = activeInteractionRef.current ? t.ry : g.active ? g.ry : t.ry;
      const targetHx = activeInteractionRef.current
        ? t.hx
        : g.active
          ? 50 + g.ry * 3.2
          : t.hx;
      const targetHy = activeInteractionRef.current
        ? t.hy
        : g.active
          ? 50 - g.rx * 3.2
          : t.hy;
      const targetLift = activeInteractionRef.current ? t.lift : 0;

      c.rx += (targetRx - c.rx) * lerp;
      c.ry += (targetRy - c.ry) * lerp;
      c.hx += (targetHx - c.hx) * lerp;
      c.hy += (targetHy - c.hy) * lerp;
      c.lift += (targetLift - c.lift) * lerp;

      el.style.setProperty('--tilt-rx', `${c.rx.toFixed(2)}deg`);
      el.style.setProperty('--tilt-ry', `${c.ry.toFixed(2)}deg`);
      el.style.setProperty('--tilt-hx', `${c.hx.toFixed(1)}%`);
      el.style.setProperty('--tilt-hy', `${c.hy.toFixed(1)}%`);
      el.style.setProperty('--tilt-lift', `${c.lift.toFixed(2)}px`);

      const settled =
        !activeInteractionRef.current &&
        !g.active &&
        Math.abs(targetRx - c.rx) < 0.03 &&
        Math.abs(targetRy - c.ry) < 0.03 &&
        Math.abs(targetLift - c.lift) < 0.05;

      if (settled) {
        c.rx = 0;
        c.ry = 0;
        c.lift = 0;
        el.style.setProperty('--tilt-rx', '0deg');
        el.style.setProperty('--tilt-ry', '0deg');
        el.style.setProperty('--tilt-lift', '0px');
        return;
      }

      if (
        activeInteractionRef.current ||
        g.active ||
        Math.abs(targetRx - c.rx) >= 0.03 ||
        Math.abs(targetRy - c.ry) >= 0.03 ||
        Math.abs(targetLift - c.lift) >= 0.05
      ) {
        rafIdRef.current = window.requestAnimationFrame(step);
      }
    };

    rafIdRef.current = window.requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!anyTiltEnabled) {
      if (rafIdRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      activeInteractionRef.current = false;
      gyroBaseRef.current = null;
      gyroOffsetRef.current = { rx: 0, ry: 0, active: false };
      const el = containerRef.current;
      if (el) {
        el.style.removeProperty('--tilt-rx');
        el.style.removeProperty('--tilt-ry');
        el.style.removeProperty('--tilt-hx');
        el.style.removeProperty('--tilt-hy');
        el.style.removeProperty('--tilt-lift');
      }
    }
  }, [anyTiltEnabled]);

  useEffect(() => {
    if (!gyroActive || typeof window === 'undefined') {
      gyroBaseRef.current = null;
      gyroOffsetRef.current = { rx: 0, ry: 0, active: false };
      return;
    }

    let listening = true;

    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (!listening) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const { beta, gamma } = event;
      if (
        typeof beta !== 'number' ||
        typeof gamma !== 'number' ||
        !Number.isFinite(beta) ||
        !Number.isFinite(gamma)
      ) {
        return;
      }

      if (!gyroBaseRef.current) {
        gyroBaseRef.current = { beta, gamma };
        return;
      }

      let dBeta = beta - gyroBaseRef.current.beta;
      let dGamma = gamma - gyroBaseRef.current.gamma;
      if (Math.abs(dBeta) > 65 || Math.abs(dGamma) > 65) {
        gyroBaseRef.current = { beta, gamma };
        return;
      }

      dBeta = Math.max(-22, Math.min(22, dBeta));
      dGamma = Math.max(-22, Math.min(22, dGamma));

      const nextRx = -(dBeta / 22) * 8;
      const nextRy = (dGamma / 22) * 8;
      const prev = gyroOffsetRef.current;
      gyroOffsetRef.current = {
        rx: prev.rx + (nextRx - prev.rx) * 0.25,
        ry: prev.ry + (nextRy - prev.ry) * 0.25,
        active: true,
      };
      scheduleTick();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        gyroBaseRef.current = null;
        gyroOffsetRef.current = { rx: 0, ry: 0, active: false };
      }
    };

    window.addEventListener('deviceorientation', handleOrientation, true);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      listening = false;
      window.removeEventListener('deviceorientation', handleOrientation, true);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      gyroBaseRef.current = null;
      gyroOffsetRef.current = { rx: 0, ry: 0, active: false };
    };
  }, [gyroActive, scheduleTick]);

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!hoverEnabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    activeInteractionRef.current = true;
    targetRef.current = {
      rx: (0.5 - py) * 9,
      ry: (px - 0.5) * 9,
      hx: px * 100,
      hy: py * 100,
      lift: -4,
    };
    scheduleTick();
  };

  const handleMouseLeave = () => {
    if (!hoverEnabled) return;
    activeInteractionRef.current = false;
    targetRef.current = { rx: 0, ry: 0, hx: 50, hy: 50, lift: 0 };
    scheduleTick();
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (!touchEnabled) return;
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY, moved: false };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (!touchEnabled) return;
    const t = e.touches[0];
    const start = touchStartRef.current;
    if (!t || !start) return;

    if (!start.moved && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 6) {
      start.moved = true;
    }
    if (!start.moved) return;

    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = Math.max(0, Math.min(1, (t.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (t.clientY - rect.top) / rect.height));
    activeInteractionRef.current = true;
    targetRef.current = {
      rx: (0.5 - py) * 12,
      ry: (px - 0.5) * 12,
      hx: px * 100,
      hy: py * 100,
      lift: -3,
    };
    scheduleTick();
  };

  const handleTouchEnd = () => {
    if (!touchEnabled) return;
    touchStartRef.current = null;
    activeInteractionRef.current = false;
    targetRef.current = { rx: 0, ry: 0, hx: 50, hy: 50, lift: 0 };
    scheduleTick();
  };

  const variantProps = dataCardVariant ? { 'data-card-variant': dataCardVariant } : {};

  if (!anyTiltEnabled) {
    return (
      <div
        onClick={onClick}
        data-testid={testId}
        data-rarity={rarity}
        {...variantProps}
        className={className}
      >
        {renderContent(null)}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseMove={hoverEnabled ? handleMouseMove : undefined}
      onMouseLeave={hoverEnabled ? handleMouseLeave : undefined}
      onTouchStart={touchEnabled ? handleTouchStart : undefined}
      onTouchMove={touchEnabled ? handleTouchMove : undefined}
      onTouchEnd={touchEnabled ? handleTouchEnd : undefined}
      onTouchCancel={touchEnabled ? handleTouchEnd : undefined}
      onClick={onClick}
      data-testid={testId}
      data-rarity={rarity}
      {...variantProps}
      className={`card-tilt-3d ${touchEnabled ? 'touch-none' : ''} ${className}`}
    >
      {renderContent(null)}
    </div>
  );
}
