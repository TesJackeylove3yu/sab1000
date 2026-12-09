import { type CSSProperties } from 'react';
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
    textClass: 'text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]',
  },
};

export function OpenPackView({ onZoomRadar, onInspectCard }: OpenPackViewProps) {
  const selectedTier = useGameStore((s) => s.packSelectedTier);
  const setSelectedTier = useGameStore((s) => s.setPackSelectedTier);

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

  const handleSelectTier = (tier: PackTier) => {
    setSelectedTier(tier);
    playPackSelect();
  };

  return (
    <div
      className="font-sans-ui relative flex min-h-full w-full flex-col text-white"
      data-testid="open-pack-view"
    >
      {/* 主舞台：待撕开卡包 OR 十连逐张/总览结果 */}
      <main
        className={`mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-5 pt-6 sm:px-8 ${
          !activePull ? 'items-center justify-center pb-14' : 'pb-6'
        }`}
      >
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

      {/* 底部导航栏正上方横向渐变卡包条带（从左到右稀有度递增，向上淡出，纯数字居中） */}
      {!activePull && stockedConfigs.length > 0 && (
        <aside
          aria-label="库存卡包切换条带"
          data-testid="pack-bottom-stock-strips"
          className="sticky bottom-0 z-20 mt-auto flex w-full shrink-0 items-end overflow-hidden"
        >
          {stockedConfigs.map((cfg) => {
            const count = packInventory[cfg.tier];
            const isSelected = effectiveTier === cfg.tier;
            const visual = STRIP_VISUAL_MAP[cfg.tier];
            const maskStyle: CSSProperties = {
              background: visual.background,
              maskImage:
                'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0.82) 45%, rgba(0,0,0,0) 100%)',
              WebkitMaskImage:
                'linear-gradient(to top, rgba(0,0,0,1) 0%, rgba(0,0,0,0.82) 45%, rgba(0,0,0,0) 100%)',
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
                className={`-mb-[7px] flex h-[52px] flex-1 origin-bottom cursor-pointer items-center justify-center rounded-[7px] border-0 pb-[7px] text-center text-xs font-bold tabular-nums transition-[transform,opacity] ${
                  visual.textClass
                } ${isSelected ? 'scale-y-100 opacity-100' : 'scale-y-[0.83] opacity-75 hover:opacity-95'}`}
              >
                <span>{count}</span>
              </button>
            );
          })}
        </aside>
      )}

      {/* 神 / 区 专属大招揭晓过场层 */}
      <LegendaryRevealOverlay
        item={activeLegendary}
        onComplete={shiftLegendaryQueue}
        onZoomRadar={onZoomRadar}
      />
    </div>
  );
}
