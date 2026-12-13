import { memo, useCallback, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { PACK_CONFIGS } from '../../data/packs';
import { playPackSelect } from '../../services/sfx';
import { useGameStore } from '../../store/useGameStore';
import { HumanCard, PackTier } from '../../types/card';
import { LegendaryRevealOverlay } from './LegendaryRevealOverlay';
import { TearablePack, TearPreviewMeta } from './TearablePack';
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

interface TearingSessionState {
  tier: PackTier;
  stockSnapshot: number;
}

export const OpenPackView = memo(function OpenPackView({
  onZoomRadar,
  onInspectCard,
}: OpenPackViewProps) {
  const {
    selectedTier,
    setSelectedTier,
    packInventory,
    activePull,
    activeLegendary,
    openPack,
    advancePullCard,
    sellCurrentPullCard,
    sellAllInSummary,
    sellSelectedInSummary,
    completeActivePull,
    shiftLegendaryQueue,
  } = useGameStore(
    useShallow((s) => ({
      selectedTier: s.packSelectedTier,
      setSelectedTier: s.setPackSelectedTier,
      packInventory: s.packInventory,
      activePull: s.activePull,
      activeLegendary: s.legendaryQueue[0] ?? null,
      openPack: s.openPack,
      advancePullCard: s.advancePullCard,
      sellCurrentPullCard: s.sellCurrentPullCard,
      sellAllInSummary: s.sellAllInSummary,
      sellSelectedInSummary: s.sellSelectedInSummary,
      completeActivePull: s.completeActivePull,
      shiftLegendaryQueue: s.shiftLegendaryQueue,
    })),
  );

  const [tearingSession, setTearingSession] = useState<TearingSessionState | null>(null);
  const openingLockRef = useRef(false);

  const stockedConfigs = useMemo(
    () => PACK_CONFIGS.filter((cfg) => packInventory[cfg.tier] > 0),
    [packInventory],
  );
  const effectiveTier: PackTier =
    packInventory[selectedTier] > 0
      ? selectedTier
      : (stockedConfigs[0]?.tier ?? selectedTier);

  const handleSelectTier = (tier: PackTier) => {
    if (tearingSession || activePull) return;
    setSelectedTier(tier);
    playPackSelect();
  };

  const handleOpenStart = useCallback((): TearPreviewMeta | null => {
    if (openingLockRef.current || tearingSession) {
      return null;
    }
    const currentStock = packInventory[effectiveTier];
    if (currentStock < 1 || activePull !== null) {
      return null;
    }
    openingLockRef.current = true;
    const ok = openPack(effectiveTier);
    if (!ok) {
      openingLockRef.current = false;
      return null;
    }
    const opened = useGameStore.getState().activePull;
    const hasS = opened?.cards.some((c) => c.rarity === 'S') ?? false;
    const hasF = opened?.cards.some((c) => c.rarity === 'F') ?? false;
    setTearingSession({ tier: effectiveTier, stockSnapshot: currentStock });
    return { hasS, hasF };
  }, [tearingSession, packInventory, effectiveTier, activePull, openPack]);

  const handleTearComplete = useCallback(() => {
    openingLockRef.current = false;
    setTearingSession(null);
  }, []);

  const showPackStage = tearingSession !== null || !activePull;
  const displayTier = tearingSession?.tier ?? effectiveTier;
  const displayStock = tearingSession?.stockSnapshot ?? packInventory[effectiveTier];

  return (
    <div
      className="font-sans-ui relative flex min-h-full w-full flex-col overflow-x-hidden text-white"
      data-testid="open-pack-view"
    >
      {/* 主舞台：待撕开/撕开中卡包（严防最后1包提前卸载及动画期剧透） OR 十连逐张/总览结果 */}
      <main
        className={`mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-5 pt-6 sm:px-8 ${
          showPackStage ? 'items-center justify-center pb-14' : 'pb-6'
        }`}
      >
        {showPackStage ? (
          <TearablePack
            tier={displayTier}
            stock={displayStock}
            onOpenStart={handleOpenStart}
            onTearOpen={handleTearComplete}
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

      {/* 底部导航栏正上方横向渐变卡包条带（撕包与揭晓期间隐藏） */}
      {showPackStage && tearingSession === null && stockedConfigs.length > 0 && (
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

      {/* 神 / 区 专属大招揭晓过场层（严格待 1.00s 撕包动画完全结束后再登场） */}
      {tearingSession === null && (
        <LegendaryRevealOverlay
          item={activeLegendary}
          onComplete={shiftLegendaryQueue}
          onZoomRadar={onZoomRadar}
        />
      )}
    </div>
  );
});
