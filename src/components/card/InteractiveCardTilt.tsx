import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useGameStore } from '../../store/useGameStore';
import { Rarity } from '../../types/card';

interface InteractiveCardTiltProps {
  onClick?: () => void;
  className?: string;
  testId: string;
  rarity: Rarity;
  renderContent: (holoOverlay: ReactNode) => ReactNode;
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

/**
 * 独立 3D 倾角交互外壳：
 * 仅在启用倾斜、非 lite 画质且为完整大图态时启用 rAF 倾角写 CSS 变量，零 React 重渲染。
 */
export function InteractiveCardTilt({
  onClick,
  className = '',
  testId,
  rarity,
  renderContent,
}: InteractiveCardTiltProps) {
  const [supportsFineHover, setSupportsFineHover] = useState<boolean>(getSupportsFineHover);
  const enableTiltByQuality = useGameStore((s) => s.effectiveQuality !== 'lite');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const targetRef = useRef({ rx: 0, ry: 0, hx: 50, hy: 50, lift: 0 });
  const currentRef = useRef({ rx: 0, ry: 0, hx: 50, hy: 50, lift: 0 });
  const rafIdRef = useRef<number | null>(null);
  const hoveringRef = useRef(false);

  useEffect(() => {
    const cb = (val: boolean) => setSupportsFineHover(val);
    fineHoverListeners.add(cb);
    setSupportsFineHover(getSupportsFineHover());
    return () => {
      fineHoverListeners.delete(cb);
    };
  }, []);

  const canTilt = supportsFineHover && enableTiltByQuality;

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!canTilt && rafIdRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
      const el = containerRef.current;
      if (el) {
        el.style.removeProperty('--tilt-rx');
        el.style.removeProperty('--tilt-ry');
        el.style.removeProperty('--tilt-hx');
        el.style.removeProperty('--tilt-hy');
        el.style.removeProperty('--tilt-lift');
      }
    }
  }, [canTilt]);

  const scheduleTick = () => {
    if (rafIdRef.current !== null || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return;
    }

    const step = () => {
      rafIdRef.current = null;
      const el = containerRef.current;
      if (!el) return;

      const t = targetRef.current;
      const c = currentRef.current;
      const lerp = 0.22;

      c.rx += (t.rx - c.rx) * lerp;
      c.ry += (t.ry - c.ry) * lerp;
      c.hx += (t.hx - c.hx) * lerp;
      c.hy += (t.hy - c.hy) * lerp;
      c.lift += (t.lift - c.lift) * lerp;

      el.style.setProperty('--tilt-rx', `${c.rx.toFixed(2)}deg`);
      el.style.setProperty('--tilt-ry', `${c.ry.toFixed(2)}deg`);
      el.style.setProperty('--tilt-hx', `${c.hx.toFixed(1)}%`);
      el.style.setProperty('--tilt-hy', `${c.hy.toFixed(1)}%`);
      el.style.setProperty('--tilt-lift', `${c.lift.toFixed(2)}px`);

      const settled =
        !hoveringRef.current &&
        Math.abs(t.rx - c.rx) < 0.03 &&
        Math.abs(t.ry - c.ry) < 0.03 &&
        Math.abs(t.lift - c.lift) < 0.05;

      if (settled) {
        c.rx = 0;
        c.ry = 0;
        c.lift = 0;
        el.style.setProperty('--tilt-rx', '0deg');
        el.style.setProperty('--tilt-ry', '0deg');
        el.style.setProperty('--tilt-lift', '0px');
        return;
      }

      if (hoveringRef.current || Math.abs(t.rx - c.rx) >= 0.03 || Math.abs(t.ry - c.ry) >= 0.03 || Math.abs(t.lift - c.lift) >= 0.05) {
        rafIdRef.current = window.requestAnimationFrame(step);
      }
    };

    rafIdRef.current = window.requestAnimationFrame(step);
  };

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!canTilt) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    hoveringRef.current = true;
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
    if (!canTilt) return;
    hoveringRef.current = false;
    targetRef.current = { rx: 0, ry: 0, hx: 50, hy: 50, lift: 0 };
    scheduleTick();
  };

  if (!canTilt) {
    return (
      <div
        onClick={onClick}
        data-testid={testId}
        data-rarity={rarity}
        className={className}
      >
        {renderContent(null)}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      data-testid={testId}
      data-rarity={rarity}
      className={`card-tilt-3d ${className}`}
    >
      {renderContent(null)}
    </div>
  );
}
