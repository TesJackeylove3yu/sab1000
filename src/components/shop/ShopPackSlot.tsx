import { memo } from 'react';
import { Lock, Sparkles, Unlock } from 'lucide-react';
import { PACK_CONFIG_MAP } from '../../data/packs';
import { PackTier } from '../../types/card';
import { ShopSlot } from '../../types/shop';

interface ShopPackSlotProps {
  slot: ShopSlot;
  gold: number;
  onBuy: (slotIndex: number) => void;
  onToggleLock: (slotIndex: number) => void;
}

const SLOT_ACCENT_SURFACE: Readonly<Record<PackTier, string>> = {
  white: 'border-slate-300/45 bg-gradient-to-br from-slate-200/20 via-white/10 to-slate-300/15',
  green: 'border-emerald-400/50 bg-gradient-to-br from-emerald-900/50 via-emerald-700/30 to-teal-900/40',
  blue: 'border-blue-400/50 bg-gradient-to-br from-blue-900/55 via-blue-700/30 to-indigo-950/50',
  purple: 'border-purple-400/55 bg-gradient-to-br from-purple-900/55 via-violet-800/35 to-fuchsia-950/45',
  gold: 'border-amber-300/60 bg-gradient-to-br from-amber-900/55 via-yellow-700/30 to-amber-950/50',
  orange: 'border-orange-400/60 bg-gradient-to-br from-orange-900/55 via-orange-700/35 to-red-950/50',
  prismatic: 'border-sky-300/70 bg-gradient-to-br from-slate-900/80 via-indigo-900/50 to-sky-900/45',
};

export const ShopPackSlot = memo(function ShopPackSlot({
  slot,
  gold,
  onBuy,
  onToggleLock,
}: ShopPackSlotProps) {
  const cfg = PACK_CONFIG_MAP[slot.tier];
  const canAfford = gold >= slot.priceGold;

  return (
    <article
      data-testid={`shop-slot-${slot.slotIndex}`}
      data-tier={slot.tier}
      data-locked={slot.locked ? 'true' : 'false'}
      data-sold-out={slot.soldOut ? 'true' : 'false'}
      className={`font-sans-ui relative flex flex-col justify-between rounded-[7px] border p-4 text-white transition-opacity ${
        slot.soldOut
          ? 'border-white/10 bg-white/[0.03] opacity-55'
          : SLOT_ACCENT_SURFACE[slot.tier]
      }`}
    >
      {/* 顶部右对齐锁定按钮 */}
      <div className="flex justify-end">
        <button
          type="button"
          disabled={slot.soldOut}
          onClick={() => onToggleLock(slot.slotIndex)}
          data-testid={`shop-lock-btn-${slot.slotIndex}`}
          aria-label={slot.locked ? '解除锁定' : '锁定货位'}
          aria-pressed={slot.locked}
          className={`inline-flex cursor-pointer items-center gap-1 rounded-[7px] border px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
            slot.locked
              ? 'border-amber-300/70 bg-amber-400/20 text-amber-100'
              : 'border-white/18 bg-black/25 text-white/80 hover:bg-white/12 hover:text-white'
          }`}
        >
          {slot.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
          <span>{slot.locked ? '已锁定' : '锁定'}</span>
        </button>
      </div>

      {/* 中部：仅保留图标与卡包名字 */}
      <div className="my-6 flex flex-col items-center text-center">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-[7px] border border-white/20 bg-black/25">
          <Sparkles className="h-7 w-7 text-white" />
        </div>
        <h3 className="text-base font-bold tracking-wide text-white">{cfg.label}</h3>
      </div>

      {/* 正下方购买按钮 */}
      <button
        type="button"
        disabled={slot.soldOut || !canAfford}
        onClick={() => onBuy(slot.slotIndex)}
        data-testid={`shop-buy-btn-${slot.slotIndex}`}
        className={`w-full cursor-pointer rounded-[7px] border py-2.5 text-sm font-semibold disabled:cursor-not-allowed ${
          slot.soldOut
            ? 'border-white/10 bg-white/5 text-neutral-400'
            : canAfford
              ? 'border-white bg-white text-[#1a1a1a] hover:bg-white/90'
              : 'border-white/15 bg-white/10 text-neutral-400'
        }`}
      >
        {slot.soldOut ? '已售罄' : `购买 ${slot.priceGold}G`}
      </button>
    </article>
  );
});
