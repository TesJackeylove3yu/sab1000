import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { AlertCircle, Coins, RotateCcw, Trash2 } from 'lucide-react';
import { getSellableCardsTotalGold, isCardSellable } from '../../engine/pricing';
import {
  ActivePullSession,
  BatchSellResult,
  SellAllResult,
  SellCurrentCardResult,
} from '../../store/useGameStore';
import { HumanCard } from '../../types/card';
import { HumanCardView } from '../card/HumanCardView';
import {
  CardSelectCheckbox,
  SelectionActionBar,
  useCardSelection,
} from '../card/SelectionControls';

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
  onZoomRadar,
  onInspectCard,
}: TenPullResultsProps) {
  const [sAlertOpen, setSAlertOpen] = useState(false);
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false);

  const {
    selectionMode,
    selectedUids,
    exitSelection,
    toggleSelect,
    pruneSelection,
    getPressHandlers,
    consumeSuppressedClick,
  } = useCardSelection();

  const soldSet = new Set(session.soldUids);
  const currentCard = session.cards[session.activeIndex] ?? session.cards[0]!;
  const isSummaryGrid = session.inSummary && !isPausedByLegendary;

  useEffect(() => {
    if (!isSummaryGrid) {
      exitSelection();
      setBatchConfirmOpen(false);
    }
  }, [isSummaryGrid, exitSelection]);

  useEffect(() => {
    const validUnsold = new Set(
      session.cards.filter((c) => !session.soldUids.includes(c.uid)).map((c) => c.uid),
    );
    pruneSelection(validUnsold);
  }, [session.cards, session.soldUids, pruneSelection]);

  const unsoldSellableCards = session.cards.filter(
    (c) => !soldSet.has(c.uid) && isCardSellable(c),
  );
  const sellableTotalGold = getSellableCardsTotalGold(unsoldSellableCards);
  const hasUnsoldSCard = session.cards.some(
    (c) => !soldSet.has(c.uid) && !isCardSellable(c),
  );

  const handleQuickSellClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const res = onSellCurrent();
    if (res.blockedByS) {
      setSAlertOpen(true);
    }
  };

  const handleSellAllClick = () => {
    const res = onSellAllInSummary();
    if (res.blockedOnlyS) {
      setSAlertOpen(true);
    }
  };

  const selectedSummaryCards = session.cards.filter(
    (c) => selectedUids.has(c.uid) && !soldSet.has(c.uid),
  );
  const selectedSellableCards = selectedSummaryCards.filter((c) => isCardSellable(c));
  const selectedHasS = selectedSummaryCards.some((c) => !isCardSellable(c));
  const selectedHasAF = selectedSummaryCards.some(
    (c) => c.rarity === 'A' || c.rarity === 'F',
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
    if (selectedSellableCards.length === 0 && selectedHasS) {
      setSAlertOpen(true);
      return;
    }
    if (selectedHasAF) {
      setBatchConfirmOpen(true);
      return;
    }
    executeBatchSell();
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
          className="font-sans-ui fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 text-white backdrop-blur-xs"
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
              「神」级名人卡仅可保留收藏或通过赠卡码转赠他人，无法直接售卖换取金币。
            </p>
            <button
              type="button"
              onClick={() => setSAlertOpen(false)}
              data-testid="s-unsellable-close-btn"
              className="mt-4 w-full cursor-pointer rounded-[7px] bg-white py-2 text-xs font-semibold text-[#1a1a1a] transition hover:bg-white/90"
            >
              知道了
            </button>
          </div>
        </div>,
      )
    : null;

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
              将销毁 {selectedSellableCards.length} 张可售人物卡并获得 {selectedSellableGold}G
              {selectedHasS ? '（「神」级卡将自动保留）' : ''}，操作不可撤销。
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={executeBatchSell}
                data-testid="confirm-sell-btn"
                className="flex-1 cursor-pointer rounded-[7px] bg-amber-400 py-2 text-sm font-semibold text-[#1a1a1a] transition hover:bg-amber-300"
              >
                确认售出
              </button>
              <button
                type="button"
                onClick={() => setBatchConfirmOpen(false)}
                data-testid="cancel-sell-btn"
                className="flex-1 cursor-pointer rounded-[7px] border border-white/20 bg-white/10 py-2 text-sm text-white transition hover:bg-white/20"
              >
                取消
              </button>
            </div>
          </div>
        </div>,
      )
    : null;

  if (isSummaryGrid) {
    return (
      <div className="space-y-5 pb-14" data-testid="tenpull-summary-grid">
        {/* 总览操作区：一键售出全部 & 继续开包 */}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleSellAllClick}
            disabled={unsoldSellableCards.length === 0 && !hasUnsoldSCard}
            data-testid="sell-all-btn"
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border border-amber-300/45 bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>
              {unsoldSellableCards.length > 0
                ? `一键售出全部 (${sellableTotalGold}G)`
                : hasUnsoldSCard
                  ? '一键售出全部 (仅余神卡)'
                  : '已全部售出'}
            </span>
          </button>

          <button
            type="button"
            onClick={onComplete}
            data-testid="continue-open-pack-btn"
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] bg-white px-5 py-2 text-xs font-semibold text-[#1a1a1a] transition hover:bg-white/90"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>继续开包</span>
          </button>
        </div>

        {/* 总览网格：支持长按多选，正常状态点击全屏查看 */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {session.cards.map((card) => {
            const isSold = soldSet.has(card.uid);
            const canSelect = !isSold;
            const pressHandlers = getPressHandlers(card.uid, canSelect);
            const isSelected = selectedUids.has(card.uid);

            return (
              <div
                key={card.uid}
                data-testid={`summary-card-${card.uid}`}
                className="relative w-full select-none"
                {...pressHandlers}
              >
                {selectionMode && canSelect && (
                  <CardSelectCheckbox
                    uid={card.uid}
                    cardName={card.name}
                    selected={isSelected}
                    onToggle={toggleSelect}
                  />
                )}

                <div className={isSold ? 'opacity-45 grayscale-[35%] transition' : ''}>
                  <HumanCardView
                    card={card}
                    onZoomRadar={selectionMode ? undefined : onZoomRadar}
                    onClick={
                      isSold
                        ? undefined
                        : (clickedCard) => {
                            if (consumeSuppressedClick(clickedCard.uid)) return;
                            if (selectionMode) {
                              toggleSelect(clickedCard.uid);
                              return;
                            }
                            onInspectCard(clickedCard);
                          }
                    }
                    enableTilt={!selectionMode && !isSold}
                  />
                </div>
                {isSold && (
                  <span className="pointer-events-none absolute top-2 right-2 z-30 rounded-[7px] bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-white/20">
                    已售出
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <SelectionActionBar
          open={selectionMode}
          selectedCount={selectedUids.size}
          onSell={handleBatchSellClick}
          onCancel={exitSelection}
        />

        {sReminderModal}
        {batchConfirmModal}
      </div>
    );
  }

  const isCurrentS = !isCardSellable(currentCard);

  return portalToBody(
    <div
      onClick={onAdvanceNext}
      data-testid="tenpull-sequential-stage"
      className="font-sans-ui fixed inset-0 z-40 flex cursor-pointer flex-col items-center justify-center bg-black/88 px-4 pb-8 text-white select-none"
    >
      {/* 仅高亮当前卡面与售出按钮；卡面禁止悬停与点击查看，点击任意处翻开下一张 */}
      <div className="flex flex-col items-center">
        <motion.div
          key={currentCard.uid}
          initial={{ opacity: 0, scale: 0.9, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 340, damping: 26 }}
          className="pointer-events-none w-[min(82vw,340px)] shadow-[0_0_60px_-8px_rgba(255,255,255,0.22)]"
          data-testid="tenpull-current-card"
        >
          <HumanCardView card={currentCard} enableTilt={false} />
        </motion.div>

        <button
          type="button"
          onClick={handleQuickSellClick}
          data-testid="quick-sell-btn"
          className={`mt-5 inline-flex cursor-pointer items-center gap-2 rounded-[7px] border px-6 py-2.5 text-xs font-semibold shadow-lg transition active:scale-95 ${
            isCurrentS
              ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
              : 'border-amber-300/60 bg-amber-500 text-[#1a1a1a] shadow-amber-500/25 hover:bg-amber-400'
          }`}
        >
          <Coins className="h-3.5 w-3.5" />
          <span>
            {isCurrentS ? '直接售出（神卡不可售）' : `直接售出 ${currentCard.goldValue}G`}
          </span>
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
