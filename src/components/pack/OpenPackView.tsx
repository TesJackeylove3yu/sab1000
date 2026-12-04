import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { PACK_CONFIGS } from '../../data/packs';
import { playPackSelect } from '../../services/sfx';
import { useGameStore } from '../../store/useGameStore';
import { HumanCard, PackTier } from '../../types/card';
import { LegendaryRevealOverlay } from './LegendaryRevealOverlay';
import { TearablePack } from './TearablePack';
import { TenPullResults } from './TenPullResults';

interface OpenPackViewProps {
  onZoomRadar: (card: HumanCard) => void;
  onInspectCard: (card: HumanCard) => void;
}

interface StripVisualConfig {
  background: string;
  textClass: string;
}

const STRIP_VISUAL_MAP: Readonly<Record<PackTier, StripVisualConfig>> = {
  white: {
    background: '#e2e8f0',
    textClass: 'text-[#1a1a1a]',
  },
  green: {
    background: '#22c55e',
    textClass: 'text-white',
  },
  blue: {
    background: '#3b82f6',
    textClass: 'text-white',
  },
  purple: {
    background: '#a855f7',
    textClass: 'text-white',
  },
  gold: {
    background: '#eab308',
    textClass: 'text-[#1a1a1a]',
  },
  orange: {
    background: '#f97316',
    textClass: 'text-white',
  },
  prismatic: {
    background:
      'linear-gradient(135deg, #ff2a85 0%, #ff8800 22%, #facc15 42%, #10b981 62%, #38bdf8 82%, #a855f7 100%)',
    textClass: 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]',
  },
};

const BOTTOM_GUTTER_PX = 20;

export function OpenPackView({ onZoomRadar, onInspectCard }: OpenPackViewProps) {
  const [selectedTier, setSelectedTier] = useState<PackTier>('white');
  const [stripTopPx, setStripTopPx] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stripsRef = useRef<HTMLElement | null>(null);

  const activeTab = useGameStore((s) => s.activeTab);
  const packInventory = useGameStore((s) => s.packInventory);
  const activePull = useGameStore((s) => s.activePull);
  const legendaryQueue = useGameStore((s) => s.legendaryQueue);

  const openPack = useGameStore((s) => s.openPack);
  const advancePullCard = useGameStore((s) => s.advancePullCard);
  const sellCurrentPullCard = useGameStore((s) => s.sellCurrentPullCard);
  const sellAllInSummary = useGameStore((s) => s.sellAllInSummary);
  const sellSelectedInSummary = useGameStore((s) => s.sellSelectedInSummary);
  const completeActivePull = useGameStore((s) => s.completeActivePull);
  const shiftLegendaryQueue = useGameStore((s) => s.shiftLegendaryQueue);

  const activeLegendary = legendaryQueue[0] ?? null;

  const stockedConfigs = PACK_CONFIGS.filter((cfg) => packInventory[cfg.tier] > 0);
  const effectiveTier: PackTier =
    packInventory[selectedTier] > 0
      ? selectedTier
      : (stockedConfigs[0]?.tier ?? selectedTier);

  useLayoutEffect(() => {
    if (activePull || stockedConfigs.length === 0) {
      return;
    }

    const updatePosition = () => {
      const container = containerRef.current;
      const strips = stripsRef.current;
      if (!container || !strips) return;

      const containerRect = container.getBoundingClientRect();
      const stripsRect = strips.getBoundingClientRect();
      if (containerRect.height === 0 || stripsRect.height === 0) return;

      const remainingEl = container.querySelector('[data-testid="pack-remaining-stock"]');
      const firstStripEl = strips.firstElementChild as HTMLElement | null;
      const firstStripHeight = firstStripEl?.getBoundingClientRect().height || 40;

      // 默认：白色（最上方）条带底边对齐卡包底部“剩余 X”底边
      let desiredTop = containerRect.height * 0.56;
      if (remainingEl) {
        const remRect = remainingEl.getBoundingClientRect();
        if (remRect.bottom > 0) {
          desiredTop = remRect.bottom - containerRect.top - firstStripHeight;
        }
      }

      // 若全稀有度条带向下超出或贴近底部导航栏，整体上移并至少保留 1 个 gutter 间距
      const maxTop = containerRect.height - stripsRect.height - BOTTOM_GUTTER_PX;
      const clampedTop = Math.max(12, Math.min(desiredTop, maxTop));
      setStripTopPx(Math.round(clampedTop));
    };

    updatePosition();

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => updatePosition())
        : null;
    if (observer) {
      if (containerRef.current) observer.observe(containerRef.current);
      if (stripsRef.current) observer.observe(stripsRef.current);
    }
    window.addEventListener('resize', updatePosition);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updatePosition);
    };
  }, [activePull, activeTab, effectiveTier, stockedConfigs.length]);

  const handleSelectTier = (tier: PackTier) => {
    setSelectedTier(tier);
    playPackSelect();
  };

  return (
    <div
      ref={containerRef}
      className="font-sans-ui relative min-h-full w-full text-white"
      data-testid="open-pack-view"
    >
      {/* 左侧贴边渐隐稀有度库存条带（白色条带底边对齐“剩余 X”底部；多条带碰底时自动上移保留 gutter） */}
      {!activePull && stockedConfigs.length > 0 && (
        <aside
          ref={stripsRef}
          aria-label="库存卡包切换条带"
          data-testid="pack-left-stock-strips"
          style={stripTopPx !== null ? { top: `${stripTopPx}px` } : undefined}
          className={`absolute left-0 z-20 flex flex-col overflow-hidden ${
            stripTopPx === null ? 'bottom-4' : ''
          }`}
        >
          {stockedConfigs.map((cfg) => {
            const count = packInventory[cfg.tier];
            const isSelected = effectiveTier === cfg.tier;
            const visual = STRIP_VISUAL_MAP[cfg.tier];
            const maskStyle: CSSProperties = {
              background: visual.background,
              maskImage:
                'linear-gradient(to right, rgba(0,0,0,1) 0%, rgba(0,0,0,0.82) 42%, rgba(0,0,0,0) 100%)',
              WebkitMaskImage:
                'linear-gradient(to right, rgba(0,0,0,1) 0%, rgba(0,0,0,0.82) 42%, rgba(0,0,0,0) 100%)',
            };

            return (
              <button
                key={cfg.tier}
                type="button"
                onClick={() => handleSelectTier(cfg.tier)}
                data-testid={`pack-tier-btn-${cfg.tier}`}
                data-tier={cfg.tier}
                aria-label={`${cfg.label} 剩余 ${count}`}
                aria-pressed={isSelected}
                style={maskStyle}
                className={`-ml-[7px] flex h-[5dvh] min-h-[34px] max-h-[52px] cursor-pointer items-center rounded-[7px] border-0 pl-[17px] text-left text-xs font-bold tabular-nums transition-all ${
                  visual.textClass
                } ${isSelected ? 'w-[76px] sm:w-[138px] opacity-100' : 'w-[64px] sm:w-[114px] opacity-75 hover:opacity-95'}`}
              >
                <span>×{count}</span>
              </button>
            );
          })}
        </aside>
      )}

      {/* 主舞台：待撕开卡包 OR 十连逐张/总览结果 */}
      <main className="mx-auto w-full max-w-[1200px] px-5 py-6 sm:px-8">
        {!activePull ? (
          <TearablePack
            tier={effectiveTier}
            stock={packInventory[effectiveTier]}
            onTearOpen={() => openPack(effectiveTier)}
          />
        ) : (
          <TenPullResults
            session={activePull}
            isPausedByLegendary={activeLegendary !== null}
            onAdvanceNext={advancePullCard}
            onSellCurrent={sellCurrentPullCard}
            onSellAllInSummary={sellAllInSummary}
            onSellSelectedInSummary={sellSelectedInSummary}
            onComplete={completeActivePull}
            onZoomRadar={onZoomRadar}
            onInspectCard={onInspectCard}
          />
        )}
      </main>

      {/* 神 / 区 专属大招揭晓过场层 */}
      <LegendaryRevealOverlay
        item={activeLegendary}
        onComplete={shiftLegendaryQueue}
        onZoomRadar={onZoomRadar}
      />
    </div>
  );
}
