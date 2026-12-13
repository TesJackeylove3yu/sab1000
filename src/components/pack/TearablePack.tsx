import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PACK_CONFIG_MAP } from '../../data/packs';
import {
  PACK_ASPECT_RATIO,
  PACK_LATIN_MOTTOS,
  PACK_TEAR_LINE_PERCENT,
  PACK_TEAR_LINE_RATIO,
  PACK_VISUAL_THEMES,
  resolvePackImageUrl,
} from '../../data/packVisuals';
import { resolveFxPresetForPackTier } from '../../engine/fxPresets';
import { emitFx } from '../../services/fxBus';
import { playFoilPinch, playTearRip } from '../../services/sfx';
import { useGameStore } from '../../store/useGameStore';
import { PackTier } from '../../types/card';
import { InteractiveCardTilt } from '../card/InteractiveCardTilt';

export type TearStage = 'idle' | 'pinch' | 'rip' | 'exit';

export interface TearPreviewMeta {
  hasS?: boolean;
  hasF?: boolean;
}

interface TearablePackProps {
  tier: PackTier;
  stock: number;
  onOpenStart?: () => TearPreviewMeta | null | void;
  onTearOpen: () => void;
  disabled?: boolean;
}

export const PACK_TEAR_STAGE_1_MS = 180;
export const PACK_TEAR_STAGE_2_MS = 600;
export const PACK_TEAR_TOTAL_MS = 1000;

export function TearablePack({
  tier,
  stock,
  onOpenStart,
  onTearOpen,
  disabled = false,
}: TearablePackProps) {
  const cfg = PACK_CONFIG_MAP[tier];
  const theme = PACK_VISUAL_THEMES[tier];
  const motto = PACK_LATIN_MOTTOS[tier];
  const canOpen = stock > 0 && !disabled;

  const { isPackActive, isLiteQuality } = useGameStore(
    useShallow((s) => ({
      isPackActive: s.activeTab === 'pack',
      isLiteQuality: s.effectiveQuality === 'lite',
    })),
  );

  const [tearStage, setTearStage] = useState<TearStage>('idle');
  const [previewMeta, setPreviewMeta] = useState<TearPreviewMeta>({});
  const tearLockRef = useRef(false);
  const packRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, []);

  const handleOpenPack = () => {
    if (!canOpen || tearLockRef.current || tearStage !== 'idle') {
      return;
    }

    tearLockRef.current = true;
    const preview = onOpenStart?.() ?? {};
    setPreviewMeta(preview ?? {});

    // 阶段 1（0 ~ 0.18s）：微震蓄力 + 锐利引导切线 + V 型豁口星芒 + 铝箔轻捏音效
    setTearStage('pinch');
    playFoilPinch();

    const tRip = window.setTimeout(() => {
      // 阶段 2（0.18s ~ 0.60s）：大幅掀飞顶部撕条 + 清脆撕箔音效 + 星辰光瀑与三层粒子
      setTearStage('rip');
      playTearRip();

      const rect = packRef.current?.getBoundingClientRect();
      const originX = rect && rect.width > 0 ? rect.left + rect.width * 0.5 : undefined;
      const originY =
        rect && rect.height > 0 ? rect.top + rect.height * PACK_TEAR_LINE_RATIO : undefined;

      emitFx({
        preset: preview?.hasS
          ? 'prism-burst'
          : preview?.hasF
            ? 'dark-void-burst'
            : resolveFxPresetForPackTier(tier),
        originX,
        originY,
        kind: 'tear',
      });
    }, PACK_TEAR_STAGE_1_MS);

    const tExit = window.setTimeout(() => {
      // 阶段 3（0.60s ~ 1.00s）：撕开的袋身平滑下沉淡出
      setTearStage('exit');
    }, PACK_TEAR_STAGE_2_MS);

    const tDone = window.setTimeout(() => {
      clearTimers();
      onTearOpen();
      setTearStage('idle');
      setPreviewMeta({});
      tearLockRef.current = false;
    }, PACK_TEAR_TOTAL_MS);

    timersRef.current.push(tRip, tExit, tDone);
  };

  const isTearing = tearStage !== 'idle';
  const allowIdleEffects = isPackActive && !isLiteQuality && !isTearing;
  const packImgSrc = resolvePackImageUrl(tier, 'full');
  const bottomClipPercent = `${(100 - PACK_TEAR_LINE_RATIO * 100).toFixed(2)}%`;

  const hasLegendaryS = Boolean(previewMeta.hasS);
  const hasLegendaryF = !hasLegendaryS && Boolean(previewMeta.hasF);

  const pouchBodyContent = (
    <div
      ref={packRef}
      role="button"
      tabIndex={canOpen ? 0 : -1}
      aria-label={`点击开启 ${cfg.label}`}
      aria-disabled={!canOpen || isTearing}
      data-testid="pack-tear-zone"
      data-tear-stage={tearStage}
      data-tear-line-ratio={PACK_TEAR_LINE_RATIO}
      onClick={handleOpenPack}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && canOpen && !isTearing) {
          e.preventDefault();
          handleOpenPack();
        }
      }}
      style={{ aspectRatio: PACK_ASPECT_RATIO }}
      className={`relative w-full select-none ${
        canOpen && !isTearing ? 'cursor-pointer' : isTearing ? 'pointer-events-none' : 'cursor-not-allowed opacity-70'
      } ${tearStage === 'pinch' ? 'pack-tear-pinch' : ''} ${
        allowIdleEffects ? 'pack-breath-float' : ''
      }`}
    >
      {/* 顶部撕条切片（严格按 TEAR_LINE_RATIO 裁剪 0 ~ 9.63%，撕开时从左向右掀起斜飞淡出） */}
      <div
        aria-hidden="true"
        data-testid="pack-tear-top-strip"
        style={{
          clipPath: `inset(0 0 ${bottomClipPercent} 0)`,
          WebkitClipPath: `inset(0 0 ${bottomClipPercent} 0)`,
        }}
        className={`pointer-events-none absolute inset-0 z-20 ${
          tearStage === 'rip' || tearStage === 'exit' ? 'pack-tear-strip-fly' : ''
        }`}
      >
        <img
          src={packImgSrc}
          alt=""
          decoding="async"
          draggable={false}
          className="block h-full w-full object-contain"
        />
        {allowIdleEffects && (
          <div className="pack-pearl-sweep pointer-events-none absolute inset-0 overflow-hidden" />
        )}
      </div>

      {/* 卡包袋身切片（严格按 TEAR_LINE_RATIO 裁剪 9.63% ~ 100%，袋身中下方叠加斜置手写体拉丁文） */}
      <div
        data-testid="pack-pouch-body"
        style={{
          clipPath: `inset(${PACK_TEAR_LINE_PERCENT} 0 0 0)`,
          WebkitClipPath: `inset(${PACK_TEAR_LINE_PERCENT} 0 0 0)`,
        }}
        className={`relative h-full w-full overflow-hidden ${
          tearStage === 'exit' ? 'pack-tear-body-exit' : ''
        }`}
      >
        <img
          src={packImgSrc}
          alt={cfg.label}
          decoding="async"
          draggable={false}
          className="block h-full w-full object-contain"
        />

        {/* 炫彩卡包专属流动虹光层 */}
        {tier === 'prismatic' && allowIdleEffects && (
          <div
            aria-hidden="true"
            className="pack-prism-aura pointer-events-none absolute inset-[4%] mix-blend-screen"
          />
        )}

        {/* 低频斜向珠光扫过铝箔表面 */}
        {allowIdleEffects && (
          <div
            aria-hidden="true"
            className="pack-pearl-sweep pointer-events-none absolute inset-0 overflow-hidden"
          />
        )}

        {/* 袋身中下方留白区：-11deg 斜置本地手写体拉丁文叠层 */}
        <div
          aria-hidden="true"
          data-testid="pack-latin-motto"
          style={{
            color: theme.mottoColor,
            opacity: theme.mottoOpacity,
            transform: 'rotate(-11deg)',
          }}
          className="font-latin-script pointer-events-none absolute inset-x-[10%] bottom-[20%] z-10 text-center text-[clamp(20px,5.8vw,28px)] leading-none tracking-wide select-none"
        >
          {motto}
        </div>
      </div>

      {/* 阶段 1：蓄力微震 + 虚线引导星光切线 + 左右 V 型豁口亮星芒 */}
      {tearStage === 'pinch' && (
        <div
          aria-hidden="true"
          data-testid="pack-notch-sparks"
          style={{ top: PACK_TEAR_LINE_PERCENT }}
          className="pointer-events-none absolute inset-x-0 z-30 -translate-y-1/2"
        >
          <div
            data-testid="pack-guide-cut-line"
            style={{
              background: hasLegendaryS
                ? 'linear-gradient(90deg, transparent, #38bdf8, #fef08a, #f472b6, transparent)'
                : hasLegendaryF
                  ? 'linear-gradient(90deg, transparent, #fbbf24, #ffffff, #fbbf24, transparent)'
                  : `linear-gradient(90deg, transparent, ${theme.seamGlow}, #ffffff, ${theme.seamGlow}, transparent)`,
            }}
            className="pack-guide-cut-line absolute inset-x-[2%] top-0 h-[2px] -translate-y-1/2 rounded-full"
          />
          <span
            style={{ background: theme.seamGlow }}
            className="pack-notch-spark absolute left-0 h-3.5 w-3.5 -translate-x-1/3 -translate-y-1/2 rounded-full"
          />
          <span
            style={{ background: theme.seamGlow }}
            className="pack-notch-spark absolute right-0 h-3.5 w-3.5 translate-x-1/3 -translate-y-1/2 rounded-full"
          />
        </div>
      )}

      {/* 阶段 2~3：撕口星辰光瀑扇面 + 耀斑光缝（S 炫彩棱镜光瀑+金白闪耀 / F 墨黑金边日蚀光晕） */}
      {(tearStage === 'rip' || tearStage === 'exit') && (
        <>
          <div
            aria-hidden="true"
            data-testid="pack-seam-waterfall"
            style={{
              top: `calc(${PACK_TEAR_LINE_PERCENT} - 120px)`,
              background: hasLegendaryS
                ? 'radial-gradient(ellipse closest-side at 50% 92%, rgba(255,255,255,0.98) 0%, rgba(254,240,138,0.72) 28%, rgba(56,189,248,0.48) 54%, rgba(244,114,182,0.26) 76%, transparent 100%)'
                : hasLegendaryF
                  ? 'radial-gradient(ellipse closest-side at 50% 92%, rgba(12,12,15,0.96) 0%, rgba(24,24,27,0.85) 26%, rgba(251,191,36,0.76) 52%, rgba(254,240,138,0.3) 76%, transparent 100%)'
                  : theme.waterfallBg,
            }}
            className="pack-seam-waterfall pointer-events-none absolute -inset-x-10 z-25 h-[148px]"
          />

          <div
            aria-hidden="true"
            data-testid="pack-tear-seam-flash"
            data-legendary-preview={hasLegendaryS ? 'S' : hasLegendaryF ? 'F' : 'normal'}
            style={{
              top: PACK_TEAR_LINE_PERCENT,
              background: hasLegendaryS
                ? 'linear-gradient(90deg, #ff2a85, #fef08a, #ffffff, #38bdf8, #a855f7)'
                : hasLegendaryF
                  ? 'linear-gradient(90deg, #09090b 0%, #fbbf24 28%, #18181b 50%, #fbbf24 72%, #09090b 100%)'
                  : theme.seamGlow,
              boxShadow: hasLegendaryS
                ? '0 0 28px 6px rgba(254, 240, 138, 0.92), 0 0 42px 8px rgba(56, 189, 248, 0.72)'
                : hasLegendaryF
                  ? '0 0 24px 5px rgba(251, 191, 36, 0.92)'
                  : `0 0 20px 4px ${theme.seamGlow}`,
            }}
            className="pack-seam-slit pointer-events-none absolute -inset-x-1 z-30 h-[6px] -translate-y-1/2 rounded-full"
          />
        </>
      )}
    </div>
  );

  return (
    <div className="flex flex-col items-center">
      <div
        data-testid="tearable-pack"
        data-tier={tier}
        className="relative w-[min(64vw,272px)] select-none"
      >
        {/* 对应色系浅底氛围晕（closest-side 彻底消除边缘截断） */}
        <div
          aria-hidden="true"
          style={{ background: theme.haloBg }}
          className="pointer-events-none absolute -inset-12 z-0 rounded-full opacity-85"
        />

        {/* 开启瞬间覆盖开包台中心的柔光晕呼吸闪烁（正圆等比扩展，纯 GPU opacity + scale，约 0.45s） */}
        {(tearStage === 'rip' || tearStage === 'exit') && (
          <div
            aria-hidden="true"
            data-testid="pack-stage-bloom"
            style={{
              background: hasLegendaryS
                ? 'radial-gradient(closest-side, rgba(255,255,255,0.6) 0%, rgba(254,240,138,0.34) 34%, rgba(56,189,248,0.22) 60%, rgba(244,114,182,0.12) 82%, transparent 100%)'
                : hasLegendaryF
                  ? 'radial-gradient(closest-side, rgba(12,12,15,0.68) 0%, rgba(251,191,36,0.4) 44%, rgba(245,158,11,0.16) 72%, transparent 100%)'
                  : theme.stageBloomBg,
            }}
            className="pack-stage-center-bloom pointer-events-none absolute left-1/2 top-1/2 z-0 h-[440px] w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          />
        )}

        <div className="relative z-10">
          <InteractiveCardTilt
            testId={`pack-tilt-${tier}`}
            rarity="S"
            disabled={isLiteQuality || !isPackActive || isTearing}
            enablePointerHover={true}
            enableTouchDrag={false}
            enableGyro={true}
            renderContent={() => pouchBodyContent}
          />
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
