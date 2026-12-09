import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw, ShoppingBag } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { PACK_CONFIG_MAP } from '../../data/packs';
import { computeBuyAllShopSlotsSummary, getNextRefreshCost } from '../../engine/shop';
import { useGameStore } from '../../store/useGameStore';
import { ShopPackSlot } from './ShopPackSlot';

function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

interface ShopNotice {
  kind: 'ok' | 'err';
  text: string;
}

interface ShopRefreshTimerProps {
  onNotice: (notice: ShopNotice | null) => void;
}

/**
 * 独立隔离商店倒计时与悬浮刷新按钮：
 * - 仅该轻叶节点每秒刷新倒计时文本，不引起 ShopView 及货位卡重绘；
 * - 商店未激活或未处于冷却倒计时时自动停表。
 */
const ShopRefreshTimer = memo(function ShopRefreshTimer({ onNotice }: ShopRefreshTimerProps) {
  const {
    isShopActive,
    gold,
    freeRefreshesLeft,
    nextFreeRefreshAt,
    paidRefreshCount,
    maxFreeRefreshes,
    refreshShopAction,
    syncShopTimers,
  } = useGameStore(
    useShallow((s) => ({
      isShopActive: s.activeTab === 'shop',
      gold: s.gold,
      freeRefreshesLeft: s.shop.freeRefreshesLeft,
      nextFreeRefreshAt: s.shop.nextFreeRefreshAt,
      paidRefreshCount: s.shop.paidRefreshCount,
      maxFreeRefreshes: s.shop.maxFreeRefreshes,
      refreshShopAction: s.refreshShopAction,
      syncShopTimers: s.syncShopTimers,
    })),
  );

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isShopActive) {
      return;
    }
    const now = Date.now();
    setNowMs(now);
    syncShopTimers(now);

    if (nextFreeRefreshAt === null) {
      return;
    }

    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      syncShopTimers(current);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isShopActive, nextFreeRefreshAt, syncShopTimers]);

  if (!isShopActive) {
    return null;
  }

  const nextCost = getNextRefreshCost(
    {
      slots: [],
      freeRefreshesLeft,
      maxFreeRefreshes,
      nextFreeRefreshAt,
      paidRefreshCount,
    },
    nowMs,
  );
  const hasFreeRefresh = freeRefreshesLeft > 0;
  const remainingCooldownMs =
    nextFreeRefreshAt !== null ? Math.max(0, nextFreeRefreshAt - nowMs) : 0;

  const handleRefresh = () => {
    const current = Date.now();
    setNowMs(current);
    const res = refreshShopAction(current);
    if (!res.success) {
      onNotice({
        kind: 'err',
        text: `金币不足（本次刷新需要 ${nextCost}G）`,
      });
      return;
    }
    onNotice(null);
  };

  const control = (
    <div
      data-testid="shop-refresh-control"
      className="relative flex flex-col items-center"
    >
      {nextFreeRefreshAt !== null && remainingCooldownMs > 0 && (
        <span
          data-testid="shop-refresh-countdown"
          className="pointer-events-none mb-1 text-center text-[11px] leading-none text-neutral-400 tabular-nums"
        >
          {formatCountdownMs(remainingCooldownMs)}
        </span>
      )}

      <button
        type="button"
        onClick={handleRefresh}
        disabled={!hasFreeRefresh && gold < nextCost}
        data-testid="shop-refresh-btn"
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border px-4 py-2.5 text-sm font-semibold shadow-sm transition-transform active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${
          hasFreeRefresh
            ? 'border-white bg-white text-[#1a1a1a] hover:bg-white/90'
            : 'border-amber-300/60 bg-[#1a1a1a]/95 text-amber-100 hover:bg-amber-400/25'
        }`}
      >
        <RefreshCw className="h-4 w-4" />
        <span>
          {hasFreeRefresh
            ? `刷新(${freeRefreshesLeft})`
            : `刷新(${nextCost}G)`}
        </span>
      </button>
    </div>
  );

  return control;
});

interface ShopFloatingActionsProps {
  onNotice: (notice: ShopNotice | null) => void;
  onBuyAll: () => void;
}

const ShopFloatingActions = memo(function ShopFloatingActions({
  onNotice,
  onBuyAll,
}: ShopFloatingActionsProps) {
  const { isShopActive, gold, slots } = useGameStore(
    useShallow((s) => ({
      isShopActive: s.activeTab === 'shop',
      gold: s.gold,
      slots: s.shop.slots,
    })),
  );

  const { unsoldCount, totalCost } = useMemo(
    () =>
      computeBuyAllShopSlotsSummary({
        slots,
        freeRefreshesLeft: 0,
        maxFreeRefreshes: 5,
        nextFreeRefreshAt: null,
        paidRefreshCount: 0,
      }),
    [slots],
  );

  if (!isShopActive) {
    return null;
  }

  const allSoldOut = unsoldCount === 0;
  const canAffordAll = !allSoldOut && gold >= totalCost;

  const actions = (
    <div
      data-testid="shop-floating-refresh"
      className="font-sans-ui fixed right-4 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 flex transform-gpu items-end gap-2.5 sm:right-8"
    >
      <button
        type="button"
        disabled={allSoldOut}
        onClick={onBuyAll}
        data-testid="shop-buy-all-btn"
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border px-4 py-2.5 text-sm font-semibold shadow-sm transition-transform active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${
          allSoldOut
            ? 'border-white/15 bg-[#1a1a1a]/95 text-white/50'
            : canAffordAll
              ? 'border-amber-300/80 bg-amber-400 text-[#1a1a1a] hover:bg-amber-300'
              : 'border-white/20 bg-[#1a1a1a]/95 text-white/55 hover:bg-white/10'
        }`}
      >
        <ShoppingBag className="h-4 w-4" />
        <span className="tabular-nums">{`全部购买(${totalCost}G)`}</span>
      </button>

      <ShopRefreshTimer onNotice={onNotice} />
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(actions, document.body) : actions;
});

export const ShopView = memo(function ShopView() {
  const {
    gold,
    slots,
    buyShopSlotAction,
    buyAllShopSlotsAction,
    toggleShopSlotLockAction,
  } = useGameStore(
    useShallow((s) => ({
      gold: s.gold,
      slots: s.shop.slots,
      buyShopSlotAction: s.buyShopSlotAction,
      buyAllShopSlotsAction: s.buyAllShopSlotsAction,
      toggleShopSlotLockAction: s.toggleShopSlotLockAction,
    })),
  );

  const [notice, setNotice] = useState<ShopNotice | null>(null);

  const handleBuy = useCallback(
    (slotIndex: number) => {
      const res = buyShopSlotAction(slotIndex);
      if (!res.success) {
        setNotice({
          kind: 'err',
          text: res.reason === 'insufficient_gold' ? '金币不足，无法购买该卡包' : '该货位暂时无法购买',
        });
        return;
      }
      if (res.purchasedTier) {
        setNotice({
          kind: 'ok',
          text: `已购入「${PACK_CONFIG_MAP[res.purchasedTier].label}」，已放入开包库存`,
        });
      }
    },
    [buyShopSlotAction],
  );

  const handleBuyAll = useCallback(() => {
    const res = buyAllShopSlotsAction();
    if (!res.success) {
      if (res.reason === 'insufficient_gold') {
        const shortfall = Math.max(1, res.totalCost - useGameStore.getState().gold);
        setNotice({
          kind: 'err',
          text: `金币不足，还差 ${shortfall} G`,
        });
      }
      return;
    }
    setNotice({
      kind: 'ok',
      text: `已一键购入全部 ${res.purchasedCount} 个卡包（共花费 ${res.totalCost}G），已放入开包库存`,
    });
  }, [buyAllShopSlotsAction]);

  const gridColsClass =
    slots.length >= 4
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
      : slots.length === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : 'grid-cols-1 sm:grid-cols-2';

  return (
    <div className="font-sans-ui space-y-5 pb-32 text-white" data-testid="shop-view">
      {/* 商店顶部：中号“卡包商店” */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-sm font-semibold text-white">卡包商店</h1>
      </div>

      {notice && (
        <div
          data-testid="shop-notice"
          className={`rounded-[7px] border px-3.5 py-2 text-xs ${
            notice.kind === 'ok'
              ? 'border-white/20 bg-white/8 text-white'
              : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* 货位网格（2 / 3 / 4 个） */}
      <div className={`grid gap-4 ${gridColsClass}`} data-testid="shop-slots-grid">
        {slots.map((slot) => (
          <ShopPackSlot
            key={slot.slotIndex}
            slot={slot}
            gold={gold}
            onBuy={handleBuy}
            onToggleLock={toggleShopSlotLockAction}
          />
        ))}
      </div>

      <ShopFloatingActions onNotice={setNotice} onBuyAll={handleBuyAll} />
    </div>
  );
});
