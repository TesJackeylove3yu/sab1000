import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { FxCanvasStage } from './components/fx/FxCanvasStage';
import { BottomNav } from './components/layout/BottomNav';
import { MainSwipeShell } from './components/layout/MainSwipeShell';
import { TopStatusBar } from './components/layout/TopStatusBar';
import { OpenPackView } from './components/pack/OpenPackView';
import { ProfileView } from './components/profile/ProfileView';
import { ShopView } from './components/shop/ShopView';
import { SynthesisView } from './components/synthesis/SynthesisView';
import { loadOrdinaryPoolBundle } from './services/ordinaryLoader';
import { applyQualityToDom, startQualityFpsMonitor } from './services/qualityManager';
import { loadSpecialLibraryIfChanged } from './services/specialLoader';
import { useGameStore } from './store/useGameStore';
import { HumanCard } from './types/card';
import { useShallow } from 'zustand/react/shallow';

const LazyAuthModal = lazy(() =>
  import('./components/layout/AuthModal').then((m) => ({ default: m.AuthModal })),
);
const LazyCardInspectModal = lazy(() =>
  import('./components/profile/CardInspectModal').then((m) => ({ default: m.CardInspectModal })),
);
const LazyFullscreenCardView = lazy(() =>
  import('./components/card/FullscreenCardView').then((m) => ({ default: m.FullscreenCardView })),
);
const LazyRadarZoomModal = lazy(() =>
  import('./components/card/RadarZoomModal').then((m) => ({ default: m.RadarZoomModal })),
);

export function App() {
  const [authOpen, setAuthOpen] = useState(false);
  const [inspectedCardUid, setInspectedCardUid] = useState<string | null>(null);
  const [zoomedCard, setZoomedCard] = useState<HumanCard | null>(null);
  const [fullscreenCard, setFullscreenCard] = useState<HumanCard | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [synthesisBlockingSwipe, setSynthesisBlockingSwipe] = useState(false);

  const {
    legendaryQueueLength,
    setSpecialLibrary,
    setOrdinaryPool,
    hydrateFromStorage,
    qualityMode,
    effectiveQuality,
    downgradeAutoQuality,
  } = useGameStore(
    useShallow((s) => ({
      legendaryQueueLength: s.legendaryQueue.length,
      setSpecialLibrary: s.setSpecialLibrary,
      setOrdinaryPool: s.setOrdinaryPool,
      hydrateFromStorage: s.hydrateFromStorage,
      qualityMode: s.qualityMode,
      effectiveQuality: s.effectiveQuality,
      downgradeAutoQuality: s.downgradeAutoQuality,
    })),
  );

  useEffect(() => {
    applyQualityToDom(effectiveQuality);
  }, [effectiveQuality]);

  useEffect(() => {
    if (qualityMode !== 'auto' || effectiveQuality === 'lite') {
      return;
    }
    return startQualityFpsMonitor({
      onDowngrade: downgradeAutoQuality,
    });
  }, [qualityMode, effectiveQuality, downgradeAutoQuality]);

  const handleOpenAccount = useCallback(() => setAuthOpen(true), []);
  const handleCloseAuth = useCallback(() => setAuthOpen(false), []);
  const handleCloseInspect = useCallback(() => setInspectedCardUid(null), []);
  const handleCloseFullscreen = useCallback(() => setFullscreenCard(null), []);
  const handleCloseZoom = useCallback(() => setZoomedCard(null), []);
  const handleInspectProfileCard = useCallback((card: HumanCard) => {
    setProfileNotice(null);
    setInspectedCardUid(card.uid);
  }, []);

  useEffect(() => {
    let active = true;
    let lastFetchAt = 0;
    const POOL_SYNC_COOLDOWN_MS = 10_000;

    const refreshDataPools = (force = false) => {
      const now = Date.now();
      if (!force && now - lastFetchAt < POOL_SYNC_COOLDOWN_MS) {
        return;
      }
      lastFetchAt = now;
      const state = useGameStore.getState();

      loadSpecialLibraryIfChanged(state.specialIndex)
        .then((res) => {
          if (!active || !res.changed || res.index.cards.length === 0) return;
          setSpecialLibrary(res.index);
        })
        .catch(() => {
          // 离线或测试环境无静态服务时保留内置兜底
        });

      loadOrdinaryPoolBundle(state.ordinaryPool)
        .then((res) => {
          if (!active || !res.changed) return;
          setOrdinaryPool(res.pool);
        })
        .catch(() => {
          // 离线或测试环境无静态服务时保留兜底词库
        });
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      refreshDataPools(false);
    };

    void hydrateFromStorage();
    refreshDataPools(true);

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisibilityOrFocus);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }

    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
    };
  }, [hydrateFromStorage, setSpecialLibrary, setOrdinaryPool]);

  const modalBlockingSwipe =
    authOpen ||
    Boolean(inspectedCardUid) ||
    Boolean(fullscreenCard) ||
    Boolean(zoomedCard) ||
    synthesisBlockingSwipe ||
    legendaryQueueLength > 0;

  const shopPage = useMemo(() => <ShopView />, []);
  const packPage = useMemo(
    () => (
      <OpenPackView
        onZoomRadar={setZoomedCard}
        onInspectCard={setFullscreenCard}
      />
    ),
    [],
  );
  const synthesisPage = useMemo(
    () => (
      <SynthesisView
        onZoomRadar={setZoomedCard}
        onBlockingModalChange={setSynthesisBlockingSwipe}
      />
    ),
    [],
  );
  const profilePage = useMemo(
    () => (
      <ProfileView
        onZoomRadar={setZoomedCard}
        onInspectCard={handleInspectProfileCard}
        externalNotice={profileNotice}
      />
    ),
    [handleInspectProfileCard, profileNotice],
  );

  return (
    <div className="starry-backdrop font-sans-ui relative flex h-dvh w-full flex-col overflow-hidden text-white">
      {/* 底层静态星图网格 + 间歇 GPU 对角柔光带（纯合成属性，lite/reduce-motion 自动静态） */}
      <div
        aria-hidden="true"
        data-testid="bg-dynamic-grid"
        className="bg-starmap-grid pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="bg-diagonal-beam" />
      </div>

      <TopStatusBar onOpenAccount={handleOpenAccount} />

      <MainSwipeShell
        swipeDisabled={modalBlockingSwipe}
        shopPage={shopPage}
        packPage={packPage}
        synthesisPage={synthesisPage}
        profilePage={profilePage}
      />

      <BottomNav />

      {/* 点击顶部昵称打开登录/注册或个人信息页（按需拆包） */}
      {authOpen && (
        <Suspense fallback={null}>
          <LazyAuthModal open={authOpen} onClose={handleCloseAuth} />
        </Suspense>
      )}

      {/* 库存卡片详情弹窗：按需拆包且内部精准订阅单卡 */}
      {inspectedCardUid && (
        <Suspense fallback={null}>
          <LazyCardInspectModal
            cardUid={inspectedCardUid}
            onClose={handleCloseInspect}
            onZoomRadar={setZoomedCard}
            onOpenFullscreen={setFullscreenCard}
            onActionNotice={setProfileNotice}
          />
        </Suspense>
      )}

      {/* 点击卡面或“全屏展示”进入无遮挡全屏检视（按需拆包） */}
      {fullscreenCard && (
        <Suspense fallback={null}>
          <LazyFullscreenCardView
            card={fullscreenCard}
            onClose={handleCloseFullscreen}
            onZoomRadar={setZoomedCard}
          />
        </Suspense>
      )}

      {/* 点击六维图弹出高清放大窗（按需拆包） */}
      {zoomedCard && (
        <Suspense fallback={null}>
          <LazyRadarZoomModal card={zoomedCard} onClose={handleCloseZoom} />
        </Suspense>
      )}

      {/* 全应用唯一共享 2D 特效舞台 */}
      <FxCanvasStage />
    </div>
  );
}

export default App;
