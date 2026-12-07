import { useRef, useState, type PointerEvent } from 'react';
import { motion } from 'framer-motion';
import { ChevronRight, Sparkles } from 'lucide-react';
import { PACK_CONFIG_MAP } from '../../data/packs';
import { playTearProgress, playTearRip } from '../../services/sfx';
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
  glowClass: string;
  isLightBody: boolean;
}

const PACK_THEME_STYLES: Readonly<Record<PackTier, PackThemeStyle>> = {
  white: {
    shellGradient: 'from-slate-100 via-white to-slate-200',
    sealGradient: 'from-slate-300 via-slate-100 to-slate-300 text-slate-800',
    borderColor: 'border-slate-300',
    glowClass: 'shadow-[0_18px_45px_-12px_rgba(226,232,240,0.45)]',
    isLightBody: true,
  },
  green: {
    shellGradient: 'from-emerald-900 via-emerald-700 to-teal-900',
    sealGradient: 'from-emerald-300 via-emerald-100 to-emerald-400 text-emerald-950',
    borderColor: 'border-emerald-400/70',
    glowClass: 'shadow-[0_20px_48px_-12px_rgba(16,185,129,0.5)]',
    isLightBody: false,
  },
  blue: {
    shellGradient: 'from-blue-950 via-blue-800 to-indigo-950',
    sealGradient: 'from-sky-300 via-blue-100 to-blue-400 text-blue-950',
    borderColor: 'border-blue-400/75',
    glowClass: 'shadow-[0_20px_48px_-12px_rgba(59,130,246,0.55)]',
    isLightBody: false,
  },
  purple: {
    shellGradient: 'from-purple-950 via-violet-800 to-fuchsia-950',
    sealGradient: 'from-fuchsia-300 via-purple-100 to-violet-400 text-purple-950',
    borderColor: 'border-purple-400/75',
    glowClass: 'shadow-[0_20px_50px_-10px_rgba(168,85,247,0.55)]',
    isLightBody: false,
  },
  gold: {
    shellGradient: 'from-amber-950 via-yellow-700 to-amber-900',
    sealGradient: 'from-amber-200 via-yellow-100 to-amber-400 text-amber-950',
    borderColor: 'border-amber-300/85',
    glowClass: 'shadow-[0_22px_54px_-10px_rgba(234,179,8,0.58)]',
    isLightBody: false,
  },
  orange: {
    shellGradient: 'from-orange-950 via-orange-700 to-red-950',
    sealGradient: 'from-orange-200 via-amber-100 to-orange-400 text-orange-950',
    borderColor: 'border-orange-400/85',
    glowClass: 'shadow-[0_22px_54px_-10px_rgba(249,115,22,0.6)]',
    isLightBody: false,
  },
  prismatic: {
    shellGradient: 'from-slate-950 via-indigo-950 to-slate-900',
    sealGradient: 'from-pink-200 via-sky-100 to-amber-200 text-slate-950',
    borderColor: 'border-sky-300/90',
    glowClass: 'shadow-[0_22px_62px_-8px_rgba(56,189,248,0.65)]',
    isLightBody: false,
  },
};

export function TearablePack({ tier, stock, onTearOpen, disabled = false }: TearablePackProps) {
  const cfg = PACK_CONFIG_MAP[tier];
  const theme = PACK_THEME_STYLES[tier];
  const canOpen = stock > 0 && !disabled;

  const [tearProgress, setTearProgress] = useState(0);
  const [isTearingOut, setIsTearingOut] = useState(false);
  const [isTouchingSeal, setIsTouchingSeal] = useState(false);

  const sealRef = useRef<HTMLDivElement | null>(null);
  const dragOriginX = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const movedSignificantly = useRef(false);
  const completedRef = useRef(false);

  const triggerComplete = () => {
    if (completedRef.current || !canOpen) return;
    completedRef.current = true;
    isDraggingRef.current = false;
    setTearProgress(1);
    setIsTearingOut(true);
    playTearRip();

    window.setTimeout(() => {
      onTearOpen();
      completedRef.current = false;
      setIsTearingOut(false);
      setTearProgress(0);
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
    setTearProgress(nextProgress);
    playTearProgress(nextProgress);

    if (nextProgress >= 0.72) {
      triggerComplete();
    }
  };

  const handlePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setIsTouchingSeal(false);
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    dragOriginX.current = null;

    if (!completedRef.current && tearProgress < 0.72) {
      setTearProgress(0);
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
  const tearPercent = Math.round(tearProgress * 100);
  const showIdleArrow = canOpen && !isTouchingSeal && tearProgress === 0 && !isTearingOut;

  return (
    <div className="flex flex-col items-center">
      <motion.div
        animate={
          isTearingOut
            ? { scale: 1.04, opacity: 0.15, y: -12 }
            : { scale: 1, opacity: 1, y: 0 }
        }
        transition={{ duration: 0.22 }}
        className={`relative w-[min(66vw,286px)] select-none ${
          canOpen ? '' : 'opacity-70'
        }`}
        data-testid="tearable-pack"
        data-tier={tier}
      >
        {/* 顶部可撕开封口条（保持绝对水平，无文字无图标，水平擦除暗消 + 周期性低不透明度小箭头） */}
        <div
          ref={sealRef}
          role="button"
          tabIndex={canOpen ? 0 : -1}
          aria-label={`向右拖拽或点击撕开 ${cfg.label}`}
          data-testid="pack-tear-zone"
          data-tear-progress={tearPercent}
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
            aria-hidden="true"
            data-testid="pack-tear-intact-layer"
            style={{
              clipPath: `inset(0 0 0 ${tearPercent}%)`,
              WebkitClipPath: `inset(0 0 0 ${tearPercent}%)`,
            }}
            className={`pointer-events-none absolute inset-0 bg-gradient-to-r transition-[clip-path] ${
              isTearingOut ? 'duration-180 ease-out' : 'duration-75 ease-linear'
            } ${theme.sealGradient} ${isPrismatic ? 'pack-prismatic-foil' : ''}`}
          >
            {/* 锯齿撕线纹理 */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] border-b-2 border-dashed border-current/45"
            />
          </div>

          {/* 周期性低不透明度小箭头提示（高度 <= 撕开栏 1/5 = 8px，触碰即隐） */}
          {showIdleArrow && (
            <motion.span
              aria-hidden="true"
              data-testid="pack-tear-guide-arrow"
              initial={{ x: -16, opacity: 0 }}
              animate={{ x: [-16, 18], opacity: [0, 0.32, 0.32, 0] }}
              transition={{
                duration: 1.05,
                repeat: Infinity,
                repeatDelay: 1.85,
                ease: 'easeInOut',
              }}
              className="pointer-events-none relative z-10 flex items-center justify-center"
            >
              <ChevronRight className="h-[7px] w-[7px] stroke-[2.5]" />
            </motion.span>
          )}
        </div>

        {/* 卡包主体（2:3 金属箔封袋，与封口完全等宽同框） */}
        <div
          className={`relative aspect-[2/2.82] w-full overflow-hidden rounded-t-none rounded-b-[7px] border-2 bg-gradient-to-br p-5 ${theme.borderColor} ${theme.shellGradient} ${theme.glowClass}`}
        >
          {/* 卡包全息反光斜纹 */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${
              isPrismatic ? 'pack-foil-sheen opacity-90' : 'pack-foil-sheen opacity-65'
            }`}
          />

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
      </motion.div>

      <p
        data-testid="pack-remaining-stock"
        className="mt-3 text-center text-xs text-neutral-300 tabular-nums"
      >
        剩余 {stock}
      </p>
    </div>
  );
}
