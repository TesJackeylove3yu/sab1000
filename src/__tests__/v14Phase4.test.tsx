import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { buildPhase0PreviewCards } from '../data/previewCards';
import { buyAllShopSlots } from '../engine/shop';
import { resetMemoryFallbackStorage } from '../services/authService';
import { useGameStore } from '../store/useGameStore';

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('V1.4 Phase 4: inventory lock badge geometry & shop buy-all + countdown relocation', () => {
  it('renders non-interactive aligned lock badge on locked cards only in ProfileView without blocking inspect', async () => {
    const sampleCards = buildPhase0PreviewCards();
    const lockedS = { ...sampleCards.find((c) => c.rarity === 'S')!, uid: 'inv-locked-s', isLocked: true };
    const unlockedA = { ...sampleCards.find((c) => c.rarity === 'A')!, uid: 'inv-unlocked-a', isLocked: false };

    useGameStore.setState({
      hydrated: true,
      collection: [lockedS, unlockedA],
    });

    render(<App />);
    fireEvent.click(screen.getByTestId('nav-tab-profile'));

    const lockedBadge = screen.getByTestId('inventory-lock-badge-inv-locked-s');
    expect(lockedBadge).toBeInTheDocument();
    expect(lockedBadge.tagName).toBe('SPAN');
    expect(lockedBadge.className).toContain('h-6');
    expect(lockedBadge.className).toContain('w-6');
    expect(lockedBadge.className).toContain('rounded-[7px]');
    expect(lockedBadge.className).toContain('right-0');
    expect(lockedBadge.className).toContain('top-[calc(100%+2.7cqw)]');
    expect(lockedBadge.className).toContain('pointer-events-none');

    // 未锁定卡不显示锁定角标
    expect(screen.queryByTestId('inventory-lock-badge-inv-unlocked-a')).not.toBeInTheDocument();

    // 右上角评分/排名列让出右侧角标宽度，避免遮挡
    const lockedCardEl = screen.getByTestId('collection-card-inv-locked-s');
    const scoreContainer = within(lockedCardEl).getByTestId('card-rank-score').parentElement!;
    expect(scoreContainer.className).toContain('mr-[calc(24px+1.6cqw)]');

    // 点击锁定卡依然打开详情弹窗（保持防误触，仅在详情底栏解锁）
    fireEvent.click(within(lockedCardEl).getByTestId('human-card-S'));
    expect(await screen.findByTestId('card-inspect-modal', {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it('positions shop countdown above refresh button and implements 全部购买(XXG) with insufficient-gold guard & all-sold-out disable', async () => {
    const sampleShop = useGameStore.getState().shop;
    const totalCost = sampleShop.slots.reduce((s, slot) => s + slot.priceGold, 0);
    expect(totalCost).toBeGreaterThan(0);

    // Pure function insufficient gold -> no partial buy
    const poorRes = buyAllShopSlots(sampleShop, totalCost - 1);
    expect(poorRes.success).toBe(false);
    expect(poorRes.reason).toBe('insufficient_gold');
    expect(poorRes.shop.slots.every((s) => !s.soldOut)).toBe(true);

    // Pure function sufficient gold -> buys all unsold slots
    const richRes = buyAllShopSlots(sampleShop, totalCost + 10);
    expect(richRes.success).toBe(true);
    expect(richRes.gold).toBe(10);
    expect(richRes.purchasedCount).toBe(sampleShop.slots.length);
    expect(richRes.shop.slots.every((s) => s.soldOut)).toBe(true);

    // UI flow test
    useGameStore.setState({
      hydrated: true,
      gold: totalCost - 5,
    });

    render(<App />);
    fireEvent.click(screen.getByTestId('nav-tab-shop'));

    const buyAllBtn = screen.getByTestId('shop-buy-all-btn');
    expect(buyAllBtn).toHaveTextContent(`全部购买(${totalCost}G)`);
    expect(buyAllBtn.className).not.toContain('backdrop-blur');

    // 金币不足时点击给出还差 XX G 提示，且绝不部分购买
    fireEvent.click(buyAllBtn);
    expect(screen.getByTestId('shop-notice')).toHaveTextContent('金币不足，还差 5 G');
    expect(useGameStore.getState().gold).toBe(totalCost - 5);
    expect(useGameStore.getState().shop.slots.every((s) => !s.soldOut)).toBe(true);

    // 刷新 1 次触发 5 分钟免费刷新倒计时，验证倒计时位于刷新按钮正上方且为浅灰小字
    fireEvent.click(screen.getByTestId('shop-refresh-btn'));
    const refreshCtrl = screen.getByTestId('shop-refresh-control');
    const countdown = within(refreshCtrl).getByTestId('shop-refresh-countdown');
    expect(countdown.className).toContain('text-neutral-400');
    expect(countdown.className).toContain('text-[11px]');
    expect(countdown.textContent).toMatch(/^\d{2}:\d{2}$/);
    expect(refreshCtrl.className).toContain('flex-col');

    // 补足金币后一键全部购买，扣完总价、库存同步增加、按钮更新为 全部购买(0G) 并禁用
    const updatedSlots = useGameStore.getState().shop.slots;
    const updatedCost = updatedSlots.reduce((s, slot) => s + slot.priceGold, 0);
    const totalStockBefore = Object.values(useGameStore.getState().packInventory).reduce((a, b) => a + b, 0);

    act(() => {
      useGameStore.setState({ gold: updatedCost + 25 });
    });

    fireEvent.click(screen.getByTestId('shop-buy-all-btn'));
    expect(useGameStore.getState().gold).toBe(25);
    expect(useGameStore.getState().shop.slots.every((s) => s.soldOut)).toBe(true);
    const totalStockAfter = Object.values(useGameStore.getState().packInventory).reduce((a, b) => a + b, 0);
    expect(totalStockAfter).toBe(totalStockBefore + updatedSlots.length);

    expect(screen.getByTestId('shop-buy-all-btn')).toHaveTextContent('全部购买(0G)');
    expect(screen.getByTestId('shop-buy-all-btn')).toBeDisabled();
  });

  it('places fullscreen toggle between change-password and logout in profile modal and exits only on second click', async () => {
    let fsEl: Element | null = null;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fsEl,
    });
    const reqFs = vi.fn(async () => {
      fsEl = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    const exitFs = vi.fn(async () => {
      fsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: reqFs,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFs,
    });

    useGameStore.setState({
      hydrated: true,
      authSession: {
        mode: 'user',
        username: '全屏测试员',
        playerId: 'HC-123456',
        createdAt: 1764790000000,
      },
    });

    render(<App />);
    fireEvent.click(screen.getByTestId('status-account-btn'));
    const panel = await screen.findByTestId('user-profile-panel');

    const buttons = Array.from(panel.querySelectorAll('button')).map((b) =>
      b.getAttribute('data-testid'),
    );
    const pwdIdx = buttons.indexOf('open-change-pwd-btn');
    const fsIdx = buttons.indexOf('fullscreen-mode-toggle-btn');
    const logoutIdx = buttons.indexOf('logout-btn');
    expect(pwdIdx).toBeGreaterThanOrEqual(0);
    expect(fsIdx).toBe(pwdIdx + 1);
    expect(logoutIdx).toBe(fsIdx + 1);

    const fsBtn = screen.getByTestId('fullscreen-mode-toggle-btn');
    expect(fsBtn).toHaveAttribute('aria-pressed', 'false');
    expect(fsBtn).toHaveTextContent('全屏模式');

    // 首次点击进入全屏
    await act(async () => {
      fireEvent.click(fsBtn);
    });
    expect(reqFs).toHaveBeenCalledTimes(1);
    expect(fsBtn).toHaveAttribute('aria-pressed', 'true');
    expect(fsBtn).toHaveTextContent('退出全屏模式');

    // 关闭弹窗或切换页面不得退出全屏
    fireEvent.click(screen.getByTestId('auth-close-btn'));
    fireEvent.click(screen.getByTestId('nav-tab-shop'));
    expect(exitFs).not.toHaveBeenCalled();
    expect(fsEl).toBe(document.documentElement);

    // 再次打开个人信息点击全屏按钮才退出
    fireEvent.click(screen.getByTestId('status-account-btn'));
    const fsBtnAgain = await screen.findByTestId('fullscreen-mode-toggle-btn');
    expect(fsBtnAgain).toHaveAttribute('aria-pressed', 'true');
    await act(async () => {
      fireEvent.click(fsBtnAgain);
    });
    expect(exitFs).toHaveBeenCalledTimes(1);
    expect(fsBtnAgain).toHaveAttribute('aria-pressed', 'false');
    expect(fsBtnAgain).toHaveTextContent('全屏模式');
  });

  it('allows horizontal swipe directly over synthesis slots and ignores vertical scroll releases in shop', () => {
    vi.useFakeTimers();
    render(<App />);

    // 1. 切到商店页并等待切页动画落位，随后垂直滑动不应挂载邻页或触发切页/动画
    fireEvent.click(screen.getByTestId('nav-tab-shop'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByTestId('page-pack')).toHaveAttribute('data-mounted', 'false');

    const shell = screen.getByTestId('main-swipe-shell');
    const shopView = screen.getByTestId('shop-view');
    fireEvent.touchStart(shopView, { touches: [{ clientX: 180, clientY: 500 }] });
    fireEvent.touchMove(shell, { touches: [{ clientX: 184, clientY: 320 }] });
    fireEvent.touchEnd(shell, { changedTouches: [{ clientX: 184, clientY: 320 }] });
    expect(useGameStore.getState().activeTab).toBe('shop');
    expect(screen.getByTestId('page-pack')).toHaveAttribute('data-mounted', 'false');
    expect(screen.getByTestId('page-pack').className).toContain('tab-inactive');

    // 2. 在合成页顶部槽位区域直接横向右滑，必须顺滑跟手切换回库存页
    fireEvent.click(screen.getByTestId('nav-tab-synthesis'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    const slotsSection = screen.getByTestId('synthesis-slots-section');
    expect(slotsSection).not.toHaveAttribute('data-no-swipe', 'true');
    fireEvent.touchStart(slotsSection, { touches: [{ clientX: 40, clientY: 220 }] });
    fireEvent.touchMove(shell, { touches: [{ clientX: 190, clientY: 228 }] });
    fireEvent.touchEnd(shell, { changedTouches: [{ clientX: 190, clientY: 228 }] });
    expect(useGameStore.getState().activeTab).toBe('profile');
    vi.useRealTimers();
  });
});
