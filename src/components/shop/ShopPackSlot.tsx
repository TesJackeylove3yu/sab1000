import { memo } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { PACK_CONFIG_MAP } from '../../data/packs';
import {
  PACK_ASPECT_RATIO,
  PACK_VISUAL_THEMES,
  resolvePackImageUrl,
} from '../../data/packVisuals';
import { useGameStore } from '../../store/useGameStore';
import { PackTier } from '../../types/card';
import { ShopSlot } from '../../types/shop';

interface ShopPackSlotProps {
  slot: ShopSlot;
  gold: number;
  onBuy: (slotIndex: number) => void;
  onToggleLock: (slotIndex: number) => void;
}

const SLOT_ACCENT_SURFACE: Readonly<Record<PackTier, string>> = {
  white: 'border-slate-300/35 bg-[#24272f]',
  green: 'border-emerald-400/40 bg-[#182621]',
  blue: 'border-blue-400/40 bg-[#182133]',
  purple: 'border-purple-400/45 bg-[#221932]',
  gold: 'border-amber-300/50 bg-[#292115]',
  orange: 'border-orange-400/50 bg-[#2b1c17]',
  prismatic: 'border-sky-300/60 bg-[#1b2233]',
};

export const ShopPackSlot = memo(function ShopPackSlot({
  slot,
  gold,
  onBuy,
  onToggleLock,
}: ShopPackSlotProps) {
  const cfg = PACK_CONFIG_MAP[slot.tier];
  const visualTheme = PACK_VISUAL_THEMES[slot.tier];
  const canAfford = gold >= slot.priceGold;
  const isAnimated = useGameStore(
    (s) => s.activeTab === 'shop' && s.effectiveQuality !== 'lite',
  );
  const thumbSrc = resolvePackImageUrl(slot.tier, 'thumbs');

  return (
    <article
      data-testid={`shop-slot-${slot.slotIndex}`}
      data-tier={slot.tier}
      data-locked={slot.locked ? 'true' : 'false'}
      data-sold-out={slot.soldOut ? 'true' : 'false'}
      className={`shop-slot-card font-sans-ui relative flex items-center gap-3.5 rounded-[7px] border px-3 py-2.5 text-white ${
        slot.soldOut
          ? 'border-white/10 bg-[#1f2024] opacity-55'
          : SLOT_ACCENT_SURFACE[slot.tier]
      }`}
    >
      {/* 右上角：纯图标锁定/解锁按键（零文字，舒适点击热区） */}
      <button
        type="button"
        disabled={slot.soldOut}
        onClick={() => onToggleLock(slot.slotIndex)}
        data-testid={`shop-lock-btn-${slot.slotIndex}`}
        aria-label={slot.locked ? '解除锁定' : '锁定货位'}
        aria-pressed={slot.locked}
        className={`absolute top-2 right-2 z-20 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] border disabled:cursor-not-allowed disabled:opacity-40 ${
          slot.locked
            ? 'border-amber-300/75 bg-amber-400/20 text-amber-200'
            : 'border-white/15 bg-black/30 text-white/65 hover:border-white/35 hover:text-white'
        }`}
      >
        {slot.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
      </button>

      {/* 左侧：小巧精致卡包缩略图（64~68px 高） + 色系浅底氛围晕 + 呼吸边距 */}
      <div className="relative my-0.5 flex shrink-0 items-center justify-center px-1">
        <div
          aria-hidden="true"
          style={{ background: visualTheme.haloBg }}
          className="pointer-events-none absolute -inset-2 rounded-full opacity-80"
        />
        <div
          style={{
            aspectRatio: PACK_ASPECT_RATIO,
            animationDelay: `${slot.slotIndex * 0.7}s`,
          }}
          className={`relative z-10 h-[64px] w-auto overflow-hidden sm:h-[68px] ${
            isAnimated && !slot.soldOut ? 'pack-breath-float' : ''
          }`}
        >
          <img
            src={thumbSrc}
            alt={cfg.label}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="block h-full w-full object-contain"
          />
          {isAnimated && !slot.soldOut && (
            <div
              aria-hidden="true"
              style={{ animationDelay: `${slot.slotIndex * 0.9}s` }}
              className="pack-pearl-sweep pointer-events-none absolute inset-0 overflow-hidden"
            />
          )}
        </div>
      </div>

      {/* 右侧：底部对齐（卡包名与售价左侧字缘严格齐平）+ 右下角购买按钮 */}
      <div className="flex min-w-0 flex-1 items-end justify-between gap-2.5 self-stretch pt-4">
        <div className="flex min-w-0 flex-col items-start justify-end text-left">
          <h3
            data-testid={`shop-pack-name-${slot.slotIndex}`}
            className="truncate text-[15px] leading-tight font-bold tracking-wide text-white"
          >
            {cfg.label}
          </h3>
          <span
            data-testid={`shop-pack-price-${slot.slotIndex}`}
            className={`mt-1 text-xs leading-none font-bold tabular-nums ${
              slot.soldOut
                ? 'text-neutral-400'
                : canAfford
                  ? 'text-amber-300'
                  : 'text-neutral-400'
            }`}
          >
            {slot.soldOut ? '已售罄' : `${slot.priceGold}G`}
          </span>
        </div>

        <button
          type="button"
          disabled={slot.soldOut || !canAfford}
          onClick={() => onBuy(slot.slotIndex)}
          data-testid={`shop-buy-btn-${slot.slotIndex}`}
          className={`shrink-0 cursor-pointer rounded-[7px] border px-3.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed ${
            slot.soldOut
              ? 'border-white/10 bg-white/5 text-neutral-400'
              : canAfford
                ? 'border-white bg-white text-[#1a1a1a] hover:bg-white/90'
                : 'border-white/15 bg-white/10 text-neutral-400'
          }`}
        >
          {slot.soldOut ? '已售罄' : '购买'}
        </button>
      </div>
    </article>
  );
});
