import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Maximize2, Send, Trash2, X } from 'lucide-react';
import { isCardSellable } from '../../engine/pricing';
import { useGameStore } from '../../store/useGameStore';
import { HumanCard, RARITY_META } from '../../types/card';
import { HumanCardView } from '../card/HumanCardView';

interface CardInspectModalProps {
  card: HumanCard | null;
  onClose: () => void;
  onZoomRadar: (card: HumanCard) => void;
  onOpenFullscreen: (card: HumanCard) => void;
  onActionNotice?: (text: string) => void;
}

type ModalSubState =
  | 'idle'
  | 's-unsellable'
  | 'confirm-sell'
  | 'confirm-gift'
  | 'gift-done';

export function CardInspectModal({
  card,
  onClose,
  onZoomRadar,
  onOpenFullscreen,
  onActionNotice,
}: CardInspectModalProps) {
  const sellCollectionCard = useGameStore((s) => s.sellCollectionCard);
  const giftCollectionCard = useGameStore((s) => s.giftCollectionCard);

  const [subState, setSubState] = useState<ModalSubState>('idle');
  const [giftCode, setGiftCode] = useState<string>('');
  const [giftCardName, setGiftCardName] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!card) return;
    setSubState('idle');
    setGiftCode('');
    setGiftCardName('');
    setCopied(false);
  }, [card?.uid]);

  useEffect(() => {
    if (!card && subState !== 'gift-done') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSubState('idle');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [card, subState, onClose]);

  const isVisible = Boolean(card) || subState === 'gift-done';

  const handleSellClick = () => {
    if (!card) return;
    if (!isCardSellable(card)) {
      setSubState('s-unsellable');
      return;
    }
    if (card.rarity === 'A' || card.rarity === 'F') {
      setSubState('confirm-sell');
      return;
    }
    const res = sellCollectionCard(card.uid);
    if (res.sold) {
      onActionNotice?.(`已售出「${card.name}」，获得 ${res.goldEarned}G`);
      onClose();
    }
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

  const handleConfirmGift = () => {
    if (!card) return;
    const res = giftCollectionCard(card.uid);
    if (!res.ok) {
      onClose();
      return;
    }
    setGiftCode(res.code);
    setGiftCardName(res.card.name);
    setSubState('gift-done');
    onActionNotice?.(`已生成「${res.card.name}」赠卡码并从库存扣除`);
  };

  const handleCopyGiftCode = async () => {
    if (!giftCode) return;
    try {
      await navigator.clipboard?.writeText(giftCode);
      setCopied(true);
    } catch {
      setCopied(false);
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
          onClick={() => {
            if (subState !== 'gift-done') {
              onClose();
            }
          }}
          data-testid="card-inspect-modal"
          role="dialog"
          aria-modal="true"
          className="font-sans-ui fixed inset-0 z-40 flex flex-col items-center justify-center bg-black/80 p-4 text-white backdrop-blur-xs"
        >
          {subState === 'gift-done' ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              onClick={(e) => e.stopPropagation()}
              data-testid="gift-code-result"
              className="w-full max-w-md rounded-[7px] border border-white/20 bg-[#1a1a1a] p-5 text-white shadow-2xl"
            >
              <h3 className="text-lg font-bold text-white">赠卡码已生成</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-300">
                人物卡「{giftCardName}」已从您的库存扣除。请将下方赠卡码复制发送给好友（关闭窗口后将无法再次查看）。
              </p>

              <textarea
                readOnly
                value={giftCode}
                rows={4}
                data-testid="gift-code-output"
                onClick={(e) => (e.currentTarget as HTMLTextAreaElement).select()}
                className="mt-3 w-full rounded-[7px] border border-white/18 bg-[#121212] p-2.5 text-xs text-white select-all focus:outline-none"
              />

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={handleCopyGiftCode}
                  data-testid="gift-copy-btn"
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] bg-white py-2.5 text-sm font-semibold text-[#1a1a1a] transition hover:bg-white/90"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copied ? '已复制赠卡码' : '复制赠卡码'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubState('idle');
                    onClose();
                  }}
                  data-testid="gift-done-close-btn"
                  className="cursor-pointer rounded-[7px] border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/20"
                >
                  完成
                </button>
              </div>
            </motion.div>
          ) : (
            card &&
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
                  className="mb-3 self-end cursor-pointer rounded-[7px] border border-white/18 bg-white/10 p-1.5 text-white transition hover:bg-white/20"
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

                {/* 卡面正下方横排 3 个按钮 */}
                <div className="mt-4 grid w-[min(84vw,350px)] grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={handleSellClick}
                    data-testid="inspect-sell-btn"
                    className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-[7px] border px-2 py-2.5 text-xs font-semibold transition sm:text-sm ${
                      sellable
                        ? 'border-amber-300/60 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
                        : 'border-white/20 bg-white/10 text-white hover:bg-white/18'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {sellable ? `售卖 (+${card.goldValue}G)` : '售卖 (不可售)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubState('confirm-gift')}
                    data-testid="inspect-gift-btn"
                    className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-[7px] border border-white/25 bg-white/12 px-2 py-2.5 text-xs font-semibold text-white transition hover:bg-white/22 sm:text-sm"
                  >
                    <Send className="h-3.5 w-3.5 shrink-0" />
                    <span>赠送</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenFullscreen(card)}
                    data-testid="inspect-fullscreen-btn"
                    className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-[7px] border border-white bg-white px-2 py-2.5 text-xs font-semibold text-[#1a1a1a] transition hover:bg-white/90 sm:text-sm"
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
                        「神」级名人卡仅可保留收藏或通过赠卡码转赠他人，无法直接售卖换取金币。
                      </p>
                      <button
                        type="button"
                        onClick={() => setSubState('idle')}
                        data-testid="s-unsellable-close-btn"
                        className="mt-4 w-full cursor-pointer rounded-[7px] bg-white py-2 text-sm font-semibold text-[#1a1a1a] transition hover:bg-white/90"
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
                          className="flex-1 cursor-pointer rounded-[7px] bg-amber-400 py-2 text-sm font-semibold text-[#1a1a1a] transition hover:bg-amber-300"
                        >
                          确认售出
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubState('idle')}
                          data-testid="cancel-sell-btn"
                          className="flex-1 cursor-pointer rounded-[7px] border border-white/20 bg-white/10 py-2 text-sm text-white transition hover:bg-white/20"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {subState === 'confirm-gift' && (
                  <div
                    data-testid="gift-confirm-dialog"
                    role="alertdialog"
                    aria-modal="true"
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
                    onClick={() => setSubState('idle')}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-xs rounded-[7px] border border-white/25 bg-[#1a1a1a] p-5 text-center shadow-2xl"
                    >
                      <h4 className="text-sm font-bold text-white">确认生成赠卡码？</h4>
                      <p className="mt-2 text-xs leading-relaxed text-neutral-300">
                        生成「{card.name}」的赠卡码后，该卡将立即从您的库存中扣除。
                      </p>
                      <div className="mt-4 flex gap-2">
                        <button
                          type="button"
                          onClick={handleConfirmGift}
                          data-testid="gift-confirm-submit-btn"
                          className="flex-1 cursor-pointer rounded-[7px] bg-white py-2 text-sm font-semibold text-[#1a1a1a] transition hover:bg-white/90"
                        >
                          确认生成并扣除
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubState('idle')}
                          data-testid="gift-confirm-cancel-btn"
                          className="flex-1 cursor-pointer rounded-[7px] border border-white/20 bg-white/10 py-2 text-sm text-white transition hover:bg-white/20"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
