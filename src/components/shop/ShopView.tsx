import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { PACK_CONFIG_MAP } from '../../data/packs';
import { getNextRefreshCost } from '../../engine/shop';
import { useGameStore } from '../../store/useGameStore';
import { ShopPackSlot } from './ShopPackSlot';

function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function ShopView() {
  const activeTab = useGameStore((s) => s.activeTab);
  const gold = useGameStore((s) => s.gold);
  const shop = useGameStore((s) => s.shop);
  const buyShopSlotAction = useGameStore((s) => s.buyShopSlotAction);
  const toggleShopSlotLockAction = useGameStore((s) => s.toggleShopSlotLockAction);
  const refreshShopAction = useGameStore((s) => s.refreshShopAction);
  const syncShopTimers = useGameStore((s) => s.syncShopTimers);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    syncShopTimers(Date.now());
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      syncShopTimers(current);
    }, 1000);
    return () => window.clearInterval(id);
  }, [syncShopTimers]);

  const nextCost = getNextRefreshCost(shop, nowMs);
  const hasFreeRefresh = shop.freeRefreshesLeft > 0;
  const remainingCooldownMs =
    shop.nextFreeRefreshAt !== null ? Math.max(0, shop.nextFreeRefreshAt - nowMs) : 0;

  const handleBuy = (slotIndex: number) => {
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
  };

  const handleRefresh = () => {
    const current = Date.now();
    setNowMs(current);
    const res = refreshShopAction(current);
    if (!res.success) {
      setNotice({
        kind: 'err',
        text: `金币不足（本次刷新需要 ${nextCost}G）`,
      });
      return;
    }
    setNotice(null);
  };

  const gridColsClass =
    shop.slots.length >= 4
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
      : shop.slots.length === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : 'grid-cols-1 sm:grid-cols-2';

  const floatingRefreshControl =
    activeTab === 'shop' ? (
      <div
        data-testid="shop-floating-refresh"
        className="font-sans-ui fixed right-4 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 flex items-center gap-2.5 sm:right-8"
      >
        {shop.nextFreeRefreshAt !== null && remainingCooldownMs > 0 && (
          <span
            data-testid="shop-refresh-countdown"
            className="rounded-[7px] border border-white/15 bg-[#1a1a1a]/90 px-2.5 py-2 text-xs text-neutral-300 shadow-lg backdrop-blur-xs tabular-nums"
          >
            {formatCountdownMs(remainingCooldownMs)}
          </span>
        )}

        <button
          type="button"
          onClick={handleRefresh}
          disabled={!hasFreeRefresh && gold < nextCost}
          data-testid="shop-refresh-btn"
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border px-4 py-2.5 text-sm font-semibold shadow-xl transition disabled:cursor-not-allowed disabled:opacity-45 ${
            hasFreeRefresh
              ? 'border-white bg-white text-[#1a1a1a] hover:bg-white/90'
              : 'border-amber-300/60 bg-[#1a1a1a]/95 text-amber-100 hover:bg-amber-400/25'
          }`}
        >
          <RefreshCw className="h-4 w-4" />
          <span>
            {hasFreeRefresh
              ? `刷新(${shop.freeRefreshesLeft})`
              : `刷新(${nextCost}G)`}
          </span>
        </button>
      </div>
    ) : null;

  return (
    <div className="font-sans-ui space-y-5 pb-24 text-white" data-testid="shop-view">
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
        {shop.slots.map((slot) => (
          <ShopPackSlot
            key={slot.slotIndex}
            slot={slot}
            gold={gold}
            onBuy={handleBuy}
            onToggleLock={toggleShopSlotLockAction}
          />
        ))}
      </div>

      {typeof document !== 'undefined'
        ? createPortal(floatingRefreshControl, document.body)
        : floatingRefreshControl}
    </div>
  );
}
