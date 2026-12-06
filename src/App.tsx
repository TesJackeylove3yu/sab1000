import { useEffect, useState } from 'react';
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
import { loadCelebrityTemplates } from './services/celebrityLoader';
import { useGameStore } from './store/useGameStore';
import { HumanCard } from './types/card';

export function App() {
  const [authOpen, setAuthOpen] = useState(false);
  const [inspectedCardUid, setInspectedCardUid] = useState<string | null>(null);
  const [zoomedCard, setZoomedCard] = useState<HumanCard | null>(null);
  const [fullscreenCard, setFullscreenCard] = useState<HumanCard | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const collection = useGameStore((s) => s.collection);
  const legendaryQueueLength = useGameStore((s) => s.legendaryQueue.length);
  const setCelebrities = useGameStore((s) => s.setCelebrities);
  const hydrateFromStorage = useGameStore((s) => s.hydrateFromStorage);

  useEffect(() => {
    let active = true;
    let lastFetchAt = 0;
    const POOL_SYNC_COOLDOWN_MS = 10_000;

    const refreshCelebrityPool = (force = false) => {
      const now = Date.now();
      if (!force && now - lastFetchAt < POOL_SYNC_COOLDOWN_MS) {
        return;
      }
      lastFetchAt = now;
      loadCelebrityTemplates()
        .then((loaded) => {
          if (!active || loaded.length === 0) return;
          setCelebrities(loaded);
        })
        .catch(() => {
          // 离线或测试环境无静态服务时保留内置名人兜底
        });
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      refreshCelebrityPool(false);
    };

    void hydrateFromStorage();
    refreshCelebrityPool(true);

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
  }, [hydrateFromStorage, setCelebrities]);

  const inspectedCard = inspectedCardUid
    ? (collection.find((c) => c.uid === inspectedCardUid) ?? null)
    : null;

  const modalBlockingSwipe =
    authOpen ||
    Boolean(inspectedCard) ||
    Boolean(fullscreenCard) ||
    Boolean(zoomedCard) ||
    legendaryQueueLength > 0;

  return (
    <div className="starry-backdrop font-sans-ui flex h-dvh w-full flex-col overflow-hidden text-white">
      <div aria-hidden="true" className="starry-stars-layer" />
      <div aria-hidden="true" className="starry-stars-layer-b" />

      <TopStatusBar onOpenAccount={() => setAuthOpen(true)} />

      <MainSwipeShell
        swipeDisabled={modalBlockingSwipe}
        shopPage={<ShopView />}
        packPage={
          <OpenPackView
            onZoomRadar={setZoomedCard}
            onInspectCard={setFullscreenCard}
          />
        }
        profilePage={
          <ProfileView
            onZoomRadar={setZoomedCard}
            onInspectCard={(card) => {
              setProfileNotice(null);
              setInspectedCardUid(card.uid);
            }}
            externalNotice={profileNotice}
          />
        }
      />

      <BottomNav />

      {/* 点击顶部昵称打开登录/注册或个人信息页 */}
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />

      {/* 库存卡片详情弹窗：售卖 / 锁定 / 全屏展示 */}
      <CardInspectModal
        card={inspectedCard}
        onClose={() => setInspectedCardUid(null)}
        onZoomRadar={setZoomedCard}
        onOpenFullscreen={(card) => setFullscreenCard(card)}
        onActionNotice={(msg) => setProfileNotice(msg)}
      />

      {/* 点击卡面或“全屏展示”进入无遮挡全屏检视 */}
      <FullscreenCardView
        card={fullscreenCard}
        onClose={() => setFullscreenCard(null)}
        onZoomRadar={setZoomedCard}
      />

      {/* 点击六维图弹出高清放大窗 */}
      <RadarZoomModal card={zoomedCard} onClose={() => setZoomedCard(null)} />
    </div>
  );
}

export default App;
