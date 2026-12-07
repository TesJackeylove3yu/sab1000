import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { AlertCircle, Coins, Lock, RotateCcw, Trash2, Unlock } from 'lucide-react';
import { getSellableCardsTotalGold, isCardSellable } from '../../engine/pricing';
import {
  ActivePullSession,
  BatchSellResult,
  SellAllResult,
  SellCurrentCardResult,
  useGameStore,
} from '../../store/useGameStore';
import { HumanCard } from '../../types/card';
import { HumanCardView } from '../card/HumanCardView';
import {
  CardLockedOverlay,
  CardSelectCheckbox,
  SelectionActionBar,
  useCardSelection,
} from '../card/SelectionControls';

type PressHandlerFactory = ReturnType<typeof useCardSelection>['getPressHandlers'];

interface SummaryCardItemProps {
  card: HumanCard;
  isSold: boolean;
  selectionMode: boolean;
  isSelected: boolean;
  onToggleLock: (uid: string) => boolean;
  onToggleSelect: (uid: string) => void;
  onInspectCard: (card: HumanCard) => void;
  getPressHandlers: PressHandlerFactory;
  consumeSuppressedClick: (uid: string) => boolean;
}

const SummaryCardItem = memo(function SummaryCardItem({
  card,
  isSold,
  selectionMode,
  isSelected,
  onToggleLock,
  onToggleSelect,
  onInspectCard,
  getPressHandlers,
  consumeSuppressedClick,
}: SummaryCardItemProps) {
  const isLocked = Boolean(card.isLocked);
  const canEnterSelection = !isSold;
  const canSelectItem = !isSold && !isLocked;

  const pressHandlers = useMemo(
    () => getPressHandlers(card.uid, canEnterSelection, canSelectItem),
    [getPressHandlers, card.uid, canEnterSelection, canSelectItem],
  );

  const handleCardClick = useCallback(
    (clickedCard: HumanCard) => {
      if (consumeSuppressedClick(clickedCard.uid)) return;
      if (selectionMode) {
        if (!isLocked) {
          onToggleSelect(clickedCard.uid);
        }
        return;
      }
      onInspectCard(clickedCard);
    },
    [consumeSuppressedClick, selectionMode, isLocked, onToggleSelect, onInspectCard],
  );

  return (
    <div
      data-testid={`summary-card-${card.uid}`}
      data-locked={isLocked ? 'true' : 'false'}
      className="relative w-full select-none"
      {...pressHandlers}
    >
      {selectionMode && canSelectItem && (
        <CardSelectCheckbox
          uid={card.uid}
          cardName={card.name}
          selected={isSelected}
          onToggle={onToggleSelect}
        />
      )}

      {!isSold && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const nextLocked = onToggleLock(card.uid);
            if (nextLocked && isSelected) {
              onToggleSelect(card.uid);
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          data-testid={`summary-lock-btn-${card.uid}`}
          aria-label={isLocked ? `解锁 ${card.name}` : `锁定 ${card.name}`}
          aria-pressed={isLocked}
          className={`absolute top-2 right-2 z-30 flex h-6 w-6 cursor-pointer items-center justify-center rounded-[7px] border ${
            isLocked
              ? 'border-amber-300 bg-amber-400 text-[#1a1a1a] shadow-md'
              : 'border-white/55 bg-black/55 text-white/75 hover:border-white hover:text-white'
          }`}
        >
          {isLocked ? (
            <Lock className="h-3.5 w-3.5 stroke-[2.2]" />
          ) : (
            <Unlock className="h-3.5 w-3.5 stroke-[2]" />
          )}
        </button>
      )}

      {selectionMode && !isSold && isLocked && <CardLockedOverlay />}

      <div className={isSold ? 'opacity-45 grayscale-[35%] transition-opacity' : ''}>
        <HumanCardView
          card={card}
          variant="grid"
          onZoomRadar={undefined}
          showNewBadge={true}
          onClick={isSold ? undefined : handleCardClick}
          enableTilt={false}
        />
      </div>
      {isSold && (
        <span className="pointer-events-none absolute top-2 right-2 z-30 rounded-[7px] bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-white/20">
          已售出
        </span>
      )}
    </div>
  );
});

const DEPTH_SCALES = [1, 0.88, 0.78, 0.7, 0.64] as const;
const RAPID_TAP_THRESHOLD_MS = 350;
const PAUSE_REBOUND_MS = 450;
const MAX_GHOST_CARDS = 4;

interface LeavingGhostCard {
  key: string;
  card: HumanCard;
  scale: number;
  zIndex: number;
}

interface TenPullResultsProps {
  session: ActivePullSession;
  isPausedByLegendary: boolean;
  onAdvanceNext: () => void;
  onSellCurrent: () => SellCurrentCardResult;
  onSellAllInSummary: () => SellAllResult;
  onSellSelectedInSummary?: (uids: readonly string[]) => BatchSellResult;
  onComplete: () => void;
  onZoomRadar: (card: HumanCard) => void;
  onInspectCard: (card: HumanCard) => void;
}

export function TenPullResults({
  session,
  isPausedByLegendary,
  onAdvanceNext,
  onSellCurrent,
  onSellAllInSummary,
  onSellSelectedInSummary,
  onComplete,
  onZoomRadar: _onZoomRadar,
  onInspectCard,
}: TenPullResultsProps) {
  const activeTab = useGameStore((s) => s.activeTab);
  const toggleCardLock = useGameStore((s) => s.toggleCardLock);
  const lockCards = useGameStore((s) => s.lockCards);

  const [sAlertOpen, setSAlertOpen] = useState(false);
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false);
  const [sellAllSpecialConfirmOpen, setSellAllSpecialConfirmOpen] = useState(false);
  const [summaryNotice, setSummaryNotice] = useState<string | null>(null);

  // 3.1 连点景深递进动效状态
  const [currentScale, setCurrentScale] = useState<number>(1);
  const [leavingGhosts, setLeavingGhosts] = useState<LeavingGhostCard[]>([]);
  const lastAdvanceAtRef = useRef<number>(0);
  const depthStepRef = useRef<number>(0);
  const resetDepthTimerRef = useRef<number | null>(null);
  const ghostCleanupTimersRef = useRef<number[]>([]);
  const ghostSeqRef = useRef<number>(0);
  const prevIndexRef = useRef<number>(session.activeIndex);
  const prevCardRef = useRef<HumanCard>(session.cards[session.activeIndex] ?? session.cards[0]!);
  const currentScaleRef = useRef<number>(1);
  currentScaleRef.current = currentScale;

  const {
    selectionMode,
    selectedUids,
    exitSelection,
    toggleSelect,
    clearSelection,
    selectAll,
    pruneSelection,
    getPressHandlers,
    consumeSuppressedClick,
  } = useCardSelection();

  const soldSet = new Set(session.soldUids);
  const currentCard = session.cards[session.activeIndex] ?? session.cards[0]!;
  const isSummaryGrid = session.inSummary && !isPausedByLegendary;

  const clearDepthTimers = () => {
    if (resetDepthTimerRef.current !== null) {
      window.clearTimeout(resetDepthTimerRef.current);
      resetDepthTimerRef.current = null;
    }
    for (const tid of ghostCleanupTimersRef.current) {
      window.clearTimeout(tid);
    }
    ghostCleanupTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearDepthTimers();
    };
  }, []);

  // S/F 特殊卡切入时立即中断连点、清理残影并回正
  useEffect(() => {
    if (isPausedByLegendary || isSummaryGrid) {
      clearDepthTimers();
      lastAdvanceAtRef.current = 0;
      depthStepRef.current = 0;
      setCurrentScale(1);
      setLeavingGhosts([]);
    }
  }, [isPausedByLegendary, isSummaryGrid]);

  useLayoutEffect(() => {
    const prevIdx = prevIndexRef.current;
    const prevCard = prevCardRef.current;
    prevIndexRef.current = session.activeIndex;
    prevCardRef.current = currentCard;

    if (session.activeIndex === prevIdx) {
      return;
    }

    if (isPausedByLegendary || session.inSummary) {
      clearDepthTimers();
      lastAdvanceAtRef.current = 0;
      depthStepRef.current = 0;
      setCurrentScale(1);
      setLeavingGhosts([]);
      return;
    }

    const now = Date.now();
    const isRapidTap =
      lastAdvanceAtRef.current > 0 && now - lastAdvanceAtRef.current < RAPID_TAP_THRESHOLD_MS;
    lastAdvanceAtRef.current = now;

    const nextStep = isRapidTap ? Math.min(DEPTH_SCALES.length - 1, depthStepRef.current + 1) : 0;
    depthStepRef.current = nextStep;
    const nextScale = DEPTH_SCALES[nextStep] ?? 0.64;

    const prevScale = currentScaleRef.current;
    ghostSeqRef.current += 1;
    const ghostKey = `${prevCard.uid}-${ghostSeqRef.current}`;
    const ghostZ = 20 + ghostSeqRef.current;

    setLeavingGhosts((prev) =>
      [...prev, { key: ghostKey, card: prevCard, scale: prevScale, zIndex: ghostZ }].slice(
        -MAX_GHOST_CARDS,
      ),
    );
    setCurrentScale(nextScale);

    const removeTimer = window.setTimeout(() => {
      setLeavingGhosts((prev) => prev.filter((item) => item.key !== ghostKey));
    }, 240);
    ghostCleanupTimersRef.current.push(removeTimer);

    if (resetDepthTimerRef.current !== null) {
      window.clearTimeout(resetDepthTimerRef.current);
    }
    resetDepthTimerRef.current = window.setTimeout(() => {
      resetDepthTimerRef.current = null;
      depthStepRef.current = 0;
      setCurrentScale(1);
      setLeavingGhosts([]);
    }, PAUSE_REBOUND_MS);
  }, [session.activeIndex, session.inSummary, isPausedByLegendary, currentCard]);

  useEffect(() => {
    if (!isSummaryGrid) {
      exitSelection();
      setBatchConfirmOpen(false);
      setSellAllSpecialConfirmOpen(false);
      setSummaryNotice(null);
    }
  }, [isSummaryGrid, exitSelection]);

  useEffect(() => {
    const validSelectable = new Set(
      session.cards
        .filter((c) => !session.soldUids.includes(c.uid) && !c.isLocked)
        .map((c) => c.uid),
    );
    pruneSelection(validSelectable);
  }, [session.cards, session.soldUids, pruneSelection]);

  const unsoldSellableCards = session.cards.filter(
    (c) => !soldSet.has(c.uid) && !c.isLocked && isCardSellable(c),
  );
  const unsoldSellableSCount = unsoldSellableCards.filter((c) => c.rarity === 'S').length;
  const unsoldSellableFCount = unsoldSellableCards.filter((c) => c.rarity === 'F').length;
  const sellableTotalGold = getSellableCardsTotalGold(unsoldSellableCards);

  const selectableSummaryUids = session.cards
    .filter((c) => !soldSet.has(c.uid) && !c.isLocked)
    .map((c) => c.uid);
  const allSummarySelected =
    selectableSummaryUids.length > 0 &&
    selectableSummaryUids.every((uid) => selectedUids.has(uid));

  const handleStageAdvance = () => {
    if (isPausedByLegendary) return;
    onAdvanceNext();
  };

  const handleQuickSellClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (isPausedByLegendary) return;
    const res = onSellCurrent();
    if (res.blockedByS) {
      setSAlertOpen(true);
    }
  };

  const executeSellAll = () => {
    setSellAllSpecialConfirmOpen(false);
    const res = onSellAllInSummary();
    if (res.blockedOnlyS) {
      setSAlertOpen(true);
    }
  };

  const handleSellAllClick = () => {
    if (unsoldSellableSCount > 0 || unsoldSellableFCount > 0) {
      setSellAllSpecialConfirmOpen(true);
      return;
    }
    executeSellAll();
  };

  const selectedSummaryCards = session.cards.filter(
    (c) => selectedUids.has(c.uid) && !soldSet.has(c.uid) && !c.isLocked,
  );
  const selectedSellableCards = selectedSummaryCards.filter((c) => isCardSellable(c));
  const selectedSCount = selectedSellableCards.filter((c) => c.rarity === 'S').length;
  const selectedFCount = selectedSellableCards.filter((c) => c.rarity === 'F').length;
  const selectedHasSF = selectedSCount > 0 || selectedFCount > 0;
  const selectedHasAF = selectedSummaryCards.some(
    (c) => c.rarity === 'S' || c.rarity === 'A' || c.rarity === 'F',
  );
  const selectedSellableGold = getSellableCardsTotalGold(selectedSellableCards);

  const executeBatchSell = () => {
    const targetUids = selectedSummaryCards.map((c) => c.uid);
    const res = onSellSelectedInSummary?.(targetUids);
    setBatchConfirmOpen(false);
    exitSelection();
    if (res && res.skippedSCount > 0) {
      setSAlertOpen(true);
    }
  };

  const handleBatchSellClick = () => {
    if (selectedSummaryCards.length === 0) return;
    if (selectedHasAF) {
      setBatchConfirmOpen(true);
      return;
    }
    executeBatchSell();
  };

  const handleBatchLockClick = () => {
    if (selectedUids.size === 0) return;
    const lockedCount = lockCards(Array.from(selectedUids));
    clearSelection();
    if (lockedCount > 0) {
      setSummaryNotice(`已锁定 ${lockedCount} 张人物卡`);
    }
  };

  const handleToggleSelectAllSummary = () => {
    if (allSummarySelected) {
      clearSelection();
    } else {
      selectAll(selectableSummaryUids);
    }
  };

  const portalToBody = (node: ReactNode) =>
    typeof document !== 'undefined' ? createPortal(node, document.body) : node;

  const sReminderModal = sAlertOpen
    ? portalToBody(
        <div
          onClick={(e) => {
            e.stopPropagation();
            setSAlertOpen(false);
          }}
          data-testid="s-unsellable-alert"
          role="alertdialog"
          aria-modal="true"
          className="font-sans-ui fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 text-white"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-[7px] border border-white/25 bg-[#1a1a1a] p-5 text-center shadow-2xl"
          >
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-[7px] bg-white/10 text-white">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h4 className="text-sm font-bold text-white">神级卡不可售卖</h4>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-300">
              「神」级名人卡仅可保留收藏，无法直接售卖换取金币。
            </p>
            <button
              type="button"
              onClick={() => setSAlertOpen(false)}
              data-testid="s-unsellable-close-btn"
              className="mt-4 w-full cursor-pointer rounded-[7px] bg-white py-2 text-xs font-semibold text-[#1a1a1a] hover:bg-white/90"
            >
              知道了
            </button>
          </div>
        </div>,
      )
    : null;

  const batchSFParts: string[] = [];
  if (selectedSCount > 0) batchSFParts.push(`${selectedSCount} 张神卡`);
  if (selectedFCount > 0) batchSFParts.push(`${selectedFCount} 张区卡`);

  const batchConfirmModal = batchConfirmOpen
    ? portalToBody(
        <div
          onClick={() => setBatchConfirmOpen(false)}
          data-testid="sell-confirm-dialog"
          role="alertdialog"
          aria-modal="true"
          className="font-sans-ui fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 text-white"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-[7px] border border-amber-300/45 bg-[#1a1a1a] p-5 text-center shadow-2xl"
          >
            <h4 className="text-sm font-bold text-white">确认批量售出所选人物卡？</h4>
            <p className="mt-2 text-xs leading-relaxed text-neutral-300">
              {selectedHasSF
                ? `本次出售包含 ${batchSFParts.join(' / ')}，共可获得 ${selectedSellableGold}G，确认出售吗？`
                : `将销毁 ${selectedSellableCards.length} 张可售人物卡并获得 ${selectedSellableGold}G，操作不可撤销。`}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={executeBatchSell}
                data-testid="confirm-sell-btn"
                className="flex-1 cursor-pointer rounded-[7px] bg-amber-400 py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-amber-300"
              >
                确认售出
              </button>
              <button
                type="button"
                onClick={() => setBatchConfirmOpen(false)}
                data-testid="cancel-sell-btn"
                className="flex-1 cursor-pointer rounded-[7px] border border-white/20 bg-white/10 py-2 text-sm text-white hover:bg-white/20"
              >
                取消
              </button>
            </div>
          </div>
        </div>,
      )
    : null;

  const sellAllSFParts: string[] = [];
  if (unsoldSellableSCount > 0) sellAllSFParts.push(`${unsoldSellableSCount} 张神卡`);
  if (unsoldSellableFCount > 0) sellAllSFParts.push(`${unsoldSellableFCount} 张区卡`);
  const sellAllSpecialConfirmModal = sellAllSpecialConfirmOpen
    ? portalToBody(
        <div
          onClick={() => setSellAllSpecialConfirmOpen(false)}
          data-testid="sell-all-special-confirm-dialog"
          role="alertdialog"
          aria-modal="true"
          className="font-sans-ui fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 text-white"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-[7px] border border-amber-300/45 bg-[#1a1a1a] p-5 text-center shadow-2xl"
          >
            <h4 className="text-sm font-bold text-white">确认卖出全部卡包人物？</h4>
            <p className="mt-2 text-xs leading-relaxed text-neutral-300">
              {`本次出售包含 ${sellAllSFParts.join(' / ')}，共可获得 ${sellableTotalGold}G，确认出售吗？`}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={executeSellAll}
                data-testid="sell-all-special-confirm-btn"
                className="flex-1 cursor-pointer rounded-[7px] bg-amber-400 py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-amber-300"
              >
                确定
              </button>
              <button
                type="button"
                onClick={() => setSellAllSpecialConfirmOpen(false)}
                data-testid="sell-all-special-cancel-btn"
                className="flex-1 cursor-pointer rounded-[7px] border border-white/20 bg-white/10 py-2 text-sm text-white hover:bg-white/20"
              >
                取消
              </button>
            </div>
          </div>
        </div>,
      )
    : null;

  if (isSummaryGrid) {
    const floatingSummaryActions =
      activeTab === 'pack' && !selectionMode ? (
        <div
          data-testid="summary-floating-actions"
          className="font-sans-ui fixed right-4 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 flex items-center gap-2.5 sm:right-8"
        >
          <button
            type="button"
            onClick={handleSellAllClick}
            disabled={unsoldSellableCards.length === 0}
            data-testid="sell-all-btn"
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border border-amber-300/55 bg-[#1a1a1a]/95 px-4 py-2.5 text-sm font-semibold text-amber-100 shadow-xl hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span>{`卖出全部（${sellableTotalGold}G）`}</span>
          </button>

          <button
            type="button"
            onClick={onComplete}
            data-testid="continue-open-pack-btn"
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] bg-white px-5 py-2.5 text-sm font-semibold text-[#1a1a1a] shadow-xl hover:bg-white/90"
          >
            <RotateCcw className="h-4 w-4 shrink-0" />
            <span>继续开包</span>
          </button>
        </div>
      ) : null;

    return (
      <div className="space-y-4 pb-28" data-testid="tenpull-summary-grid">
        {summaryNotice && (
          <div
            data-testid="summary-notice"
            className="rounded-[7px] border border-white/20 bg-white/8 px-3.5 py-2 text-xs text-white"
          >
            {summaryNotice}
          </div>
        )}

        {/* 总览网格：右上角带方形锁定键，禁用直接六维放大，长按进入选择模式 */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {session.cards.map((card) => (
            <SummaryCardItem
              key={card.uid}
              card={card}
              isSold={soldSet.has(card.uid)}
              selectionMode={selectionMode}
              isSelected={selectedUids.has(card.uid)}
              onToggleLock={toggleCardLock}
              onToggleSelect={toggleSelect}
              onInspectCard={onInspectCard}
              getPressHandlers={getPressHandlers}
              consumeSuppressedClick={consumeSuppressedClick}
            />
          ))}
        </div>

        {portalToBody(floatingSummaryActions)}

        <SelectionActionBar
          open={activeTab === 'pack' && selectionMode}
          selectedCount={selectedUids.size}
          selectedGoldTotal={selectedSellableGold}
          allSelected={allSummarySelected}
          hasSelectable={selectableSummaryUids.length > 0}
          onToggleSelectAll={handleToggleSelectAllSummary}
          onSell={handleBatchSellClick}
          onLock={handleBatchLockClick}
          onCancel={exitSelection}
        />

        {sReminderModal}
        {batchConfirmModal}
        {sellAllSpecialConfirmModal}
      </div>
    );
  }

  return portalToBody(
    <div
      onClick={handleStageAdvance}
      data-testid="tenpull-sequential-stage"
      className="font-sans-ui fixed inset-0 z-40 flex cursor-pointer flex-col items-center justify-center bg-[#090b10]/92 px-4 pb-8 text-white select-none"
    >
      {/* 景深走廊式连点切卡舞台：旧卡平滑淡出，新卡在后方递进缩小，停顿后回正 */}
      <div className="flex flex-col items-center">
        <div className="relative flex w-[min(82vw,340px)] items-center justify-center">
          {/* 旧卡淡出残影（上限 4 张，处于前层平滑消散，减少闪烁） */}
          {leavingGhosts.map((ghost) => (
            <motion.div
              key={ghost.key}
              aria-hidden="true"
              data-testid="tenpull-leaving-ghost"
              initial={{ opacity: 0.92, scale: ghost.scale }}
              animate={{ opacity: 0, scale: ghost.scale }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              style={{ zIndex: ghost.zIndex }}
              className="pointer-events-none absolute inset-0"
            >
              <HumanCardView card={ghost.card} enableTilt={false} />
            </motion.div>
          ))}

          {/* 当前激活卡面（外上方含场景 A「新」标签） */}
          <motion.div
            key={currentCard.uid}
            initial={{
              opacity: 0.35,
              scale: Math.max(0.6, currentScale * 0.94),
            }}
            animate={{ opacity: 1, scale: currentScale }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            data-depth-scale={currentScale}
            className="pointer-events-none relative z-10 w-full"
            data-testid="tenpull-current-card"
          >
            {currentCard.isNew && (
              <span
                data-testid="sequential-new-badge"
                className="pointer-events-none absolute left-0 bottom-[calc(100%+2px)] z-30 inline-flex items-center justify-center rounded-none bg-amber-400 px-1.5 py-0.5 text-xs font-bold leading-none text-[#1a1a1a] opacity-80"
              >
                新
              </span>
            )}
            <HumanCardView card={currentCard} enableTilt={false} />
          </motion.div>
        </div>

        <button
          type="button"
          onClick={handleQuickSellClick}
          data-testid="quick-sell-btn"
          className="relative z-30 mt-5 inline-flex cursor-pointer items-center gap-2 rounded-[7px] border border-amber-300/60 bg-amber-500 px-6 py-2.5 text-xs font-semibold text-[#1a1a1a] shadow-lg shadow-amber-500/25 hover:bg-amber-400"
        >
          <Coins className="h-3.5 w-3.5" />
          <span>{`直接售出 ${currentCard.goldValue}G`}</span>
        </button>
      </div>

      {/* 底部极简全宽进度条：左端到右端，极细竖线分割，仅点亮已抽格子 */}
      <div
        data-testid="tenpull-progress-bar"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 grid h-2.5 w-full grid-cols-10 border-t border-white/15 bg-white/10"
      >
        {session.cards.map((card, idx) => {
          const isLit = idx <= session.activeIndex;
          return (
            <div
              key={card.uid}
              data-testid={`tenpull-progress-segment-${idx}`}
              data-lit={isLit ? 'true' : 'false'}
              className={`h-full border-r border-white/25 transition-colors duration-150 last:border-r-0 ${
                isLit ? 'bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)]' : 'bg-transparent'
              }`}
            />
          );
        })}
      </div>

      {sReminderModal}
    </div>,
  );
}
