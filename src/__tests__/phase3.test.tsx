import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { buildPhase0PreviewCards } from '../data/previewCards';
import { SHOP_FREE_REFRESH_COOLDOWN_MS } from '../engine/shop';
import {
  createAuthService,
  createDefaultPlayerSave,
  createGuestSession,
  KeyValueDriver,
  resetMemoryFallbackStorage,
} from '../services/authService';
import { useGameStore } from '../store/useGameStore';
import { AccountRecord } from '../types/account';

function createIsolatedMemoryDriver(): KeyValueDriver & { dump: () => Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return {
    async get<T>(key: string): Promise<T | undefined> {
      return store.get(key) as T | undefined;
    },
    async set<T>(key: string, value: T): Promise<void> {
      store.set(key, structuredClone(value));
    },
    async del(key: string): Promise<void> {
      store.delete(key);
    },
    dump: () => store,
  };
}

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('authService salted SHA-256 & multi-account persistence', () => {
  it('hashes passwords with random salt, inherits guest progress on register, switches accounts cleanly, and changes password', async () => {
    const driver = createIsolatedMemoryDriver();
    const svc = createAuthService(driver);

    const sampleCards = buildPhase0PreviewCards();
    const guestSave = {
      ...createDefaultPlayerSave(1000),
      level: 12,
      gold: 888,
      collection: [sampleCards[5]!, sampleCards[1]!],
    };

    await svc.saveCurrentState(createGuestSession(), guestSave);

    const regAlice = await svc.register('李白', 'secret123', guestSave);
    expect(regAlice.ok).toBe(true);
    expect(regAlice.session?.username).toBe('李白');
    expect(regAlice.session?.playerId).toMatch(/^HC-\d{6}$/);
    expect(regAlice.saveState?.level).toBe(12);
    expect(regAlice.saveState?.gold).toBe(888);
    expect(regAlice.saveState?.collection).toHaveLength(2);

    // 验证密码绝不以明文落盘，且同密码不同盐产生不同哈希
    const regBob = await svc.register('杜甫', 'secret123', createDefaultPlayerSave(2000));
    expect(regBob.ok).toBe(true);

    const accounts = driver.dump().get('hc:v1:accounts') as Record<string, AccountRecord>;
    expect(accounts['李白']!.passwordHash).not.toBe('secret123');
    expect(accounts['李白']!.salt).not.toBe(accounts['杜甫']!.salt);
    expect(accounts['李白']!.passwordHash).not.toBe(accounts['杜甫']!.passwordHash);

    // 切回李白账号，进度完整恢复
    const loginAlice = await svc.login('李白', 'secret123', regBob.session!, regBob.saveState!);
    expect(loginAlice.ok).toBe(true);
    expect(loginAlice.saveState?.gold).toBe(888);
    expect(loginAlice.saveState?.collection).toHaveLength(2);

    // 错误密码被拒
    const badLogin = await svc.login('李白', 'wrongpass', loginAlice.session!, loginAlice.saveState!);
    expect(badLogin.ok).toBe(false);

    // 修改密码校验旧密码并支持新密码登录
    const badChange = await svc.changePassword('李白', 'wrong', 'newpass99');
    expect(badChange.ok).toBe(false);

    const okChange = await svc.changePassword('李白', 'secret123', 'newpass99');
    expect(okChange.ok).toBe(true);

    const logoutRes = await svc.logout(loginAlice.session!, loginAlice.saveState!);
    expect(logoutRes.ok).toBe(true);
    expect(logoutRes.session?.mode).toBe('guest');
    // 注册绑定后游客槽已清理，防同设备复制原卡
    expect(logoutRes.saveState?.collection).toHaveLength(0);

    const loginNewPwd = await svc.login('李白', 'newpass99', logoutRes.session!, logoutRes.saveState!);
    expect(loginNewPwd.ok).toBe(true);
    expect(loginNewPwd.saveState?.gold).toBe(888);
  });
});

describe('Phase 3 TopStatusBar, BottomNav, MainSwipeShell, ShopView & ProfileView integration', () => {
  it('enforces #1a1a1a UI rules, symmetric TopStatusBar, iconless BottomNav, rounded-[7px] buttons, and hides SFX/pity/probabilities', async () => {
    render(<App />);
    await waitFor(() => {
      expect(useGameStore.getState().hydrated).toBe(true);
    });

    // 默认在开包页
    expect(screen.getByTestId('main-swipe-shell')).toHaveAttribute('data-active-tab', 'pack');

    // TopStatusBar：大号宋体昵称（左移2px + 约1.8倍中号）、浅灰小号 lv.1 + 10vw 细经验条、右侧 剩余卡包 X | YG
    const topBar = screen.getByTestId('top-status-bar');
    const accountBtn = within(topBar).getByTestId('status-account-btn');
    expect(accountBtn).toHaveTextContent('未登录');
    expect(accountBtn.className).toContain('-ml-[2px]');
    expect(accountBtn.querySelector('.font-songti-name')?.className).toContain('text-[25px]');
    expect(within(topBar).getByTestId('status-level-xp')).toHaveTextContent('lv.1');
    expect(within(topBar).getByTestId('status-packs-btn')).toHaveTextContent('剩余卡包 1');
    expect(within(topBar).getByTestId('status-gold')).toHaveTextContent('30G');

    // 开包页底部渐隐库存条带：仅展示库存 > 0 的档位（炫彩为彩虹渐变、向上淡出），仅显示纯数字（无 ×）
    expect(screen.getByTestId('pack-bottom-stock-strips')).toBeInTheDocument();
    expect(screen.getByTestId('pack-tier-btn-white')).toHaveTextContent('1');
    expect(screen.getByTestId('pack-tier-btn-white')).not.toHaveTextContent('×');
    expect(screen.queryByTestId('pack-tier-btn-green')).not.toBeInTheDocument();
    expect(screen.getByTestId('pack-remaining-stock')).toHaveTextContent('剩余 1');

    // BottomNav：无图标纯文字 "商店 | 开包 | 合成 | 库存"
    const bottomNav = screen.getByTestId('bottom-nav');
    expect(bottomNav.querySelectorAll('svg')).toHaveLength(0);
    expect(bottomNav).toHaveTextContent('商店');
    expect(bottomNav).toHaveTextContent('开包');
    expect(bottomNav).toHaveTextContent('合成');
    expect(bottomNav).toHaveTextContent('库存');

    // 不存在静音按钮、保底计数、临时演示按钮或任何概率文案
    expect(screen.queryByTestId('sfx-toggle-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('grant-practice-pack-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('demo-legendary-s-btn')).not.toBeInTheDocument();
    expect(screen.queryByText(/保底/)).not.toBeInTheDocument();
    expect(screen.queryByText(/单抽|概率|出率/)).not.toBeInTheDocument();

    // 所有按钮统一使用 rounded-[7px]（覆盖开包、商店、合成、库存）
    const assertAllButtonsCardRadius = () => {
      const allButtons = Array.from(document.querySelectorAll('button'));
      expect(allButtons.length).toBeGreaterThan(0);
      for (const btn of allButtons) {
        expect(btn.className).toContain('rounded-[7px]');
        expect(btn.className).not.toMatch(/rounded-(full|lg|xl|2xl|md|sm)/);
      }
    };
    assertAllButtonsCardRadius();
    fireEvent.click(screen.getByTestId('nav-tab-shop'));
    assertAllButtonsCardRadius();
    fireEvent.click(screen.getByTestId('nav-tab-synthesis'));
    assertAllButtonsCardRadius();
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    assertAllButtonsCardRadius();
  });

  it('supports spatial swipe navigation (right -> shop, left -> profile) and isolates tear seal zone', async () => {
    render(<App />);
    await waitFor(() => {
      expect(useGameStore.getState().hydrated).toBe(true);
    });

    const shell = screen.getByTestId('main-swipe-shell');
    const tearZone = screen.getByTestId('pack-tear-zone');

    const dispatchPointerSwipe = (
      target: HTMLElement,
      x1: number,
      y1: number,
      x2: number,
      y2: number,
    ) => {
      act(() => {
        target.dispatchEvent(
          new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x1, clientY: y1 }),
        );
        target.dispatchEvent(
          new MouseEvent('pointerup', { bubbles: true, cancelable: true, clientX: x2, clientY: y2 }),
        );
      });
    };

    // 在撕包封口区内部向右拖拽不能触发切页
    dispatchPointerSwipe(tearZone, 40, 100, 200, 100);
    expect(useGameStore.getState().activeTab).toBe('pack');

    // 在开包页空白区域手指向右滑（dx > 56）进入左侧「商店」
    dispatchPointerSwipe(shell, 50, 200, 160, 204);
    expect(useGameStore.getState().activeTab).toBe('shop');

    // 在商店页手指向左滑（dx < -56）回到「开包」
    dispatchPointerSwipe(shell, 220, 200, 100, 202);
    expect(useGameStore.getState().activeTab).toBe('pack');

    // 再向左滑进入右侧「库存」，再次向左滑进入最右侧「合成」（验证 4 页 TouchEvent 同样支持）
    fireEvent.touchStart(shell, { touches: [{ clientX: 240, clientY: 200 }] });
    fireEvent.touchEnd(shell, { changedTouches: [{ clientX: 110, clientY: 202 }] });
    expect(useGameStore.getState().activeTab).toBe('profile');

    fireEvent.touchStart(shell, { touches: [{ clientX: 240, clientY: 200 }] });
    fireEvent.touchEnd(shell, { changedTouches: [{ clientX: 110, clientY: 202 }] });
    expect(useGameStore.getState().activeTab).toBe('synthesis');

    // 点击顶部“剩余卡包”快捷返回开包页
    fireEvent.click(screen.getByTestId('status-packs-btn'));
    expect(useGameStore.getState().activeTab).toBe('pack');

    // 补充多档库存，验证炫彩条带使用彩虹渐变且点击条带切换选中卡包（纯数字无 ×，左到右稀有度递增）
    act(() => {
      useGameStore.setState({
        packInventory: {
          white: 3,
          green: 2,
          blue: 0,
          purple: 0,
          gold: 0,
          orange: 0,
          prismatic: 5,
        },
      });
    });
    expect(screen.getByTestId('pack-tier-btn-white')).toHaveTextContent('3');
    expect(screen.getByTestId('pack-tier-btn-green')).toHaveTextContent('2');
    expect(screen.queryByTestId('pack-tier-btn-blue')).not.toBeInTheDocument();
    const prismaticStrip = screen.getByTestId('pack-tier-btn-prismatic');
    expect(prismaticStrip).toHaveTextContent('5');
    expect(prismaticStrip).not.toHaveTextContent('×');
    expect(prismaticStrip.style.background).toContain('linear-gradient');
    fireEvent.click(prismaticStrip);
    expect(screen.getByTestId('tearable-pack')).toHaveAttribute('data-tier', 'prismatic');
    expect(screen.getByTestId('pack-remaining-stock')).toHaveTextContent('剩余 5');

    // 回归校验：拆包暗场与大招过场必须通过 Portal 挂载到 document.body，不被 main-swipe-track 的 CSS transform 裁剪
    act(() => {
      useGameStore.getState().openPack('white');
    });
    const track = screen.getByTestId('main-swipe-track');
    const stage = screen.getByTestId('tenpull-sequential-stage');
    expect(stage.parentElement).toBe(document.body);
    expect(track.contains(stage)).toBe(false);
  });

  it('handles ShopView buying, locking, 5 free refreshes, paid refresh escalation, and 5-min refill', async () => {
    render(<App />);
    await waitFor(() => {
      expect(useGameStore.getState().hydrated).toBe(true);
    });

    act(() => {
      useGameStore.setState({ gold: 200 });
    });

    fireEvent.click(screen.getByTestId('nav-tab-shop'));
    expect(screen.getByTestId('shop-floating-refresh')).toBeInTheDocument();
    expect(screen.getByTestId('shop-slots-grid').children).toHaveLength(2);

    // 锁定货位 0，刷新 5 次免费刷新
    fireEvent.click(screen.getByTestId('shop-lock-btn-0'));
    const lockedSlotBefore = useGameStore.getState().shop.slots[0]!;
    expect(lockedSlotBefore.locked).toBe(true);

    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(screen.getByTestId('shop-refresh-btn'));
    }

    const afterFree = useGameStore.getState().shop;
    expect(afterFree.slots[0]!.tier).toBe(lockedSlotBefore.tier);
    expect(afterFree.slots[0]!.priceGold).toBe(lockedSlotBefore.priceGold);
    expect(afterFree.freeRefreshesLeft).toBe(0);
    expect(screen.getByTestId('shop-refresh-btn')).toHaveTextContent('刷新(1G)');
    expect(screen.getByTestId('shop-refresh-countdown').textContent).toMatch(/^\d{2}:\d{2}$/);
    expect(screen.queryByText(/已刷新未锁定货位/)).not.toBeInTheDocument();

    // 付费刷新递增：1G -> 2G
    const goldBeforePaid = useGameStore.getState().gold;
    fireEvent.click(screen.getByTestId('shop-refresh-btn'));
    expect(useGameStore.getState().gold).toBe(goldBeforePaid - 1);
    expect(screen.getByTestId('shop-refresh-btn')).toHaveTextContent('刷新(2G)');

    // 购买货位 0
    const buyPrice = useGameStore.getState().shop.slots[0]!.priceGold;
    const boughtTier = useGameStore.getState().shop.slots[0]!.tier;
    const stockBefore = useGameStore.getState().packInventory[boughtTier];
    const goldBeforeBuy = useGameStore.getState().gold;

    fireEvent.click(screen.getByTestId('shop-buy-btn-0'));
    expect(useGameStore.getState().gold).toBe(goldBeforeBuy - buyPrice);
    expect(useGameStore.getState().packInventory[boughtTier]).toBe(stockBefore + 1);
    expect(screen.getByTestId('shop-slot-0')).toHaveAttribute('data-sold-out', 'true');

    // 5 分钟到点恢复 5 次免费刷新并重置付费递增
    const futureNow = Date.now() + SHOP_FREE_REFRESH_COOLDOWN_MS + 1000;
    act(() => {
      useGameStore.getState().syncShopTimers(futureNow);
    });
    expect(screen.getByTestId('shop-refresh-btn')).toHaveTextContent('刷新(5)');

    // 升到 Lv 101 货位扩展为 4 格
    act(() => {
      useGameStore.setState({ level: 101 });
      useGameStore.getState().syncShopTimers(futureNow + 1000);
    });
    expect(screen.getByTestId('shop-slots-grid').children).toHaveLength(4);
  });

  it('handles ProfileView 5-row composable filtering, collection progress, lock/unlock, A/F confirm, S alert, and clean fullscreen', async () => {
    render(<App />);
    await waitFor(() => {
      expect(useGameStore.getState().hydrated).toBe(true);
    });

    const sampleCards = buildPhase0PreviewCards();
    act(() => {
      useGameStore.setState({
        collection: sampleCards,
        discoveredSpecialIds: ['isaac-newton', 'ea-nasir'],
        gold: 100,
      });
    });

    fireEvent.click(screen.getByTestId('nav-tab-profile'));

    // 赠卡入口已彻底下线；时代筛选与全部来源按钮已移除；仓库列表不显示六维放大按钮与右上角锁定键
    expect(screen.queryByTestId('gift-redeem-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('filter-era-select')).not.toBeInTheDocument();
    expect(screen.queryByTestId('filter-source-all')).not.toBeInTheDocument();
    expect(screen.queryByTestId('radar-chart-trigger')).not.toBeInTheDocument();
    expect(screen.queryByText(/共收集/)).not.toBeInTheDocument();

    // 顶部收集进度为纯文本且与稀有度总数同字号
    const progressEl = screen.getByTestId('collection-special-progress');
    expect(progressEl.tagName).toBe('P');
    expect(progressEl.className).toContain('text-xs');
    expect(progressEl.className).not.toContain('rounded');

    // 精确 5 排筛选器，支持第 1 排（特殊/已锁定）与第 2/3 排组合
    expect(screen.getByTestId('filter-row-1')).toHaveTextContent('全部');
    expect(screen.getByTestId('filter-row-1')).toHaveTextContent('特殊');
    expect(screen.getByTestId('filter-row-1')).toHaveTextContent('已锁定');
    expect(screen.getByTestId('filter-row-2')).toHaveTextContent('只看神');
    expect(screen.getByTestId('filter-row-2')).toHaveTextContent('只看区');
    expect(screen.getByTestId('filter-row-2')).toHaveTextContent('只看普通人');
    expect(screen.getByTestId('filter-row-3')).toHaveTextContent('超人');
    expect(screen.getByTestId('filter-row-3')).toHaveTextContent('NPC');
    expect(screen.getByTestId('filter-row-5')).toHaveTextContent('全选');

    fireEvent.click(screen.getByTestId('filter-source-qu'));
    expect(screen.getByTestId('collection-grid').children).toHaveLength(1);
    fireEvent.click(screen.getByTestId('filter-source-god'));
    expect(screen.getByTestId('collection-grid').children).toHaveLength(1);

    // 第 1 排“特殊”与第 2 排“只看区”组合
    fireEvent.click(screen.getByTestId('filter-special'));
    fireEvent.click(screen.getByTestId('filter-source-qu'));
    expect(screen.getByTestId('collection-grid').children).toHaveLength(1);
    fireEvent.click(screen.getByTestId('filter-all'));
    expect(screen.getByTestId('collection-grid').children).toHaveLength(6);

    // 1) 点开 S（神）卡：V1.4 开放售卖，详情按钮为 售卖 / 锁定 / 全屏展示（无赠送），售前二次确认
    const sCard = sampleCards.find((c) => c.rarity === 'S')!;
    fireEvent.click(within(screen.getByTestId(`collection-card-${sCard.uid}`)).getByTestId('human-card-S'));
    expect(await screen.findByTestId('card-inspect-modal', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByTestId('inspect-gift-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('inspect-lock-btn')).toBeInTheDocument();
    // 详情页中允许放大六维图
    expect(within(screen.getByTestId('card-inspect-modal')).getByTestId('radar-chart-trigger')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('inspect-sell-btn'));
    expect(screen.getByTestId('sell-confirm-dialog')).toHaveTextContent(`售出「${sCard.name}」`);
    fireEvent.click(screen.getByTestId('cancel-sell-btn'));

    // 全屏展示复用 FullscreenCardView，且已隐藏底部提示小字
    fireEvent.click(screen.getByTestId('inspect-fullscreen-btn'));
    const fsView = await screen.findByTestId('fullscreen-card-view', {}, { timeout: 4000 });
    expect(fsView).toBeInTheDocument();
    expect(fsView).not.toHaveTextContent(/点击空白处/);
    fireEvent.click(fsView);
    await waitFor(() => {
      expect(screen.queryByTestId('fullscreen-card-view')).not.toBeInTheDocument();
    });

    // 关闭 S 卡详情
    fireEvent.click(screen.getByTestId('inspect-close-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('card-inspect-modal')).not.toBeInTheDocument();
    });

    // 2) 点开 A（超人）卡：锁定后售卖按钮禁用；解锁后可二次确认售出
    const aCard = sampleCards.find((c) => c.rarity === 'A')!;
    fireEvent.click(within(screen.getByTestId(`collection-card-${aCard.uid}`)).getByTestId('human-card-A'));
    fireEvent.click(screen.getByTestId('inspect-lock-btn'));
    expect(screen.getByTestId('inspect-sell-btn')).toBeDisabled();
    expect(useGameStore.getState().collection.find((c) => c.uid === aCard.uid)?.isLocked).toBe(true);
    fireEvent.click(screen.getByTestId('inspect-lock-btn'));
    expect(screen.getByTestId('inspect-sell-btn')).not.toBeDisabled();

    fireEvent.click(screen.getByTestId('inspect-sell-btn'));
    expect(screen.getByTestId('sell-confirm-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-sell-btn'));
    expect(useGameStore.getState().gold).toBe(100 + aCard.goldValue);
    expect(useGameStore.getState().collection.some((c) => c.uid === aCard.uid)).toBe(false);

    // 3) 点开 D（NPC）卡：直接售卖加金币
    const dCard = sampleCards.find((c) => c.rarity === 'D')!;
    const goldBeforeD = useGameStore.getState().gold;
    fireEvent.click(within(screen.getByTestId(`collection-card-${dCard.uid}`)).getByTestId('human-card-D'));
    fireEvent.click(screen.getByTestId('inspect-sell-btn'));
    expect(useGameStore.getState().gold).toBe(goldBeforeD + dCard.goldValue);
    expect(useGameStore.getState().collection.some((c) => c.uid === dCard.uid)).toBe(false);
  });

  it('opens AuthModal from TopStatusBar, registers with guest inheritance, displays user profile (ID/date/username/change-pwd/logout)', async () => {
    render(<App />);
    await waitFor(() => {
      expect(useGameStore.getState().hydrated).toBe(true);
    });

    act(() => {
      useGameStore.setState({ gold: 520, level: 9 });
    });

    // 点击顶部“未登录” -> 注册新账号继承游客进度
    fireEvent.click(screen.getByTestId('status-account-btn'));
    expect(await screen.findByTestId('guest-auth-panel', {}, { timeout: 4000 })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('auth-tab-register'));
    fireEvent.change(screen.getByTestId('auth-username-input'), { target: { value: '苏轼' } });
    fireEvent.change(screen.getByTestId('auth-password-input'), { target: { value: 'pass1234' } });
    fireEvent.change(screen.getByTestId('auth-confirm-password-input'), { target: { value: 'pass1234' } });
    fireEvent.click(screen.getByTestId('auth-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('status-account-btn')).toHaveTextContent('苏轼');
    });
    expect(useGameStore.getState().gold).toBe(520);
    expect(useGameStore.getState().level).toBe(9);

    // 登录后点击昵称进入个人信息页：包含玩家 ID、注册日期、用户名、修改密码与退出登录
    fireEvent.click(screen.getByTestId('status-account-btn'));
    const profilePanel = await screen.findByTestId('user-profile-panel');
    expect(within(profilePanel).getByTestId('profile-player-id')).toHaveTextContent(/^HC-\d{6}$/);
    expect(within(profilePanel).getByTestId('profile-created-at')).toHaveTextContent(/^\d{4}-\d{2}-\d{2}$/);
    expect(within(profilePanel).getByTestId('profile-username')).toHaveTextContent('苏轼');
    expect(within(profilePanel).getByTestId('open-change-pwd-btn')).toBeInTheDocument();
    expect(within(profilePanel).getByTestId('logout-btn')).toBeInTheDocument();

    // 修改密码
    fireEvent.click(screen.getByTestId('open-change-pwd-btn'));
    fireEvent.change(screen.getByTestId('change-pwd-old-input'), { target: { value: 'pass1234' } });
    fireEvent.change(screen.getByTestId('change-pwd-new-input'), { target: { value: 'pass5678' } });
    fireEvent.change(screen.getByTestId('change-pwd-confirm-input'), { target: { value: 'pass5678' } });
    fireEvent.click(screen.getByTestId('change-pwd-submit-btn'));

    await waitFor(() => {
      expect(screen.getByText('密码已成功修改')).toBeInTheDocument();
    });

    // 退出登录恢复未登录状态
    fireEvent.click(screen.getByTestId('logout-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('status-account-btn')).toHaveTextContent('未登录');
    });
  });

  it('unlocks BottomNav in 10-card summary, disables swipe in summary, and supports 4-button selection bar with lock protection', async () => {
    vi.useFakeTimers();
    render(<App />);
    await act(async () => {
      await useGameStore.getState().hydrateFromStorage();
    });

    const sampleCards = buildPhase0PreviewCards();
    const summaryCards = [
      ...sampleCards,
      { ...sampleCards[1]!, uid: 'extra-d-1', name: '张三' },
      { ...sampleCards[1]!, uid: 'extra-d-2', name: '李四' },
      { ...sampleCards[2]!, uid: 'extra-c-1', name: '王五' },
      { ...sampleCards[3]!, uid: 'extra-b-1', name: '赵六' },
    ];

    // 1) 十连总览状态：BottomNav 可自由切往商店/库存，主壳左右滑动禁用，卡片右上角带方形锁定键
    act(() => {
      useGameStore.setState({
        collection: [...summaryCards],
        gold: 50,
        activePull: {
          tier: 'white',
          cards: summaryCards,
          activeIndex: 9,
          inSummary: true,
          soldUids: [],
          settledXp: true,
          gainedXp: 100,
          rewardedPacks: [],
          newLevel: 1,
          levelsGained: 0,
          milestoneCount: 0,
        },
      });
    });

    expect(screen.getByTestId('tenpull-summary-grid')).toBeInTheDocument();
    expect(screen.getByTestId('main-swipe-shell')).toHaveAttribute('data-swipe-blocked', 'true');
    expect(screen.getByTestId('nav-tab-shop')).not.toBeDisabled();
    expect(screen.getByTestId('nav-tab-profile')).not.toBeDisabled();
    expect(screen.getByTestId('summary-floating-actions')).toBeInTheDocument();
    expect(screen.queryByText(/长按/)).not.toBeInTheDocument();

    // 在总览右上角直接锁定 extra-b-1
    fireEvent.click(screen.getByTestId('summary-lock-btn-extra-b-1'));
    expect(useGameStore.getState().collection.find((c) => c.uid === 'extra-b-1')?.isLocked).toBe(true);

    // 长按总览中的 D 卡进入选择模式（底部 4 按钮栏展开，悬浮按钮隐藏）
    const dUid = sampleCards.find((c) => c.rarity === 'D')!.uid;
    const summaryDCard = screen.getByTestId(`summary-card-${dUid}`);
    act(() => {
      fireEvent.pointerDown(summaryDCard, { button: 0, clientX: 100, clientY: 100 });
      vi.advanceTimersByTime(480);
      fireEvent.pointerUp(summaryDCard, { button: 0, clientX: 100, clientY: 100 });
    });

    expect(screen.getByTestId('selection-action-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('summary-floating-actions')).not.toBeInTheDocument();
    expect(screen.getByTestId('selection-select-all-btn')).toHaveTextContent('全选');
    expect(screen.getByTestId('selection-sell-btn')).toHaveTextContent(/出售\(\d+G\)/);
    expect(screen.getByTestId('selection-lock-btn')).toHaveTextContent('锁定');
    expect(screen.getByTestId('selection-cancel-btn')).toHaveTextContent('取消');
    expect(screen.getByTestId(`selection-checkbox-${dUid}`).className).toContain('rounded-[7px]');

    // 已锁定卡片 extra-b-1 覆盖淡灰遮罩且不可选中
    const lockedCardBox = screen.getByTestId('summary-card-extra-b-1');
    expect(within(lockedCardBox).getByTestId('card-locked-mask')).toBeInTheDocument();
    expect(screen.queryByTestId('selection-checkbox-extra-b-1')).not.toBeInTheDocument();

    // 再多选 C 卡与额外两张普通卡
    const cUid = sampleCards.find((c) => c.rarity === 'C')!.uid;
    fireEvent.click(screen.getByTestId(`selection-checkbox-${cUid}`));
    fireEvent.click(screen.getByTestId('selection-checkbox-extra-d-1'));
    fireEvent.click(screen.getByTestId('selection-checkbox-extra-d-2'));

    const goldBeforeSummaryBatch = useGameStore.getState().gold;
    fireEvent.click(screen.getByTestId('selection-sell-btn'));
    expect(useGameStore.getState().gold).toBeGreaterThan(goldBeforeSummaryBatch);
    expect(screen.queryByTestId('selection-action-bar')).not.toBeInTheDocument();
    expect(useGameStore.getState().activePull?.soldUids).toContain(dUid);
    expect(useGameStore.getState().activePull?.soldUids).toContain(cUid);

    // 在十连总览界面可直接点击底部「库存」切换（不再被锁死）
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    expect(useGameStore.getState().activeTab).toBe('profile');
    expect(useGameStore.getState().activePull).toBeNull();

    // 2) 库存页面：第 5 排全选按钮进入选择模式，支持批量锁定及自动移出已选集合
    const sUid = sampleCards.find((c) => c.rarity === 'S')!.uid;
    const aUid = sampleCards.find((c) => c.rarity === 'A')!.uid;
    // 仓库列表卡片右上角不显示锁定按钮
    expect(screen.queryByTestId(`summary-lock-btn-${sUid}`)).not.toBeInTheDocument();

    const invSCard = screen.getByTestId(`collection-card-${sUid}`);
    act(() => {
      fireEvent.pointerDown(invSCard, { button: 0, clientX: 80, clientY: 80 });
      vi.advanceTimersByTime(480);
      fireEvent.pointerUp(invSCard, { button: 0, clientX: 80, clientY: 80 });
    });

    expect(screen.getByTestId('selection-action-bar')).toBeInTheDocument();
    // 选神卡点出售弹出防手滑二次确认框，点取消保留
    fireEvent.click(screen.getByTestId('selection-sell-btn'));
    expect(screen.getByTestId('sell-confirm-dialog')).toHaveTextContent('1 张神卡');
    fireEvent.click(screen.getByTestId('cancel-sell-btn'));

    // 点取消退出选择
    fireEvent.click(screen.getByTestId('selection-cancel-btn'));
    expect(screen.queryByTestId('selection-action-bar')).not.toBeInTheDocument();

    // 使用第 5 排全选按钮直接进入选择模式并全选未锁定卡牌（跳过已锁定的 extra-b-1）
    fireEvent.click(screen.getByTestId('profile-select-all-btn'));
    expect(screen.getByTestId('selection-action-bar')).toBeInTheDocument();
    expect(screen.getByTestId('selection-select-all-btn')).toHaveAttribute('aria-pressed', 'true');
    // 再次点击取消全选
    fireEvent.click(screen.getByTestId('profile-select-all-btn'));
    expect(screen.getByTestId('selection-sell-btn')).toBeDisabled();
    fireEvent.click(screen.getByTestId('selection-cancel-btn'));

    // 再次长按 A 卡并批量出售，确认后 extra-b-1 仍被锁定保留
    const invACard = screen.getByTestId(`collection-card-${aUid}`);
    act(() => {
      fireEvent.pointerDown(invACard, { button: 0, clientX: 80, clientY: 80 });
      vi.advanceTimersByTime(480);
      fireEvent.pointerUp(invACard, { button: 0, clientX: 80, clientY: 80 });
    });
    const goldBeforeInvBatch = useGameStore.getState().gold;
    fireEvent.click(screen.getByTestId('selection-sell-btn'));
    expect(screen.getByTestId('sell-confirm-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-sell-btn'));

    expect(useGameStore.getState().gold).toBeGreaterThan(goldBeforeInvBatch);
    expect(useGameStore.getState().collection.some((c) => c.uid === aUid)).toBe(false);
    expect(useGameStore.getState().collection.some((c) => c.uid === 'extra-b-1')).toBe(true);
    expect(screen.queryByTestId('selection-action-bar')).not.toBeInTheDocument();
  });

  it('renders bottom horizontal stock strips in rarity order with top fade mask and pure numbers', async () => {
    render(<App />);
    await waitFor(() => {
      expect(useGameStore.getState().hydrated).toBe(true);
    });

    act(() => {
      useGameStore.setState({
        packInventory: {
          white: 1,
          green: 2,
          blue: 3,
          purple: 4,
          gold: 5,
          orange: 6,
          prismatic: 7,
        },
      });
    });

    const strips = screen.getByTestId('pack-bottom-stock-strips');
    expect(strips.children).toHaveLength(7);
    const orderedTiers = Array.from(strips.children).map((el) => el.getAttribute('data-tier'));
    expect(orderedTiers).toEqual(['white', 'green', 'blue', 'purple', 'gold', 'orange', 'prismatic']);
    expect(strips.textContent).not.toContain('×');
    expect(strips.textContent).not.toContain('x');
    expect(screen.getByTestId('pack-tier-btn-white')).toHaveTextContent('1');
    expect(screen.getByTestId('pack-tier-btn-prismatic')).toHaveTextContent('7');
    expect(screen.getByTestId('pack-tier-btn-white').getAttribute('style')).toContain('to top');
  });
});
