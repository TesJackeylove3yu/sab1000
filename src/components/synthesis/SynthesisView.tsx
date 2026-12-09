import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Plus, Sparkles, X } from 'lucide-react';
import { SYNTHESIS_MAX_CARDS, SYNTHESIS_MIN_CARDS, SynthesisRarity } from '../../engine/synthesis';
import { playPackSelect } from '../../services/sfx';
import { useGameStore } from '../../store/useGameStore';
import { HumanCard, RARITY_META } from '../../types/card';
import { HumanCardView } from '../card/HumanCardView';
import { SynthesisClaimOverlay } from './SynthesisClaimOverlay';

const INITIAL_VISIBLE_COUNT = 24;
const LOAD_MORE_BATCH_SIZE = 24;

interface SynthesisViewProps {
  onZoomRadar: (card: HumanCard) => void;
  onBlockingModalChange?: (blocking: boolean) => void;
}

interface PickerCardItemProps {
  card: HumanCard;
  isSelected: boolean;
  isLocked: boolean;
  isWrongRarity: boolean;
  isSlotsFull: boolean;
  onToggleCard: (card: HumanCard) => void;
  onTouchDragCandidate?: (card: HumanCard, clientX: number, clientY: number, width: number) => void;
  onHtmlDragStart?: (card: HumanCard) => void;
  onHtmlDragEnd?: () => void;
  shouldSuppressClick?: (uid: string) => boolean;
}

const SynthesisPickerCardItem = memo(function SynthesisPickerCardItem({
  card,
  isSelected,
  isLocked,
  isWrongRarity,
  isSlotsFull,
  onToggleCard,
  onTouchDragCandidate,
  onHtmlDragStart,
  onHtmlDragEnd,
  shouldSuppressClick,
}: PickerCardItemProps) {
  const disabled = isLocked || isWrongRarity || (!isSelected && isSlotsFull);
  const canDrag = !disabled && !isSelected;

  const handleClick = useCallback(() => {
    if (disabled || shouldSuppressClick?.(card.uid)) return;
    onToggleCard(card);
  }, [disabled, onToggleCard, card, shouldSuppressClick]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (!canDrag || e.touches.length !== 1 || !onTouchDragCandidate) return;
      const touch = e.touches[0];
      if (!touch) return;
      const rect = e.currentTarget.getBoundingClientRect();
      onTouchDragCandidate(card, touch.clientX, touch.clientY, rect.width || 140);
    },
    [canDrag, onTouchDragCandidate, card],
  );

  const handleDragStart = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!canDrag) {
        e.preventDefault();
        return;
      }
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.uid);
      onHtmlDragStart?.(card);
    },
    [canDrag, card, onHtmlDragStart],
  );

  return (
    <div
      data-testid={`synthesis-picker-card-${card.uid}`}
      data-locked={isLocked ? 'true' : 'false'}
      data-selected={isSelected ? 'true' : 'false'}
      aria-disabled={disabled}
      draggable={canDrag}
      onTouchStart={handleTouchStart}
      onDragStart={handleDragStart}
      onDragEnd={onHtmlDragEnd}
      className={`relative w-full select-none transition-opacity ${
        isWrongRarity ? 'opacity-35 grayscale' : ''
      } ${!isSelected && isSlotsFull && !isLocked && !isWrongRarity ? 'opacity-60' : ''}`}
    >
      {isSelected && (
        <span
          data-testid={`synthesis-selected-badge-${card.uid}`}
          className="pointer-events-none absolute top-2 left-2 z-30 rounded-[7px] border border-amber-300 bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-[#1a1a1a] shadow"
        >
          已放入
        </span>
      )}

      {isLocked && (
        <div
          data-testid={`synthesis-locked-mask-${card.uid}`}
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-[7px] bg-black/55"
        >
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-[7px] border border-amber-300/60 bg-black/80 text-amber-300 shadow">
            <Lock className="h-4 w-4 stroke-[2.2]" />
          </span>
        </div>
      )}

      <div className={isSelected ? 'rounded-[7px] ring-2 ring-amber-400' : ''}>
        <HumanCardView
          card={card}
          variant="grid"
          onZoomRadar={undefined}
          onClick={disabled ? undefined : handleClick}
          enableTilt={false}
        />
      </div>
    </div>
  );
});

export function SynthesisView({
  onZoomRadar,
  onBlockingModalChange,
}: SynthesisViewProps) {
  const activeTab = useGameStore((s) => s.activeTab);
  const collectionIndex = useGameStore((s) => s.collectionIndex);
  const synthesizeCardsAction = useGameStore((s) => s.synthesizeCardsAction);
  const setActiveTab = useGameStore((s) => s.setActiveTab);

  const synthesisPrefs = useGameStore((s) => s.synthesisPrefs);
  const setSynthesisPrefs = useGameStore((s) => s.setSynthesisPrefs);
  const { slotUids, rarityFilter, dupOnly } = synthesisPrefs;

  const setSlotUids = useCallback(
    (value: string[] | ((prev: string[]) => string[])) => {
      setSynthesisPrefs((prev) => {
        const nextSlotUids = typeof value === 'function' ? value(prev.slotUids) : value;
        if (nextSlotUids === prev.slotUids) return prev;
        return { ...prev, slotUids: nextSlotUids };
      });
    },
    [setSynthesisPrefs],
  );
  const setRarityFilter = useCallback(
    (
      value:
        | ('all' | SynthesisRarity)
        | ((prev: 'all' | SynthesisRarity) => 'all' | SynthesisRarity),
    ) => {
      setSynthesisPrefs((prev) => ({
        ...prev,
        rarityFilter: typeof value === 'function' ? value(prev.rarityFilter) : value,
      }));
    },
    [setSynthesisPrefs],
  );
  const setDupOnly = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      setSynthesisPrefs((prev) => ({
        ...prev,
        dupOnly: typeof value === 'function' ? value(prev.dupOnly) : value,
      }));
    },
    [setSynthesisPrefs],
  );

  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_COUNT);
  const [notice, setNotice] = useState<string | null>(null);
  const [claimState, setClaimState] = useState<{
    card: HumanCard;
    rewardedType: 'new-special' | 'completed-fallback-d';
  } | null>(null);
  const [failRefundGold, setFailRefundGold] = useState<number | null>(null);
  const [draggingCardState, setDraggingCardState] = useState<{
    card: HumanCard;
    x: number;
    y: number;
    width: number;
  } | null>(null);
  const [htmlDraggingUid, setHtmlDraggingUid] = useState<string | null>(null);
  const [isOverSlots, setIsOverSlots] = useState(false);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const slotsSectionRef = useRef<HTMLElement | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const pendingTouchRef = useRef<{
    card: HumanCard;
    startX: number;
    startY: number;
    width: number;
  } | null>(null);
  const activeDragCardRef = useRef<HumanCard | null>(null);
  const suppressClickRef = useRef<{ uid: string; until: number } | null>(null);

  const isBlocking = claimState !== null || failRefundGold !== null || draggingCardState !== null;
  useEffect(() => {
    onBlockingModalChange?.(isBlocking);
    return () => {
      onBlockingModalChange?.(false);
    };
  }, [isBlocking, onBlockingModalChange]);

  // 自动清理已不再存在于库存中的槽位 UID
  useEffect(() => {
    setSlotUids((prev) => {
      const next = prev.filter((uid) => {
        const card = collectionIndex.byUid[uid];
        return card && !card.isLocked && (card.rarity === 'S' || card.rarity === 'F');
      });
      return next.length === prev.length ? prev : next;
    });
  }, [collectionIndex, setSlotUids]);

  // 直接从 S/F 专属索引桶取值，彻底跳过海量普通卡
  const sfCards = useMemo(() => {
    const list: HumanCard[] = [];
    for (const uid of collectionIndex.sfUids) {
      const card = collectionIndex.byUid[uid];
      if (card) list.push(card);
    }
    return list.sort((a, b) => {
      // 未锁定优先，同锁态按神->区及最新获得排序
      const lockDiff = Number(Boolean(a.isLocked)) - Number(Boolean(b.isLocked));
      if (lockDiff !== 0) return lockDiff;
      if (a.rarity !== b.rarity) return a.rarity === 'S' ? -1 : 1;
      return b.obtainedAt - a.obtainedAt;
    });
  }, [collectionIndex]);

  const cardByUid = useMemo(() => new Map(sfCards.map((c) => [c.uid, c])), [sfCards]);

  const slotCards = useMemo(
    () => slotUids.map((uid) => cardByUid.get(uid)).filter((c): c is HumanCard => Boolean(c)),
    [slotUids, cardByUid],
  );

  const lockedRarity: SynthesisRarity | null =
    slotCards.length > 0 ? (slotCards[0]!.rarity === 'F' ? 'F' : 'S') : null;

  const sfGroupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const card of sfCards) {
      const key = card.templateId ?? card.name;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [sfCards]);

  const filteredSfCards = useMemo(() => {
    return sfCards.filter((card) => {
      if (rarityFilter !== 'all' && card.rarity !== rarityFilter) return false;
      if (dupOnly) {
        const key = card.templateId ?? card.name;
        if ((sfGroupCounts.get(key) ?? 0) < 2) return false;
      }
      return true;
    });
  }, [sfCards, rarityFilter, dupOnly, sfGroupCounts]);

  const visibleCards = useMemo(
    () => filteredSfCards.slice(0, visibleCount),
    [filteredSfCards, visibleCount],
  );
  const hasMoreCards = visibleCount < filteredSfCards.length;

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_COUNT);
  }, [rarityFilter, dupOnly]);

  useEffect(() => {
    if (!hasMoreCards || activeTab !== 'synthesis') return;
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const scrollRoot = sentinel.closest('[data-testid="page-synthesis"]');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) =>
            Math.min(filteredSfCards.length, prev + LOAD_MORE_BATCH_SIZE),
          );
        }
      },
      { root: scrollRoot, rootMargin: '300px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreCards, activeTab, filteredSfCards.length]);

  const slotUidSet = useMemo(() => new Set(slotUids), [slotUids]);

  const addCardToSlot = useCallback(
    (card: HumanCard) => {
      setNotice(null);
      if (card.isLocked) return;
      if (card.rarity !== 'S' && card.rarity !== 'F') return;

      setSlotUids((prev) => {
        if (prev.includes(card.uid)) return prev;
        if (prev.length >= SYNTHESIS_MAX_CARDS) return prev;
        const first = prev.length > 0 ? cardByUid.get(prev[0]!) : null;
        if (first && first.rarity !== card.rarity) return prev;
        playPackSelect();
        return [...prev, card.uid];
      });
    },
    [cardByUid],
  );

  const handleTogglePickerCard = useCallback(
    (card: HumanCard) => {
      setNotice(null);
      if (card.isLocked) return;
      if (card.rarity !== 'S' && card.rarity !== 'F') return;

      if (slotUidSet.has(card.uid)) {
        playPackSelect();
        setSlotUids((prev) => prev.filter((id) => id !== card.uid));
        return;
      }
      addCardToSlot(card);
    },
    [slotUidSet, addCardToSlot],
  );

  const isPointInsideSlots = useCallback((clientX: number, clientY: number) => {
    const el = slotsSectionRef.current;
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const pad = 18;
    return (
      clientX >= rect.left - pad &&
      clientX <= rect.right + pad &&
      clientY >= rect.top - pad &&
      clientY <= rect.bottom + pad
    );
  }, []);

  const activeDragCleanupRef = useRef<(() => void) | null>(null);
  const pendingTouchCleanupRef = useRef<(() => void) | null>(null);

  const detachPendingTouchListeners = useCallback(() => {
    pendingTouchCleanupRef.current?.();
    pendingTouchCleanupRef.current = null;
  }, []);

  const detachActiveDragListeners = useCallback(() => {
    activeDragCleanupRef.current?.();
    activeDragCleanupRef.current = null;
  }, []);

  const clearPendingHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    pendingTouchRef.current = null;
    detachPendingTouchListeners();
  }, [detachPendingTouchListeners]);

  const attachActiveDragListeners = useCallback(() => {
    detachActiveDragListeners();
    const onActiveMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch || !activeDragCardRef.current) return;
      e.preventDefault();
      setDraggingCardState((prev) =>
        prev ? { ...prev, x: touch.clientX, y: touch.clientY } : null,
      );
      setIsOverSlots(isPointInsideSlots(touch.clientX, touch.clientY));
    };
    const finishDrag = (clientX: number | null, clientY: number | null) => {
      detachActiveDragListeners();
      const dragged = activeDragCardRef.current;
      if (!dragged) return;
      activeDragCardRef.current = null;
      suppressClickRef.current = { uid: dragged.uid, until: Date.now() + 260 };
      if (clientX !== null && clientY !== null && isPointInsideSlots(clientX, clientY)) {
        addCardToSlot(dragged);
      }
      setDraggingCardState(null);
      setIsOverSlots(false);
    };
    const onActiveEnd = (e: TouchEvent) => {
      const touch = e.changedTouches[0];
      finishDrag(touch ? touch.clientX : null, touch ? touch.clientY : null);
    };
    const onActiveCancel = () => {
      finishDrag(null, null);
    };
    window.addEventListener('touchmove', onActiveMove, { passive: false });
    window.addEventListener('touchend', onActiveEnd);
    window.addEventListener('touchcancel', onActiveCancel);
    activeDragCleanupRef.current = () => {
      window.removeEventListener('touchmove', onActiveMove);
      window.removeEventListener('touchend', onActiveEnd);
      window.removeEventListener('touchcancel', onActiveCancel);
    };
  }, [addCardToSlot, detachActiveDragListeners, isPointInsideSlots]);

  const handleTouchDragCandidate = useCallback(
    (card: HumanCard, clientX: number, clientY: number, width: number) => {
      clearPendingHold();
      pendingTouchRef.current = { card, startX: clientX, startY: clientY, width };

      // 等待长按期间仅挂 passive: true 监听，绝不阻塞页面原生垂直滚动与左右滑动切页
      const onPendingMove = (e: TouchEvent) => {
        const touch = e.touches[0];
        const pending = pendingTouchRef.current;
        if (!touch || !pending) return;
        const dx = touch.clientX - pending.startX;
        const dy = touch.clientY - pending.startY;
        if (Math.hypot(dx, dy) > 10) {
          clearPendingHold();
        }
      };
      const onPendingCancel = () => {
        clearPendingHold();
      };
      window.addEventListener('touchmove', onPendingMove, { passive: true });
      window.addEventListener('touchend', onPendingCancel, { passive: true });
      window.addEventListener('touchcancel', onPendingCancel, { passive: true });
      pendingTouchCleanupRef.current = () => {
        window.removeEventListener('touchmove', onPendingMove);
        window.removeEventListener('touchend', onPendingCancel);
        window.removeEventListener('touchcancel', onPendingCancel);
      };

      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        const pending = pendingTouchRef.current;
        pendingTouchRef.current = null;
        detachPendingTouchListeners();
        if (!pending) return;
        activeDragCardRef.current = pending.card;
        attachActiveDragListeners();
        setDraggingCardState({
          card: pending.card,
          x: pending.startX,
          y: pending.startY,
          width: pending.width,
        });
        setIsOverSlots(isPointInsideSlots(pending.startX, pending.startY));
      }, 140);
    },
    [attachActiveDragListeners, clearPendingHold, detachPendingTouchListeners, isPointInsideSlots],
  );

  useEffect(() => {
    return () => {
      clearPendingHold();
      detachActiveDragListeners();
    };
  }, [clearPendingHold, detachActiveDragListeners]);

  const shouldSuppressClick = useCallback(
    (uid: string) => {
      const entry = suppressClickRef.current;
      return Boolean(entry && entry.uid === uid && Date.now() < entry.until);
    },
    [],
  );

  const handleHtmlDragStart = useCallback((card: HumanCard) => {
    setHtmlDraggingUid(card.uid);
  }, []);

  const handleHtmlDragEnd = useCallback(() => {
    setHtmlDraggingUid(null);
    setIsOverSlots(false);
  }, []);

  const handleSlotsDragOver = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      if (!htmlDraggingUid && !e.dataTransfer.types.includes('text/plain')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (!isOverSlots) setIsOverSlots(true);
    },
    [htmlDraggingUid, isOverSlots],
  );

  const handleSlotsDragLeave = useCallback((e: React.DragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsOverSlots(false);
    }
  }, []);

  const handleSlotsDrop = useCallback(
    (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      const droppedUid = e.dataTransfer.getData('text/plain') || htmlDraggingUid;
      setHtmlDraggingUid(null);
      setIsOverSlots(false);
      if (!droppedUid) return;
      const card = cardByUid.get(droppedUid);
      if (card) {
        addCardToSlot(card);
      }
    },
    [htmlDraggingUid, cardByUid, addCardToSlot],
  );

  const handleRemoveSlot = (index: number) => {
    setNotice(null);
    setSlotUids((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      playPackSelect();
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleClearSlots = () => {
    setNotice(null);
    playPackSelect();
    setSlotUids([]);
  };

  const handleStartSynthesis = () => {
    if (slotUids.length < SYNTHESIS_MIN_CARDS) return;
    setNotice(null);
    const res = synthesizeCardsAction(slotUids);
    if (!res.ok) {
      setNotice(res.error);
      return;
    }
    setSlotUids([]);
    if (res.succeeded) {
      setClaimState({
        card: res.resultCard,
        rewardedType: res.rewardedType,
      });
    } else {
      setFailRefundGold(res.refundGold);
    }
  };

  const handleClaimConfirm = () => {
    setClaimState(null);
    setSlotUids([]);
  };

  const handleFailConfirm = () => {
    setFailRefundGold(null);
    setSlotUids([]);
  };

  const canStart = slotCards.length >= SYNTHESIS_MIN_CARDS && slotCards.length <= SYNTHESIS_MAX_CARDS;
  const sCount = sfCards.filter((c) => c.rarity === 'S').length;
  const fCount = sfCards.filter((c) => c.rarity === 'F').length;

  const failDialog =
    failRefundGold !== null
      ? (() => {
          const dialog = (
            <div
              data-testid="synthesis-fail-dialog"
              role="alertdialog"
              aria-modal="true"
              className="font-sans-ui fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4 text-white"
              onClick={handleFailConfirm}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-xs rounded-[7px] border border-white/25 bg-[#1a1a1a] p-5 text-center shadow-2xl"
              >
                <h4 className="text-sm font-bold text-white">合成失败</h4>
                <p className="mt-2 text-xs leading-relaxed text-neutral-300">
                  {`合成失败，已转化为 ${failRefundGold} G`}
                </p>
                <button
                  type="button"
                  onClick={handleFailConfirm}
                  data-testid="synthesis-fail-confirm-btn"
                  className="mt-4 w-full cursor-pointer rounded-[7px] bg-white py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-white/90"
                >
                  确认
                </button>
              </div>
            </div>
          );
          return typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog;
        })()
      : null;

  return (
    <div className="font-sans-ui space-y-5 pb-24 text-white" data-testid="synthesis-view">
      {/* 标题与玩法提示（严禁出现任何概率百分比数字） */}
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-white sm:text-xl">人物合成</h1>
          <p className="mt-1 text-xs text-neutral-400">
            投入 2~4 张同档「神」或「区」级未锁定卡进行融合，优先凝聚未解锁新图鉴
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-neutral-300 tabular-nums">
          <span className="rounded-[7px] border border-white/12 bg-white/[0.04] px-2.5 py-1">
            神 {sCount}
          </span>
          <span className="rounded-[7px] border border-white/12 bg-white/[0.04] px-2.5 py-1">
            区 {fCount}
          </span>
        </div>
      </div>

      {notice && (
        <div
          data-testid="synthesis-notice"
          className="rounded-[7px] border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-200"
        >
          {notice}
        </div>
      )}

      {/* 顶部 4 合成槽位与合成操作区（允许在其上左右滑动切页，仅在拖卡时锁定） */}
      <section
        ref={slotsSectionRef}
        aria-label="合成槽位"
        data-testid="synthesis-slots-section"
        onDragOver={handleSlotsDragOver}
        onDragLeave={handleSlotsDragLeave}
        onDrop={handleSlotsDrop}
        className={`space-y-4 rounded-[7px] border p-4 transition-colors ${
          isOverSlots
            ? 'border-amber-400/75 bg-amber-400/[0.08]'
            : 'border-white/12 bg-white/[0.03]'
        }`}
      >
        <div className="flex items-center justify-between text-xs text-neutral-300">
          <span>
            {lockedRarity
              ? `当前合成档位：${RARITY_META[lockedRarity].label}（${slotCards.length}/${SYNTHESIS_MAX_CARDS}）`
              : `点击或拖拽 ${SYNTHESIS_MIN_CARDS}~${SYNTHESIS_MAX_CARDS} 张同档特殊卡放入槽位`}
          </span>

          {slotCards.length > 0 && (
            <button
              type="button"
              onClick={handleClearSlots}
              data-testid="synthesis-clear-btn"
              className="cursor-pointer rounded-[7px] border border-white/18 bg-white/8 px-2.5 py-1 text-xs text-neutral-200 hover:bg-white/15"
            >
              清空槽位
            </button>
          )}
        </div>

        <div className="grid grid-cols-4 gap-2.5 sm:gap-4">
          {[0, 1, 2, 3].map((idx) => {
            const card = slotCards[idx];
            if (!card) {
              return (
                <div
                  key={`slot-empty-${idx}`}
                  data-testid={`synthesis-slot-${idx}`}
                  className={`flex aspect-[2/3] flex-col items-center justify-center rounded-[7px] border border-dashed p-2 text-center text-neutral-500 transition-colors ${
                    isOverSlots && idx === slotCards.length
                      ? 'border-amber-300/80 bg-amber-400/12 text-amber-200'
                      : 'border-white/20 bg-white/[0.02]'
                  }`}
                >
                  <Plus className="h-4 w-4 opacity-70" />
                  <span className="mt-1 text-[11px]">
                    {lockedRarity ? `${RARITY_META[lockedRarity].label}槽位` : `槽位 ${idx + 1}`}
                  </span>
                </div>
              );
            }

            const isS = card.rarity === 'S';
            return (
              <div
                key={card.uid}
                role="button"
                tabIndex={0}
                onClick={() => handleRemoveSlot(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleRemoveSlot(idx);
                  }
                }}
                data-testid={`synthesis-slot-${idx}`}
                aria-label={`撤回 ${card.name}`}
                className={`group relative flex aspect-[2/3] cursor-pointer flex-col justify-between overflow-hidden rounded-[7px] border p-2 text-left transition-transform active:scale-[0.97] ${
                  isS
                    ? 'border-sky-300/60 bg-gradient-to-br from-sky-500/20 via-purple-500/15 to-amber-500/20'
                    : 'border-white/30 bg-[#141418]'
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <span className="rounded-[7px] bg-black/50 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {RARITY_META[card.rarity].label}
                  </span>
                  <button
                    type="button"
                    data-no-swipe="true"
                    data-testid={`synthesis-slot-remove-${idx}`}
                    aria-label={`移除 ${card.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveSlot(idx);
                    }}
                    className="relative z-10 -mt-2.5 -mr-2.5 flex h-10 w-10 shrink-0 cursor-pointer items-start justify-end rounded-[7px] p-2.5 text-white/75 transition-colors hover:text-white active:scale-95"
                  >
                    <span className="pointer-events-none inline-flex items-center justify-center rounded-[7px] bg-black/55 p-0.5">
                      <X className="h-3 w-3" />
                    </span>
                  </button>
                </div>

                <div className="min-w-0">
                  <p className="font-songti-name truncate text-xs font-bold text-white sm:text-sm">
                    {card.name}
                  </p>
                  <p className="mt-0.5 text-[10px] text-neutral-300 tabular-nums">
                    {isS ? `${card.domainName ?? '排名'} #${card.domainRank ?? 1}` : `评分 ${card.totalScore}`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!canStart}
          onClick={handleStartSynthesis}
          data-testid="synthesis-submit-btn"
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-[7px] bg-white py-2.5 text-sm font-semibold text-[#1a1a1a] shadow hover:bg-white/90 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-white/25 disabled:text-white/55"
        >
          <Sparkles className="h-4 w-4" />
          <span>开始合成</span>
        </button>
      </section>

      {/* 筛选条 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setRarityFilter('all');
              setDupOnly(false);
            }}
            data-testid="synthesis-filter-all"
            aria-pressed={rarityFilter === 'all' && !dupOnly}
            className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium ${
              rarityFilter === 'all' && !dupOnly
                ? 'border-white bg-white text-[#1a1a1a]'
                : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
            }`}
          >
            全部
          </button>
          {(
            [
              ['S', '只看神'],
              ['F', '只看区'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setRarityFilter((prev) => (prev === key ? 'all' : key))}
              data-testid={`synthesis-filter-${key}`}
              aria-pressed={rarityFilter === key}
              className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium ${
                rarityFilter === key
                  ? 'border-white bg-white text-[#1a1a1a]'
                  : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDupOnly((prev) => !prev)}
            data-testid="synthesis-filter-dup"
            aria-pressed={dupOnly}
            className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium ${
              dupOnly
                ? 'border-amber-300 bg-amber-300 text-[#1a1a1a]'
                : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
            }`}
          >
            重复
          </button>
        </div>

        <span className="text-xs text-neutral-400 tabular-nums">
          可选 {filteredSfCards.length} 张
        </span>
      </div>

      {/* 下方仓库 S / F 选卡网格 */}
      {sfCards.length === 0 ? (
        <div
          data-testid="synthesis-empty-state"
          className="flex flex-col items-center justify-center rounded-[7px] border border-white/12 bg-white/[0.02] px-4 py-12 text-center"
        >
          <p className="text-sm text-neutral-300">库存中暂无「神」或「区」级特殊卡</p>
          <p className="mt-1 text-xs text-neutral-500">前往开包收集「神」或「区」卡后再来合成</p>
          <button
            type="button"
            onClick={() => setActiveTab('pack')}
            className="mt-4 cursor-pointer rounded-[7px] bg-white px-5 py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-white/90"
          >
            前往开包
          </button>
        </div>
      ) : filteredSfCards.length === 0 ? (
        <div className="rounded-[7px] border border-white/12 bg-white/[0.02] px-4 py-10 text-center text-sm text-neutral-400">
          当前筛选下暂无可投入的特殊卡
        </div>
      ) : (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
          data-testid="synthesis-card-grid"
        >
          {visibleCards.map((card) => (
            <SynthesisPickerCardItem
              key={card.uid}
              card={card}
              isSelected={slotUidSet.has(card.uid)}
              isLocked={Boolean(card.isLocked)}
              isWrongRarity={lockedRarity !== null && card.rarity !== lockedRarity}
              isSlotsFull={slotUids.length >= SYNTHESIS_MAX_CARDS}
              onToggleCard={handleTogglePickerCard}
              onTouchDragCandidate={handleTouchDragCandidate}
              onHtmlDragStart={handleHtmlDragStart}
              onHtmlDragEnd={handleHtmlDragEnd}
              shouldSuppressClick={shouldSuppressClick}
            />
          ))}
        </div>
      )}

      {hasMoreCards && (
        <div
          ref={sentinelRef}
          data-testid="synthesis-load-more-sentinel"
          aria-hidden="true"
          className="h-4 w-full"
        />
      )}

      {draggingCardState &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-testid="synthesis-drag-ghost"
            className="pointer-events-none fixed z-50 scale-90 opacity-90 shadow-2xl"
            style={{
              width: `${Math.min(180, draggingCardState.width)}px`,
              left: `${draggingCardState.x}px`,
              top: `${draggingCardState.y}px`,
              transform: 'translate(-50%, -60%)',
            }}
          >
            <HumanCardView card={draggingCardState.card} variant="grid" enableTilt={false} />
          </div>,
          document.body,
        )}

      <SynthesisClaimOverlay
        card={claimState?.card ?? null}
        rewardedType={claimState?.rewardedType ?? null}
        onZoomRadar={onZoomRadar}
        onClaim={handleClaimConfirm}
      />

      {failDialog}
    </div>
  );
}
