import { useEffect, useRef, type PointerEvent, type ReactNode, type TouchEvent } from 'react';
import { animate, motion, useMotionValue } from 'framer-motion';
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
const DIRECTION_SLOP_PX = 8;

interface GestureSession {
  startX: number;
  startY: number;
  lastX: number;
  lastTime: number;
  velocityX: number;
  axisLock: 'none' | 'x' | 'y';
  source: 'pointer' | 'touch';
  width: number;
}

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

  const shellRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<GestureSession | null>(null);
  const dragOffset = useMotionValue(0);

  // 4.6：在抽卡逐张、十连总览、大招、弹窗打开期间禁用左右切页手势
  const blocked = swipeDisabled || legendaryQueueLength > 0 || activePull !== null;
  const activeIndex = TAB_INDEX[activeTab];

  useEffect(() => {
    if (blocked) {
      gestureRef.current = null;
      dragOffset.set(0);
    }
  }, [blocked, dragOffset]);

  const shouldIgnoreTarget = (target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    return Boolean(
      el?.closest?.(
        '[data-testid="pack-tear-zone"], [data-no-swipe="true"], input, textarea, select',
      ),
    );
  };

  const resetDragOffset = () => {
    animate(dragOffset, 0, {
      type: 'spring',
      stiffness: 380,
      damping: 34,
      mass: 0.85,
    });
  };

  const beginGesture = (x: number, y: number, source: 'pointer' | 'touch') => {
    const width =
      shellRef.current?.clientWidth ||
      (typeof window !== 'undefined' ? window.innerWidth : 390) ||
      390;
    gestureRef.current = {
      startX: x,
      startY: y,
      lastX: x,
      lastTime: Date.now(),
      velocityX: 0,
      axisLock: 'none',
      source,
      width,
    };
  };

  const moveGesture = (x: number, y: number) => {
    const g = gestureRef.current;
    if (!g || blocked) return;

    const dx = x - g.startX;
    const dy = y - g.startY;
    const now = Date.now();
    const dt = Math.max(1, now - g.lastTime);
    g.velocityX = (x - g.lastX) / dt;
    g.lastX = x;
    g.lastTime = now;

    if (g.axisLock === 'none') {
      if (Math.hypot(dx, dy) < DIRECTION_SLOP_PX) {
        return;
      }
      g.axisLock = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y';
    }

    if (g.axisLock !== 'x') {
      return;
    }

    // 边缘阻尼回弹：首页最左/最右继续拖出时减弱位移
    const hittingEdge =
      (activeIndex === 0 && dx > 0) ||
      (activeIndex === INDEX_TAB.length - 1 && dx < 0);
    dragOffset.set(hittingEdge ? dx * 0.28 : dx);
  };

  const commitSwipe = (endX: number, endY: number) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (blocked || !g) {
      resetDragOffset();
      return;
    }

    const dx = endX - g.startX;
    const dy = endY - g.startY;

    const horizontalIntent =
      g.axisLock === 'x' ||
      (g.axisLock === 'none' && Math.abs(dx) > Math.abs(dy) * 1.2);

    const distanceThreshold = Math.min(108, Math.max(SWIPE_THRESHOLD_PX, g.width * 0.25));
    const passedDistance = Math.abs(dx) >= distanceThreshold;
    const passedVelocity = Math.abs(g.velocityX) >= 0.42 && Math.abs(dx) >= 24;

    if (horizontalIntent && (passedDistance || passedVelocity)) {
      if (dx > 0 && activeIndex > 0) {
        const next = INDEX_TAB[activeIndex - 1];
        if (next) setActiveTab(next);
      } else if (dx < 0 && activeIndex < INDEX_TAB.length - 1) {
        const next = INDEX_TAB[activeIndex + 1];
        if (next) setActiveTab(next);
      }
    }

    resetDragOffset();
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (blocked || shouldIgnoreTarget(e.target)) {
      gestureRef.current = null;
      return;
    }
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      beginGesture(e.clientX, e.clientY, 'pointer');
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || gestureRef.current?.source !== 'pointer') return;
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      moveGesture(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || gestureRef.current?.source !== 'pointer') return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) {
      gestureRef.current = null;
      resetDragOffset();
      return;
    }
    commitSwipe(e.clientX, e.clientY);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (blocked || shouldIgnoreTarget(e.target)) {
      gestureRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (touch) {
      beginGesture(touch.clientX, touch.clientY, 'touch');
    }
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (gestureRef.current?.source !== 'touch') return;
    const touch = e.touches[0];
    if (touch) {
      moveGesture(touch.clientX, touch.clientY);
    }
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (gestureRef.current?.source !== 'touch') return;
    const touch = e.changedTouches[0];
    if (!touch) {
      gestureRef.current = null;
      resetDragOffset();
      return;
    }
    commitSwipe(touch.clientX, touch.clientY);
  };

  const handleCancel = () => {
    gestureRef.current = null;
    resetDragOffset();
  };

  return (
    <div
      ref={shellRef}
      data-testid="main-swipe-shell"
      data-active-tab={activeTab}
      data-swipe-blocked={blocked ? 'true' : 'false'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handleCancel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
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
        <motion.div style={{ x: dragOffset }} className="flex h-full w-full shrink-0">
          <section
            aria-hidden={activeTab !== 'shop'}
            data-testid="page-shop"
            className="mobile-scroll-smooth h-full w-full shrink-0 overflow-y-auto px-5 py-5 sm:px-8"
          >
            <div className="mx-auto w-full max-w-[1200px]">{shopPage}</div>
          </section>

          <section
            aria-hidden={activeTab !== 'pack'}
            data-testid="page-pack"
            className="mobile-scroll-smooth h-full w-full shrink-0 overflow-y-auto"
          >
            {packPage}
          </section>

          <section
            aria-hidden={activeTab !== 'profile'}
            data-testid="page-profile"
            className="mobile-scroll-smooth h-full w-full shrink-0 overflow-y-auto px-5 py-5 sm:px-8"
          >
            <div className="mx-auto w-full max-w-[1200px]">{profilePage}</div>
          </section>
        </motion.div>
      </motion.div>
    </div>
  );
}
