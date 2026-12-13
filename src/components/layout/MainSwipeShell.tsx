import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type TouchEvent, type UIEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useGameStore } from '../../store/useGameStore';
import { NavTab } from '../../types/account';

interface MainSwipeShellProps {
  shopPage: ReactNode;
  packPage: ReactNode;
  synthesisPage: ReactNode;
  profilePage: ReactNode;
  swipeDisabled?: boolean;
}

const TAB_INDEX: Readonly<Record<NavTab, number>> = {
  shop: 0,
  pack: 1,
  profile: 2,
  synthesis: 3,
};

const INDEX_TAB: readonly NavTab[] = ['shop', 'pack', 'profile', 'synthesis'];

const SWIPE_THRESHOLD_PX = 52;
const DIRECTION_SLOP_PX = 14;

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
  synthesisPage,
  profilePage,
  swipeDisabled = false,
}: MainSwipeShellProps) {
  const { activeTab, setActiveTab, hasActivePull, legendaryQueueLength } = useGameStore(
    useShallow((s) => ({
      activeTab: s.activeTab,
      setActiveTab: s.setActiveTab,
      hasActivePull: s.activePull !== null,
      legendaryQueueLength: s.legendaryQueue.length,
    })),
  );

  const shellRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<GestureSession | null>(null);
  const suppressNextClickRef = useRef<boolean>(false);
  const suppressTimerRef = useRef<number | null>(null);
  const shellWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth || 390 : 390,
  );
  const activeIndex = TAB_INDEX[activeTab];
  const prevIndexRef = useRef<number>(activeIndex);
  const trackXRef = useRef<number>(-activeIndex * shellWidthRef.current);
  const animRafRef = useRef<number | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [dragPreviewTab, setDragPreviewTab] = useState<NavTab | null>(null);
  const [animatingFromTab, setAnimatingFromTab] = useState<NavTab | null>(null);
  const animSafetyTimerRef = useRef<number | null>(null);

  const applyTrackX = useCallback((nextX: number) => {
    trackXRef.current = nextX;
    if (trackRef.current) {
      trackRef.current.style.transform = `translate3d(${nextX.toFixed(2)}px, 0, 0)`;
    }
  }, []);

  const cancelTrackAnimation = useCallback(() => {
    if (animRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  }, []);
  const scrollPositionsRef = useRef<Record<NavTab, number>>({
    shop: 0,
    pack: 0,
    profile: 0,
    synthesis: 0,
  });
  const sectionRefs = useRef<Record<NavTab, HTMLElement | null>>({
    shop: null,
    pack: null,
    profile: null,
    synthesis: null,
  });

  // 4.6：在抽卡逐张、十连总览、大招、弹窗打开期间禁用左右切页手势
  const blocked = swipeDisabled || legendaryQueueLength > 0 || hasActivePull;

  // 提前缓存容器宽度，严禁在 touchstart/pointerdown 内同步读取 clientWidth 触发回流
  useLayoutEffect(() => {
    const el = shellRef.current;
    const syncWidth = () => {
      const measured =
        el?.clientWidth ||
        (typeof window !== 'undefined' ? window.innerWidth : 0) ||
        390;
      if (measured > 0) {
        shellWidthRef.current = measured;
        if (!gestureRef.current && animRafRef.current === null) {
          applyTrackX(-TAB_INDEX[useGameStore.getState().activeTab] * measured);
        }
      }
    };

    syncWidth();

    const observer =
      typeof ResizeObserver !== 'undefined' && el
        ? new ResizeObserver(() => syncWidth())
        : null;
    if (observer && el) {
      observer.observe(el);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', syncWidth);
    }
    return () => {
      observer?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', syncWidth);
      }
    };
  }, [applyTrackX]);

  const clearAnimSafetyTimer = useCallback(() => {
    if (animSafetyTimerRef.current !== null) {
      window.clearTimeout(animSafetyTimerRef.current);
      animSafetyTimerRef.current = null;
    }
  }, []);

  const springToIndex = useCallback(
    (targetIndex: number, fromIndex?: number) => {
      const targetX = -targetIndex * shellWidthRef.current;
      clearAnimSafetyTimer();
      cancelTrackAnimation();

      const prevTab =
        fromIndex !== undefined && fromIndex !== targetIndex
          ? (INDEX_TAB[fromIndex] ?? null)
          : null;

      if (
        typeof window === 'undefined' ||
        typeof window.requestAnimationFrame !== 'function' ||
        Math.abs(targetX - trackXRef.current) < 0.5 ||
        useGameStore.getState().effectiveQuality === 'lite'
      ) {
        applyTrackX(targetX);
        setDragPreviewTab(null);
        setIsAnimating(false);
        setAnimatingFromTab(null);
        return;
      }

      setAnimatingFromTab(prevTab);
      setDragPreviewTab(null);
      setIsAnimating(true);

      const finishAnimation = () => {
        clearAnimSafetyTimer();
        cancelTrackAnimation();
        applyTrackX(targetX);
        setIsAnimating(false);
        setAnimatingFromTab(null);
      };

      animSafetyTimerRef.current = window.setTimeout(finishAnimation, 450);

      let pos = trackXRef.current;
      let vel = 0;
      let lastTs = 0;
      const stiffness = 340;
      const damping = 34;
      const mass = 0.85;

      const step = (now: number) => {
        animRafRef.current = null;
        if (lastTs === 0) {
          lastTs = now;
          animRafRef.current = window.requestAnimationFrame(step);
          return;
        }
        const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;

        const force = -stiffness * (pos - targetX) - damping * vel;
        vel += (force / mass) * dt;
        pos += vel * dt;

        if (Math.abs(targetX - pos) < 0.5 && Math.abs(vel) < 8) {
          finishAnimation();
          return;
        }

        applyTrackX(pos);
        animRafRef.current = window.requestAnimationFrame(step);
      };

      animRafRef.current = window.requestAnimationFrame(step);
    },
    [applyTrackX, cancelTrackAnimation, clearAnimSafetyTimer],
  );

  // 由底部导航栏或状态栏点击切换 Tab 时平滑滚动至目标页
  useEffect(() => {
    if (prevIndexRef.current !== activeIndex) {
      const fromIndex = prevIndexRef.current;
      prevIndexRef.current = activeIndex;
      springToIndex(activeIndex, fromIndex);
    }
  }, [activeIndex, springToIndex]);

  useEffect(() => {
    if (blocked) {
      gestureRef.current = null;
      setIsDragging(false);
      setDragPreviewTab(null);
      setAnimatingFromTab(null);
      clearAnimSafetyTimer();
      cancelTrackAnimation();
      applyTrackX(-activeIndex * shellWidthRef.current);
    }
  }, [blocked, activeIndex, applyTrackX, cancelTrackAnimation, clearAnimSafetyTimer]);

  const shouldIgnoreTarget = (target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    return Boolean(
      el?.closest?.('[data-no-swipe="true"], input, textarea, select'),
    );
  };

  const beginGesture = (x: number, y: number, source: 'pointer' | 'touch') => {
    suppressNextClickRef.current = false;
    gestureRef.current = {
      startX: x,
      startY: y,
      lastX: x,
      lastTime: Date.now(),
      velocityX: 0,
      axisLock: 'none',
      source,
      width: shellWidthRef.current,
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
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      if (Math.hypot(dx, dy) < DIRECTION_SLOP_PX) {
        return;
      }
      if (absDx > absDy * 1.2) {
        g.axisLock = 'x';
        setIsDragging(true);
      } else if (absDy > absDx * 1.15) {
        g.axisLock = 'y';
        return;
      } else {
        return;
      }
    }

    if (g.axisLock !== 'x') {
      return;
    }

    const hittingEdge =
      (activeIndex === 0 && dx > 0) ||
      (activeIndex === INDEX_TAB.length - 1 && dx < 0);
    const effectiveDx = hittingEdge ? dx * 0.28 : dx;
    const neighborIndex = dx > 0 ? activeIndex - 1 : dx < 0 ? activeIndex + 1 : -1;
    const nextPreview =
      neighborIndex >= 0 && neighborIndex < INDEX_TAB.length
        ? (INDEX_TAB[neighborIndex] ?? null)
        : null;
    setDragPreviewTab((prev) => (prev === nextPreview ? prev : nextPreview));
    applyTrackX(-activeIndex * g.width + effectiveDx);
  };

  const commitSwipe = (endX: number, endY: number) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (blocked || !g) {
      setIsDragging(false);
      setDragPreviewTab(null);
      if (isDragging || dragPreviewTab) {
        springToIndex(activeIndex);
      }
      return;
    }

    // 垂直滚动或原地轻点并未移动横向 trackX，直接退出避免触发春簧动画与全页重绘
    if (g.axisLock === 'y') {
      return;
    }

    if (g.axisLock === 'x') {
      setIsDragging(false);
      suppressNextClickRef.current = true;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
      suppressTimerRef.current = window.setTimeout(() => {
        suppressNextClickRef.current = false;
        suppressTimerRef.current = null;
      }, 250);
    }

    const dx = endX - g.startX;
    const dy = endY - g.startY;

    const horizontalIntent =
      g.axisLock === 'x' ||
      (g.axisLock === 'none' && Math.abs(dx) > Math.abs(dy) * 1.2 && Math.abs(dx) >= 24);

    if (!horizontalIntent) {
      setIsDragging(false);
      setDragPreviewTab(null);
      return;
    }

    const distanceThreshold = Math.min(104, Math.max(SWIPE_THRESHOLD_PX, g.width * 0.22));
    const passedDistance = Math.abs(dx) >= distanceThreshold;
    const passedVelocity = Math.abs(g.velocityX) >= 0.36 && Math.abs(dx) >= 20;

    let nextIndex = activeIndex;
    if (passedDistance || passedVelocity) {
      if (dx > 0 && activeIndex > 0) {
        nextIndex = activeIndex - 1;
      } else if (dx < 0 && activeIndex < INDEX_TAB.length - 1) {
        nextIndex = activeIndex + 1;
      }
    }

    if (nextIndex !== activeIndex) {
      const next = INDEX_TAB[nextIndex];
      if (next) {
        const fromIdx = activeIndex;
        prevIndexRef.current = nextIndex;
        setActiveTab(next);
        springToIndex(nextIndex, fromIdx);
        return;
      }
    }
    if (g.axisLock === 'x' || dragPreviewTab !== null) {
      springToIndex(nextIndex, dragPreviewTab ? TAB_INDEX[dragPreviewTab] : undefined);
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    suppressNextClickRef.current = false;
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
      setIsDragging(false);
      springToIndex(activeIndex);
      return;
    }
    commitSwipe(e.clientX, e.clientY);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    suppressNextClickRef.current = false;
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
      const wasHorizontal = gestureRef.current.axisLock === 'x';
      gestureRef.current = null;
      setIsDragging(false);
      setDragPreviewTab(null);
      if (wasHorizontal) {
        springToIndex(activeIndex);
      }
      return;
    }
    commitSwipe(touch.clientX, touch.clientY);
  };

  const handleCancel = () => {
    const g = gestureRef.current;
    const wasHorizontal = g?.axisLock === 'x' || dragPreviewTab !== null;
    gestureRef.current = null;
    setIsDragging(false);
    setDragPreviewTab(null);
    if (wasHorizontal) {
      springToIndex(activeIndex);
    }
  };

  useEffect(() => {
    return () => {
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
      clearAnimSafetyTimer();
      cancelTrackAnimation();
    };
  }, [cancelTrackAnimation, clearAnimSafetyTimer]);

  const handleClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (!suppressNextClickRef.current) return;
    suppressNextClickRef.current = false;
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
    e.stopPropagation();
    e.preventDefault();
  };

  const isMoving = isDragging || isAnimating;
  const shouldMountTab = (tab: NavTab) =>
    tab === activeTab || tab === dragPreviewTab || tab === animatingFromTab;

  const shopMounted = shouldMountTab('shop');
  const packMounted = shouldMountTab('pack');
  const profileMounted = shouldMountTab('profile');
  const synthesisMounted = shouldMountTab('synthesis');

  // 切回已记忆滚动位置的页面时恢复滚条（仅当节点刚激活时）
  useLayoutEffect(() => {
    const el = sectionRefs.current[activeTab];
    const savedTop = scrollPositionsRef.current[activeTab];
    if (el && savedTop > 0 && el.scrollTop !== savedTop) {
      el.scrollTop = savedTop;
    }
  }, [activeTab]);

  const registerSection = (tab: NavTab) => (el: HTMLElement | null) => {
    sectionRefs.current[tab] = el;
  };

  const handleSectionScroll = (tab: NavTab, mounted: boolean) => (e: UIEvent<HTMLElement>) => {
    if (!mounted) return;
    scrollPositionsRef.current[tab] = e.currentTarget.scrollTop;
  };

  return (
    <div
      ref={shellRef}
      data-testid="main-swipe-shell"
      data-active-tab={activeTab}
      data-swipe-blocked={blocked ? 'true' : 'false'}
      data-axis-lock={isDragging ? 'x' : 'auto'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handleCancel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleCancel}
      onClickCapture={handleClickCapture}
      className={`relative min-h-0 w-full flex-1 overflow-hidden ${
        isDragging ? 'touch-none' : 'touch-pan-y'
      }`}
    >
      <div
        ref={trackRef}
        style={{
          transform: `translate3d(${trackXRef.current.toFixed(2)}px, 0, 0)`,
          willChange: isMoving ? 'transform' : 'auto',
        }}
        className="flex h-full w-full"
        data-testid="main-swipe-track"
      >
        <section
          ref={registerSection('shop')}
          onScroll={handleSectionScroll('shop', shopMounted)}
          aria-hidden={activeTab !== 'shop'}
          data-testid="page-shop"
          data-mounted={shopMounted ? 'true' : 'false'}
          className={`mobile-scroll-smooth touch-pan-y h-full w-full shrink-0 overflow-x-hidden overflow-y-auto px-5 py-5 sm:px-8 ${
            activeTab !== 'shop' ? 'tab-inactive' : ''
          }`}
        >
          {shopMounted ? <div className="mx-auto w-full max-w-[1200px]">{shopPage}</div> : null}
        </section>

        <section
          ref={registerSection('pack')}
          onScroll={handleSectionScroll('pack', packMounted)}
          aria-hidden={activeTab !== 'pack'}
          data-testid="page-pack"
          data-mounted={packMounted ? 'true' : 'false'}
          className={`mobile-scroll-smooth touch-pan-y h-full w-full shrink-0 overflow-x-hidden overflow-y-auto ${
            activeTab !== 'pack' ? 'tab-inactive' : ''
          }`}
        >
          {packMounted ? packPage : null}
        </section>

        <section
          ref={registerSection('profile')}
          onScroll={handleSectionScroll('profile', profileMounted)}
          aria-hidden={activeTab !== 'profile'}
          data-testid="page-profile"
          data-mounted={profileMounted ? 'true' : 'false'}
          className={`mobile-scroll-smooth touch-pan-y h-full w-full shrink-0 overflow-x-hidden overflow-y-auto px-5 py-5 sm:px-8 ${
            activeTab !== 'profile' ? 'tab-inactive' : ''
          }`}
        >
          {profileMounted ? <div className="mx-auto w-full max-w-[1200px]">{profilePage}</div> : null}
        </section>

        <section
          ref={registerSection('synthesis')}
          onScroll={handleSectionScroll('synthesis', synthesisMounted)}
          aria-hidden={activeTab !== 'synthesis'}
          data-testid="page-synthesis"
          data-mounted={synthesisMounted ? 'true' : 'false'}
          className={`mobile-scroll-smooth touch-pan-y h-full w-full shrink-0 overflow-x-hidden overflow-y-auto px-5 py-5 sm:px-8 ${
            activeTab !== 'synthesis' ? 'tab-inactive' : ''
          }`}
        >
          {synthesisMounted ? (
            <div className="mx-auto w-full max-w-[1200px]">{synthesisPage}</div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
