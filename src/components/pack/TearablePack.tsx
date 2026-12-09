import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { ChevronRight, Sparkles } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { PACK_CONFIG_MAP } from '../../data/packs';
import { resolveFxPresetForPackTier } from '../../engine/fxPresets';
import { emitFx } from '../../services/fxBus';
import { playTearProgress, playTearRip } from '../../services/sfx';
import { useGameStore } from '../../store/useGameStore';
import { PackTier } from '../../types/card';

interface TearablePackProps {
  tier: PackTier;
  stock: number;
  onTearOpen: () => void;
  disabled?: boolean;
}

interface PackThemeStyle {
  shellGradient: string;
  sealGradient: string;
  borderColor: string;
  accentRingClass: string;
  isLightBody: boolean;
}

const PACK_THEME_STYLES: Readonly<Record<PackTier, PackThemeStyle>> = {
  white: {
    shellGradient: 'from-slate-100 via-white to-slate-200',
    sealGradient: 'from-slate-300 via-slate-100 to-slate-300 text-slate-800',
    borderColor: 'border-slate-300',
    accentRingClass: 'ring-1 ring-slate-200/40',
    isLightBody: true,
  },
  green: {
    shellGradient: 'from-emerald-900 via-emerald-700 to-teal-900',
    sealGradient: 'from-emerald-300 via-emerald-100 to-emerald-400 text-emerald-950',
    borderColor: 'border-emerald-400/70',
    accentRingClass: 'ring-1 ring-emerald-300/35',
    isLightBody: false,
  },
  blue: {
    shellGradient: 'from-blue-950 via-blue-800 to-indigo-950',
    sealGradient: 'from-sky-300 via-blue-100 to-blue-400 text-blue-950',
    borderColor: 'border-blue-400/75',
    accentRingClass: 'ring-1 ring-sky-300/35',
    isLightBody: false,
  },
  purple: {
    shellGradient: 'from-purple-950 via-violet-800 to-fuchsia-950',
    sealGradient: 'from-fuchsia-300 via-purple-100 to-violet-400 text-purple-950',
    borderColor: 'border-purple-400/75',
    accentRingClass: 'ring-1 ring-fuchsia-300/35',
    isLightBody: false,
  },
  gold: {
    shellGradient: 'from-amber-950 via-yellow-700 to-amber-900',
    sealGradient: 'from-amber-200 via-yellow-100 to-amber-400 text-amber-950',
    borderColor: 'border-amber-300/85',
    accentRingClass: 'ring-1 ring-amber-200/45',
    isLightBody: false,
  },
  orange: {
    shellGradient: 'from-orange-950 via-orange-700 to-red-950',
    sealGradient: 'from-orange-200 via-amber-100 to-orange-400 text-orange-950',
    borderColor: 'border-orange-400/85',
    accentRingClass: 'ring-1 ring-orange-300/45',
    isLightBody: false,
  },
  prismatic: {
    shellGradient: 'from-slate-950 via-indigo-950 to-slate-900',
    sealGradient: 'from-pink-200 via-sky-100 to-amber-200 text-slate-950',
    borderColor: 'border-sky-300/90',
    accentRingClass: 'ring-1 ring-sky-300/55',
    isLightBody: false,
  },
};

export function TearablePack({ tier, stock, onTearOpen, disabled = false }: TearablePackProps) {
  const cfg = PACK_CONFIG_MAP[tier];
  const theme = PACK_THEME_STYLES[tier];
  const canOpen = stock > 0 && !disabled;

  const { isPackActive, isLiteQuality } = useGameStore(
    useShallow((s) => ({
      isPackActive: s.activeTab === 'pack',
      isLiteQuality: s.effectiveQuality === 'lite',
    })),
  );

  const [isTearingOut, setIsTearingOut] = useState(false);
  const [isTouchingSeal, setIsTouchingSeal] = useState(false);

  const sealRef = useRef<HTMLDivElement | null>(null);
  const intactLayerRef = useRef<HTMLDivElement | null>(null);
  const dragOriginX = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const movedSignificantly = useRef(false);
  const completedRef = useRef(false);
  const progressRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const completeTimerRef = useRef<number | null>(null);

  const applyTearDom = (progress: number) => {
    const pct = Math.round(progress * 100);
    if (sealRef.current) {
      sealRef.current.dataset.tearProgress = String(pct);
    }
    const layer = intactLayerRef.current;
    if (layer) {
      const clipValue = `inset(0 0 0 ${pct}%)`;
      layer.style.clipPath = clipValue;
      (layer.style as CSSStyleDeclaration & { webkitClipPath?: string }).webkitClipPath = clipValue;
    }
  };

  const cancelPendingRaf = () => {
    if (rafIdRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  };

  const scheduleTearDomUpdate = () => {
    if (
      rafIdRef.current !== null ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        applyTearDom(progressRef.current);
      }
      return;
    }
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      applyTearDom(progressRef.current);
    });
  };

  useEffect(() => {
    return () => {
      cancelPendingRaf();
      if (completeTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(completeTimerRef.current);
        completeTimerRef.current = null;
      }
    };
  }, []);

  const triggerComplete = () => {
    if (completedRef.current || !canOpen) return;
    completedRef.current = true;
    isDraggingRef.current = false;
    cancelPendingRaf();
    progressRef.current = 1;
    applyTearDom(1);
    setIsTearingOut(true);
    playTearRip();

    const rect = sealRef.current?.getBoundingClientRect();
    const originX = rect && rect.width > 0 ? rect.left + rect.width * 0.5 : undefined;
    const originY = rect && rect.height > 0 ? rect.top + rect.height * 0.5 : undefined;
    emitFx({
      preset: resolveFxPresetForPackTier(tier),
      originX,
      originY,
      kind: 'tear',
    });

    completeTimerRef.current = window.setTimeout(() => {
      completeTimerRef.current = null;
      onTearOpen();
      completedRef.current = false;
      setIsTearingOut(false);
      progressRef.current = 0;
      applyTearDom(0);
    }, 210);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!canOpen || isTearingOut) return;

    const clientX = Number.isFinite(e.clientX) ? e.clientX : 0;
    dragOriginX.current = clientX;
    isDraggingRef.current = true;
    movedSignificantly.current = false;
    setIsTouchingSeal(true);

    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // jsdom 或部分触控设备不支持时忽略
      }
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!isDraggingRef.current || dragOriginX.current === null || !canOpen || isTearingOut) return;

    const clientX = Number.isFinite(e.clientX) ? e.clientX : dragOriginX.current;
    const width = sealRef.current?.getBoundingClientRect().width ?? 220;
    const effectiveWidth = Math.max(120, width * 0.78);
    const deltaX = Math.max(0, clientX - dragOriginX.current);

    if (deltaX > 8) {
      movedSignificantly.current = true;
    }

    const nextProgress = Math.min(1, deltaX / effectiveWidth);
    progressRef.current = nextProgress;
    playTearProgress(nextProgress);

    if (nextProgress >= 0.72) {
      triggerComplete();
      return;
    }
    scheduleTearDomUpdate();
  };

  const handlePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setIsTouchingSeal(false);
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    dragOriginX.current = null;

    if (!completedRef.current && progressRef.current < 0.72) {
      cancelPendingRaf();
      progressRef.current = 0;
      applyTearDom(0);
    }
  };

  const handleSealClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!canOpen || isTearingOut) return;
    if (movedSignificantly.current) {
      movedSignificantly.current = false;
      return;
    }
    triggerComplete();
  };

  const isPrismatic = tier === 'prismatic';
  const showIdleArrow = canOpen && !isTouchingSeal && !isTearingOut && isPackActive;
  const allowFoilAnim = isPackActive && !isLiteQuality;

  const initialClipStyle: CSSProperties = {
    clipPath: 'inset(0 0 0 0%)',
    WebkitClipPath: 'inset(0 0 0 0%)',
  };

  return (
    <div className="flex flex-col items-center">
      <div
        className={`relative w-[min(66vw,286px)] select-none transition-[transform,opacity] duration-200 ease-out ${
          isTearingOut ? 'scale-[1.04] -translate-y-3 opacity-15' : 'scale-100 translate-y-0 opacity-100'
        } ${canOpen ? '' : 'opacity-70'}`}
        data-testid="tearable-pack"
        data-tier={tier}
      >
        {/* 顶部可撕开封口条（保持绝对水平，无文字无图标，rAF 直写 clipPath 擦除） */}
        <div
          ref={sealRef}
          role="button"
          tabIndex={canOpen ? 0 : -1}
          aria-label={`向右拖拽或点击撕开 ${cfg.label}`}
          data-testid="pack-tear-zone"
          data-tear-progress={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onTouchStart={(e) => {
            e.stopPropagation();
            if (canOpen) setIsTouchingSeal(true);
          }}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => {
            e.stopPropagation();
            setIsTouchingSeal(false);
          }}
          onClick={handleSealClick}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && canOpen) {
              e.preventDefault();
              triggerComplete();
            }
          }}
          className={`relative z-20 flex h-11 w-full touch-none items-center justify-center overflow-hidden rounded-t-[7px] rounded-b-none border-2 border-b-0 bg-[#121216] ${theme.borderColor} ${
            canOpen ? 'cursor-grab active:cursor-grabbing' : 'cursor-not-allowed'
          }`}
        >
          {/* 左侧已撕过区域的深暗渐隐底衬 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/95 via-black/75 to-black/35"
          />

          {/* 水平擦除层：随着撕开进度从左向右裁切消失，始终绝对水平 */}
          <div
            ref={intactLayerRef}
            aria-hidden="true"
            data-testid="pack-tear-intact-layer"
            style={initialClipStyle}
            className={`pointer-events-none absolute inset-0 bg-gradient-to-r transition-[clip-path] ${
              isTearingOut ? 'duration-180 ease-out' : 'duration-75 ease-linear'
            } ${theme.sealGradient} ${isPrismatic && allowFoilAnim ? 'pack-prismatic-foil' : ''}`}
          >
            {/* 锯齿撕线纹理 */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] border-b-2 border-dashed border-current/45"
            />
          </div>

          {/* 周期性低不透明度小箭头提示（高度 <= 撕开栏 1/5 = 8px，触碰即隐） */}
          {showIdleArrow && (
            <span
              aria-hidden="true"
              data-testid="pack-tear-guide-arrow"
              className="pack-guide-arrow pointer-events-none relative z-10 flex items-center justify-center"
            >
              <ChevronRight className="h-[7px] w-[7px] stroke-[2.5]" />
            </span>
          )}
        </div>

        {/* 卡包主体（2:3 金属箔封袋，移除重型投影，保留轻边框与硬件合成箔光） */}
        <div
          className={`relative aspect-[2/2.82] w-full overflow-hidden rounded-t-none rounded-b-[7px] border-2 bg-gradient-to-br p-5 ${theme.borderColor} ${theme.shellGradient} ${theme.accentRingClass}`}
        >
          {/* 卡包全息反光斜纹（伪元素 translate3d 硬件合成；lite 或后台自动关闭） */}
          {allowFoilAnim && (
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 ${
                isPrismatic ? 'pack-foil-sheen opacity-90' : 'pack-foil-sheen opacity-65'
              }`}
            />
          )}

          {/* 边缘压痕线 */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-2.5 rounded-[5px] border ${
              theme.isLightBody ? 'border-slate-400/45' : 'border-white/22'
            }`}
          />

          <div className="relative z-10 flex h-full flex-col items-center justify-center text-center">
            <div className="flex flex-col items-center gap-3">
              <div
                className={`flex h-20 w-20 items-center justify-center rounded-[7px] border ${
                  theme.isLightBody
                    ? 'border-slate-400/50 bg-slate-900/5 text-slate-700'
                    : 'border-white/25 bg-white/10 text-white'
                }`}
              >
                <Sparkles className="h-9 w-9" />
              </div>

              <h3
                className={`text-2xl font-bold tracking-wider ${
                  theme.isLightBody ? 'text-slate-900' : 'text-white'
                }`}
              >
                {cfg.label}
              </h3>
            </div>
          </div>
        </div>
      </div>

      <p
        data-testid="pack-remaining-stock"
        className="mt-3 text-center text-xs text-neutral-300 tabular-nums"
      >
        剩余 {stock}
      </p>
    </div>
  );
}
