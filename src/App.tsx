import { useCallback, useEffect, useMemo, useState } from 'react';
import { FullscreenCardView } from './components/card/FullscreenCardView';
import { RadarZoomModal } from './components/card/RadarZoomModal';
import { AuthModal } from './components/layout/AuthModal';
import { BottomNav } from './components/layout/BottomNav';
import { MainSwipeShell } from './components/layout/MainSwipeShell';
import { TopStatusBar } from './components/layout/TopStatusBar';
import { OpenPackView } from './components/pack/OpenPackView';
import { CardInspectModal } from './components/profile/CardInspectModal';
import { ProfileView } from './components/profile/ProfileView';
import { ShopView } from './components/shop/ShopView';
import { SynthesisView } from './components/synthesis/SynthesisView';
import { loadOrdinaryPoolBundle } from './services/ordinaryLoader';
import { loadSpecialLibraryIfChanged } from './services/specialLoader';
import { useGameStore } from './store/useGameStore';
import { HumanCard } from './types/card';

export function App() {
  const [authOpen, setAuthOpen] = useState(false);
  const [inspectedCardUid, setInspectedCardUid] = useState<string | null>(null);
  const [zoomedCard, setZoomedCard] = useState<HumanCard | null>(null);
  const [fullscreenCard, setFullscreenCard] = useState<HumanCard | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [synthesisBlockingSwipe, setSynthesisBlockingSwipe] = useState(false);

  const legendaryQueueLength = useGameStore((s) => s.legendaryQueue.length);
  const setSpecialLibrary = useGameStore((s) => s.setSpecialLibrary);
  const setOrdinaryPool = useGameStore((s) => s.setOrdinaryPool);
  const hydrateFromStorage = useGameStore((s) => s.hydrateFromStorage);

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
    <div className="starry-backdrop font-sans-ui flex h-dvh w-full flex-col overflow-hidden text-white">
      <div aria-hidden="true" className="starry-stars-layer" />
      <div aria-hidden="true" className="starry-stars-layer-b" />

      <TopStatusBar onOpenAccount={handleOpenAccount} />

      <MainSwipeShell
        swipeDisabled={modalBlockingSwipe}
        shopPage={shopPage}
        packPage={packPage}
        synthesisPage={synthesisPage}
        profilePage={profilePage}
      />

      <BottomNav />

      {/* 点击顶部昵称打开登录/注册或个人信息页 */}
      <AuthModal open={authOpen} onClose={handleCloseAuth} />

      {/* 库存卡片详情弹窗：内部精准订阅单卡，避免 App 订阅整份 collection */}
      <CardInspectModal
        cardUid={inspectedCardUid}
        onClose={handleCloseInspect}
        onZoomRadar={setZoomedCard}
        onOpenFullscreen={setFullscreenCard}
        onActionNotice={setProfileNotice}
      />

      {/* 点击卡面或“全屏展示”进入无遮挡全屏检视 */}
      <FullscreenCardView
        card={fullscreenCard}
        onClose={handleCloseFullscreen}
        onZoomRadar={setZoomedCard}
      />

      {/* 点击六维图弹出高清放大窗 */}
      <RadarZoomModal card={zoomedCard} onClose={handleCloseZoom} />
    </div>
  );
}

export default App;
