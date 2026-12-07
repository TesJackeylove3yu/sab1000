import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Lock, Maximize2, Trash2, Unlock, X } from 'lucide-react';
import { isCardSellable } from '../../engine/pricing';
import { useGameStore } from '../../store/useGameStore';
import { HumanCard, RARITY_META } from '../../types/card';
import { HumanCardView } from '../card/HumanCardView';

interface CardInspectModalProps {
  cardUid: string | null;
  onClose: () => void;
  onZoomRadar: (card: HumanCard) => void;
  onOpenFullscreen: (card: HumanCard) => void;
  onActionNotice?: (text: string) => void;
}

type ModalSubState =
  | 'idle'
  | 's-unsellable'
  | 'confirm-sell';

export function CardInspectModal({
  cardUid,
  onClose,
  onZoomRadar,
  onOpenFullscreen,
  onActionNotice,
}: CardInspectModalProps) {
  const card = useGameStore((s) =>
    cardUid ? (s.collection.find((c) => c.uid === cardUid) ?? null) : null,
  );
  const sellCollectionCard = useGameStore((s) => s.sellCollectionCard);
  const toggleCardLock = useGameStore((s) => s.toggleCardLock);

  const [subState, setSubState] = useState<ModalSubState>('idle');

  useEffect(() => {
    if (!card) return;
    setSubState('idle');
  }, [card?.uid]);

  useEffect(() => {
    if (!card) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSubState('idle');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [card, onClose]);

  const isVisible = Boolean(card);

  const handleSellClick = () => {
    if (!card || card.isLocked) return;
    if (!isCardSellable(card)) {
      setSubState('s-unsellable');
      return;
    }
    if (card.rarity === 'S' || card.rarity === 'A' || card.rarity === 'F') {
      setSubState('confirm-sell');
      return;
    }
    const res = sellCollectionCard(card.uid);
    if (res.sold) {
      onActionNotice?.(`已售出「${card.name}」，获得 ${res.goldEarned}G`);
      onClose();
    }
  };

  const handleToggleLock = () => {
    if (!card) return;
    const nextLocked = toggleCardLock(card.uid);
    onActionNotice?.(nextLocked ? `已锁定「${card.name}」` : `已解锁「${card.name}」`);
  };

  const handleConfirmSell = () => {
    if (!card) return;
    const res = sellCollectionCard(card.uid);
    if (res.blockedByS) {
      setSubState('s-unsellable');
      return;
    }
    if (res.sold) {
      onActionNotice?.(`已售出「${card.name}」，获得 ${res.goldEarned}G`);
      onClose();
    }
  };

  const meta = card ? RARITY_META[card.rarity] : null;
  const sellable = card ? isCardSellable(card) : false;

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="card-inspect-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          data-testid="card-inspect-modal"
          role="dialog"
          aria-modal="true"
          className="font-sans-ui fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/82 p-4 text-white"
        >
          {card &&
            meta && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="relative flex w-full max-w-[390px] flex-col items-center"
              >
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭详情"
                  data-testid="inspect-close-btn"
                  className="mb-3 self-end cursor-pointer rounded-[7px] border border-white/18 bg-white/10 p-1.5 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>

                <div className="w-[min(84vw,350px)]">
                  <HumanCardView
                    card={card}
                    onZoomRadar={onZoomRadar}
                    enableTilt={true}
                  />
                </div>

                {/* 卡面正下方横排 3 个按钮：售卖 / 锁定(解锁) / 全屏展示 */}
                <div className="mt-4 grid w-[min(84vw,350px)] grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(card.isLocked)}
                    onClick={handleSellClick}
                    data-testid="inspect-sell-btn"
                    className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-[7px] border px-2 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm ${
                      sellable && !card.isLocked
                        ? 'border-amber-300/60 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
                        : 'border-white/20 bg-white/10 text-white hover:bg-white/18'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {card.isLocked
                        ? '已锁定'
                        : sellable
                          ? `售卖 (+${card.goldValue}G)`
                          : '售卖 (不可售)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleLock}
                    data-testid="inspect-lock-btn"
                    aria-pressed={Boolean(card.isLocked)}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-[7px] border px-2 py-2.5 text-xs font-semibold sm:text-sm ${
                      card.isLocked
                        ? 'border-amber-300/70 bg-amber-400/25 text-amber-100 hover:bg-amber-400/35'
                        : 'border-white/25 bg-white/12 text-white hover:bg-white/22'
                    }`}
                  >
                    {card.isLocked ? (
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{card.isLocked ? '解锁' : '锁定'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenFullscreen(card)}
                    data-testid="inspect-fullscreen-btn"
                    className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-[7px] border border-white bg-white px-2 py-2.5 text-xs font-semibold text-[#1a1a1a] hover:bg-white/90 sm:text-sm"
                  >
                    <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                    <span>全屏展示</span>
                  </button>
                </div>

                {/* 二次确认与禁售提醒浮层 */}
                {subState === 's-unsellable' && (
                  <div
                    data-testid="s-unsellable-alert"
                    role="alertdialog"
                    aria-modal="true"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
                    onClick={() => setSubState('idle')}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-xs rounded-[7px] border border-white/25 bg-[#1a1a1a] p-5 text-center shadow-2xl"
                    >
                      <h4 className="text-sm font-bold text-white">神级卡不可售卖</h4>
                      <p className="mt-2 text-xs leading-relaxed text-neutral-300">
                        「神」级名人卡仅可保留收藏，无法直接售卖换取金币。
                      </p>
                      <button
                        type="button"
                        onClick={() => setSubState('idle')}
                        data-testid="s-unsellable-close-btn"
                        className="mt-4 w-full cursor-pointer rounded-[7px] bg-white py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-white/90"
                      >
                        知道了
                      </button>
                    </div>
                  </div>
                )}

                {subState === 'confirm-sell' && (
                  <div
                    data-testid="sell-confirm-dialog"
                    role="alertdialog"
                    aria-modal="true"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
                    onClick={() => setSubState('idle')}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-xs rounded-[7px] border border-amber-300/45 bg-[#1a1a1a] p-5 text-center shadow-2xl"
                    >
                      <h4 className="text-sm font-bold text-white">
                        确认售出「{meta.label}」人物卡？
                      </h4>
                      <p className="mt-2 text-xs leading-relaxed text-neutral-300">
                        售出「{card.name}」将销毁该卡并获得 {card.goldValue}G
                        {card.rarity === 'F' ? '（「区」卡默认价值 0G）' : ''}，操作不可撤销。
                      </p>
                      <div className="mt-4 flex gap-2">
                        <button
                          type="button"
                          onClick={handleConfirmSell}
                          data-testid="confirm-sell-btn"
                          className="flex-1 cursor-pointer rounded-[7px] bg-amber-400 py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-amber-300"
                        >
                          确认售出
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubState('idle')}
                          data-testid="cancel-sell-btn"
                          className="flex-1 cursor-pointer rounded-[7px] border border-white/20 bg-white/10 py-2 text-sm text-white hover:bg-white/20"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  </div>
                )}

              </div>
            )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
