import { useRef, type PointerEvent, type ReactNode, type TouchEvent } from 'react';
import { motion } from 'framer-motion';
import { useGameStore } from '../../store/useGameStore';
import { NavTab } from '../../types/account';

interface MainSwipeShellProps {
  shopPage: ReactNode;
  packPage: ReactNode;
  profilePage: ReactNode;
  swipeDisabled?: boolean;
}

const TAB_INDEX: Readonly<Record<NavTab, number>> = {
  shop: 0,
  pack: 1,
  profile: 2,
};

const INDEX_TAB: readonly NavTab[] = ['shop', 'pack', 'profile'];

const SWIPE_THRESHOLD_PX = 56;

export function MainSwipeShell({
  shopPage,
  packPage,
  profilePage,
  swipeDisabled = false,
}: MainSwipeShellProps) {
  const activeTab = useGameStore((s) => s.activeTab);
  const setActiveTab = useGameStore((s) => s.setActiveTab);
  const activePull = useGameStore((s) => s.activePull);
  const legendaryQueueLength = useGameStore((s) => s.legendaryQueue.length);

  const startRef = useRef<{ x: number; y: number; source: 'pointer' | 'touch' } | null>(null);
  const blocked =
    swipeDisabled ||
    legendaryQueueLength > 0 ||
    (activePull !== null && !activePull.inSummary);
  const activeIndex = TAB_INDEX[activeTab];

  const shouldIgnoreTarget = (target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    return Boolean(
      el?.closest?.(
        '[data-testid="pack-tear-zone"], [data-no-swipe="true"], input, textarea, select',
      ),
    );
  };

  const commitSwipe = (endX: number, endY: number) => {
    const start = startRef.current;
    startRef.current = null;
    if (blocked || !start) return;

    const dx = endX - start.x;
    const dy = endY - start.y;

    if (Math.abs(dx) < SWIPE_THRESHOLD_PX || Math.abs(dx) <= Math.abs(dy) * 1.2) {
      return;
    }

    // 符合空间直觉：右滑（dx > 0）拉入左侧页面，左滑（dx < 0）拉入右侧页面
    if (dx > 0 && activeIndex > 0) {
      const next = INDEX_TAB[activeIndex - 1];
      if (next) setActiveTab(next);
    } else if (dx < 0 && activeIndex < INDEX_TAB.length - 1) {
      const next = INDEX_TAB[activeIndex + 1];
      if (next) setActiveTab(next);
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (blocked || shouldIgnoreTarget(e.target)) {
      startRef.current = null;
      return;
    }
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      startRef.current = { x: e.clientX, y: e.clientY, source: 'pointer' };
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (startRef.current?.source !== 'pointer') return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) {
      startRef.current = null;
      return;
    }
    commitSwipe(e.clientX, e.clientY);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (blocked || shouldIgnoreTarget(e.target)) {
      startRef.current = null;
      return;
    }
    if (startRef.current?.source === 'pointer') {
      return;
    }
    const touch = e.touches[0];
    if (touch) {
      startRef.current = { x: touch.clientX, y: touch.clientY, source: 'touch' };
    }
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (startRef.current?.source !== 'touch') return;
    const touch = e.changedTouches[0];
    if (!touch) {
      startRef.current = null;
      return;
    }
    commitSwipe(touch.clientX, touch.clientY);
  };

  const handleCancel = () => {
    startRef.current = null;
  };

  return (
    <div
      data-testid="main-swipe-shell"
      data-active-tab={activeTab}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handleCancel}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleCancel}
      className="relative min-h-0 w-full flex-1 overflow-hidden touch-pan-y"
    >
      <motion.div
        animate={{ x: `${-activeIndex * 100}%` }}
        transition={{ type: 'spring', stiffness: 320, damping: 34, mass: 0.9 }}
        className="flex h-full w-full"
        data-testid="main-swipe-track"
      >
        <section
          aria-hidden={activeTab !== 'shop'}
          data-testid="page-shop"
          className="h-full w-full shrink-0 overflow-y-auto px-5 py-5 sm:px-8"
        >
          <div className="mx-auto w-full max-w-[1200px]">{shopPage}</div>
        </section>

        <section
          aria-hidden={activeTab !== 'pack'}
          data-testid="page-pack"
          className="h-full w-full shrink-0 overflow-y-auto"
        >
          {packPage}
        </section>

        <section
          aria-hidden={activeTab !== 'profile'}
          data-testid="page-profile"
          className="h-full w-full shrink-0 overflow-y-auto px-5 py-5 sm:px-8"
        >
          <div className="mx-auto w-full max-w-[1200px]">{profilePage}</div>
        </section>
      </motion.div>
    </div>
  );
}
