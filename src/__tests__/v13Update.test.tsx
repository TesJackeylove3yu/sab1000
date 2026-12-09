import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { PACK_CONFIG_MAP } from '../data/packs';
import { buildPhase0PreviewCards } from '../data/previewCards';
import { computeSpecialCollectionProgress } from '../engine/collectionStats';
import * as gachaEngine from '../engine/gacha';
import {
  createAuthService,
  createGuestSession,
  KeyValueDriver,
  resetMemoryFallbackStorage,
  sanitizePlayerSave,
} from '../services/authService';
import { useGameStore } from '../store/useGameStore';
import { CelebrityTemplate, HumanCard } from '../types/card';
import { SpecialCardRuntime, SpecialCardsManifest } from '../types/specialCard';
import { rollRandomSpecialAge } from '../services/specialAge';

function loadCelebrities(): CelebrityTemplate[] {
  const manifest = JSON.parse(
    readFileSync(resolve(process.cwd(), 'public/data/special/manifest.json'), 'utf-8'),
  ) as SpecialCardsManifest;
  const sCards = (manifest.chunks?.S ?? [manifest.shards.S]).flatMap(
    (entry) =>
      JSON.parse(readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8')) as SpecialCardRuntime[],
  );
  const fCards = (manifest.chunks?.F ?? [manifest.shards.F]).flatMap(
    (entry) =>
      JSON.parse(readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8')) as SpecialCardRuntime[],
  );
  return [...sCards, ...fCards].map((c) => {
    const life = rollRandomSpecialAge(c.birthYear, c.deathYear, { rng: () => 0.5 });
    return {
      id: c.id,
      rarity: c.rarity === 'F' ? 'F' : 'S',
      name: c.name,
      originalName: c.originalName,
      gender: c.gender,
      era: c.era,
      civilization: c.civilization,
      occupation: c.occupation,
      shortBio: c.shortBio,
      domainName: c.domainName,
      domainRank: c.domainRank,
      birthDate: life.birthDate,
      deathDate: life.deathDate,
      ageDisplay: life.ageDisplay,
      remainingLifespan: life.remainingLifespan,
      stats: c.stats,
      talents: c.talents,
      totalScore: c.totalScore,
      customXp: c.customXp,
      customGold: c.customGold,
    };
  });
}

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('V1.3 naming, discovery tracking, legacy migration, and lock protection', () => {
  it('updates index.html title to 原区 and removes 炫彩色卡包 from packs config', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    expect(html).toMatch(/<title>原区[^<]*<\/title>/);
    expect(html).not.toContain('暂未命名');
    expect(PACK_CONFIG_MAP.prismatic.label).toBe('炫彩卡包');
  });

  it('migrates legacy saves without discoveredSpecialIds and filters invalid/removed IDs dynamically', () => {
    const templates = loadCelebrities();
    const preview = buildPhase0PreviewCards();
    const sCard = preview.find((c) => c.rarity === 'S')!;
    const fCard = preview.find((c) => c.rarity === 'F')!;
    const dCard = preview.find((c) => c.rarity === 'D')!;

    // 模拟未包含 discoveredSpecialIds 的旧存档
    const legacyRaw = {
      version: 1,
      level: 5,
      currentXp: 3,
      gold: 120,
      pityCounter: 10,
      collection: [
        { ...sCard, uid: 'old-s-1', templateId: 'faker', isLocked: true },
        { ...sCard, uid: 'old-s-dup', templateId: 't1-faker' },
        { ...fCard, uid: 'old-f-1' },
        dCard,
      ],
    };

    const sanitized = sanitizePlayerSave(legacyRaw, 123456);
    expect(sanitized.discoveredSpecialIds).toEqual(
      expect.arrayContaining(['faker', 't1-faker', fCard.templateId!]),
    );
    expect(sanitized.collection[0]?.isLocked).toBe(true);

    // 结合动态池去重并过滤无效旧 ID
    const progress = computeSpecialCollectionProgress(templates, [
      ...(sanitized.discoveredSpecialIds ?? []),
      'non-existent-old-id',
    ]);
    const realSCount = templates.filter((t) => t.rarity === 'S').length;
    const realFCount = templates.filter((t) => t.rarity === 'F').length;
    expect(progress.totalS).toBe(realSCount);
    expect(progress.totalF).toBe(realFCount);
    expect(progress.totalSpecial).toBe(realSCount + realFCount);
    expect(progress.unlockedS).toBe(1);
    expect(progress.unlockedF).toBe(1);
    expect(progress.unlockedSpecial).toBe(2);
    expect(progress.unlockedSpecial).toBeLessThanOrEqual(progress.totalSpecial);
  });

  it('marks 新 only on never-discovered S/F cards, deduplicates within same 10-pull, never shrinks on sell, and renders Scene A & B badges', async () => {
    const templates = loadCelebrities();
    const s1 = templates.find((t) => t.rarity === 'S')!;
    const f1 = templates.find((t) => t.rarity === 'F')!;
    const ordinarySample = buildPhase0PreviewCards().find((c) => c.rarity === 'D')!;

    const makeSpecial = (tpl: CelebrityTemplate, uid: string): HumanCard => ({
      uid,
      serialNumber: `000000000${uid.slice(-3)}`,
      templateId: tpl.id,
      isCelebrity: true,
      rarity: tpl.rarity,
      name: tpl.name,
      originalName: tpl.originalName,
      gender: tpl.gender,
      era: tpl.era,
      civilization: tpl.civilization,
      occupation: tpl.occupation,
      shortBio: tpl.shortBio,
      domainName: tpl.domainName,
      domainRank: tpl.domainRank,
      totalScore: tpl.totalScore,
      birthDate: tpl.birthDate,
      deathDate: tpl.deathDate,
      ageDisplay: tpl.ageDisplay,
      remainingLifespan: tpl.remainingLifespan,
      stats: tpl.stats,
      talents: tpl.talents,
      xpValue: tpl.customXp ?? 300,
      goldValue: tpl.rarity === 'S' ? 0 : 0,
      obtainedAt: Date.now(),
    });

    const mockedCards: HumanCard[] = [
      { ...ordinarySample, uid: 'ord-0' },
      makeSpecial(f1, 'f-first-101'),
      makeSpecial(f1, 'f-dup-102'),
      makeSpecial(s1, 's-first-103'),
      { ...ordinarySample, uid: 'ord-1' },
      { ...ordinarySample, uid: 'ord-2' },
      { ...ordinarySample, uid: 'ord-3' },
      { ...ordinarySample, uid: 'ord-4' },
      { ...ordinarySample, uid: 'ord-5' },
      { ...ordinarySample, uid: 'ord-6' },
    ];

    const spy = vi.spyOn(gachaEngine, 'openPackTenPull').mockReturnValue({
      cards: mockedCards,
      nextPityCounter: 6,
      nextPityNewSCounter: 6,
      nextSpecialDupStreak: 0,
      totalXp: 1000,
      totalGold: 14,
      pityTriggeredCount: 0,
    });

    useGameStore.getState().setCelebrities(templates);
    useGameStore.setState({
      hydrated: true,
      packInventory: {
        white: 2,
        green: 0,
        blue: 0,
        purple: 0,
        gold: 0,
        orange: 0,
        prismatic: 0,
      },
    });

    render(<App />);

    act(() => {
      useGameStore.getState().openPack('white');
    });

    const pulled = useGameStore.getState().activePull!.cards;
    expect(pulled[0]?.isNew).toBeUndefined(); // 普通人绝不标新
    expect(pulled[1]?.isNew).toBe(true); // 首次 F 卡为新
    expect(pulled[2]?.isNew).toBe(false); // 同包重复第 2 张不标新
    expect(pulled[3]?.isNew).toBe(true); // 首次 S 卡为新

    // 推进到第 2 张（首次 F 卡）并跳过大招，验证场景 A「新」标签
    fireEvent.click(screen.getByTestId('tenpull-sequential-stage'));
    expect(screen.getByTestId('legendary-reveal-overlay')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('skip-legendary-btn'));
    expect(screen.getByTestId('legendary-new-badge')).toHaveTextContent('新');
    fireEvent.click(screen.getByTestId('legendary-continue-btn'));
    expect(screen.getByTestId('sequential-new-badge')).toHaveTextContent('新');

    // 推进完剩余卡片进总览，验证场景 B 仅第 1 张 F 与第 1 张 S 带卡内「新」标签
    for (let i = 1; i < 10; i += 1) {
      while (screen.queryByTestId('legendary-reveal-overlay')) {
        fireEvent.click(screen.getByTestId('skip-legendary-btn'));
        fireEvent.click(screen.getByTestId('legendary-continue-btn'));
      }
      if (screen.queryByTestId('tenpull-sequential-stage')) {
        fireEvent.click(screen.getByTestId('tenpull-sequential-stage'));
      }
    }
    while (screen.queryByTestId('legendary-reveal-overlay')) {
      fireEvent.click(screen.getByTestId('skip-legendary-btn'));
      fireEvent.click(screen.getByTestId('legendary-continue-btn'));
    }

    expect(screen.getByTestId('tenpull-summary-grid')).toBeInTheDocument();
    const newBadgesInSummary = screen.getAllByTestId('card-new-badge');
    expect(newBadgesInSummary).toHaveLength(2);
    expect(newBadgesInSummary[0]).toHaveTextContent('新');

    // 卖掉这张 F 卡后，已解锁列表绝不减少，再抽到同一张 F 卡也不再标新
    act(() => {
      useGameStore.getState().sellCollectionCard('f-first-101');
    });
    expect(useGameStore.getState().discoveredSpecialIds).toContain(f1.id);

    spy.mockReturnValue({
      cards: [
        makeSpecial(f1, 'f-again-201'),
        ...Array.from({ length: 9 }, (_, idx) => ({ ...ordinarySample, uid: `ord-b-${idx}` })),
      ],
      nextPityCounter: 9,
      nextPityNewSCounter: 9,
      nextSpecialDupStreak: 1,
      totalXp: 309,
      totalGold: 18,
      pityTriggeredCount: 0,
    });

    act(() => {
      useGameStore.getState().completeActivePull();
      useGameStore.getState().openPack('white');
    });
    expect(useGameStore.getState().activePull?.cards[0]?.isNew).toBe(false);
  });

  it('persists card lock state and blocks selling locked cards in summary and collection', async () => {
    const storeMap = new Map<string, unknown>();
    const driver: KeyValueDriver = {
      async get<T>(key: string): Promise<T | undefined> {
        return storeMap.get(key) as T | undefined;
      },
      async set<T>(key: string, value: T): Promise<void> {
        storeMap.set(key, structuredClone(value));
      },
      async del(key: string): Promise<void> {
        storeMap.delete(key);
      },
    };
    const svc = createAuthService(driver);

    const cards = buildPhase0PreviewCards();
    const dCard = { ...cards.find((c) => c.rarity === 'D')!, uid: 'lock-d-1' };
    const cCard = { ...cards.find((c) => c.rarity === 'C')!, uid: 'free-c-1' };

    useGameStore.setState({
      hydrated: true,
      collection: [dCard, cCard],
      gold: 20,
      activePull: {
        tier: 'white',
        cards: [dCard, cCard],
        activeIndex: 1,
        inSummary: true,
        soldUids: [],
        settledXp: true,
        gainedXp: 6,
        rewardedPacks: [],
        newLevel: 1,
        levelsGained: 0,
        milestoneCount: 0,
      },
    });

    // 锁定 dCard
    useGameStore.getState().toggleCardLock('lock-d-1');
    expect(useGameStore.getState().collection.find((c) => c.uid === 'lock-d-1')?.isLocked).toBe(true);

    // 持久化并重新读取验证锁定保留
    await svc.saveCurrentState(createGuestSession(), {
      version: 1,
      level: 1,
      currentXp: 0,
      gold: 20,
      pityCounter: 0,
      packInventory: useGameStore.getState().packInventory,
      collection: useGameStore.getState().collection,
      discoveredSpecialIds: [],
      shop: useGameStore.getState().shop,
      activePull: null,
      legendaryQueue: [],
      updatedAt: Date.now(),
    });
    const reloaded = await svc.loadInitialSessionAndSave();
    expect(reloaded.saveState.collection.find((c) => c.uid === 'lock-d-1')?.isLocked).toBe(true);

    // 总览一键卖出全部 & 仓库批量出售均跳过已锁定卡牌
    const summarySellRes = useGameStore.getState().sellAllInSummary();
    expect(summarySellRes.soldCount).toBe(1);
    expect(summarySellRes.goldEarned).toBe(cCard.goldValue);
    expect(useGameStore.getState().collection.some((c) => c.uid === 'lock-d-1')).toBe(true);

    const singleSellLocked = useGameStore.getState().sellCollectionCard('lock-d-1');
    expect(singleSellLocked.sold).toBe(false);

    const batchSellLocked = useGameStore.getState().sellCollectionCards(['lock-d-1']);
    expect(batchSellLocked.soldCount).toBe(0);
    expect(useGameStore.getState().collection.some((c) => c.uid === 'lock-d-1')).toBe(true);

    // 若总览剩余全为锁定卡，卖出全部按钮置灰禁用
    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('sell-all-btn')).toBeDisabled();
    });
    expect(screen.getByTestId('sell-all-btn')).toHaveTextContent('卖出全部（0G）');
  });

  it('prompts confirmation before sell-all when unlocked F special card is present and formats left-aligned profile progress', async () => {
    const templates = loadCelebrities();
    const fTemplate = templates.find((t) => t.rarity === 'F')!;
    const preview = buildPhase0PreviewCards();
    const fCard: HumanCard = {
      ...preview.find((c) => c.rarity === 'F')!,
      uid: 'summary-f-warn-1',
      templateId: fTemplate.id,
      isCelebrity: true,
      rarity: 'F',
      name: fTemplate.name,
      goldValue: 0,
    };
    const dCard: HumanCard = {
      ...preview.find((c) => c.rarity === 'D')!,
      uid: 'summary-d-warn-1',
    };

    useGameStore.getState().setCelebrities(templates);
    useGameStore.setState({
      hydrated: true,
      gold: 50,
      collection: [fCard, dCard],
      discoveredSpecialIds: [fTemplate.id],
      activePull: {
        tier: 'white',
        cards: [fCard, dCard],
        activeIndex: 1,
        inSummary: true,
        soldUids: [],
        settledXp: true,
        gainedXp: 301,
        rewardedPacks: [],
        newLevel: 1,
        levelsGained: 0,
        milestoneCount: 0,
      },
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('sell-all-btn')).toBeInTheDocument();
    });

    // 点一键卖出时包含未锁定 F 卡：先弹出提醒，点取消保留全部卡
    fireEvent.click(screen.getByTestId('sell-all-btn'));
    const dialog = screen.getByTestId('sell-all-special-confirm-dialog');
    expect(dialog).toHaveTextContent(`本次出售包含 1 张区卡，共可获得 ${dCard.goldValue}G，确认出售吗？`);

    fireEvent.click(screen.getByTestId('sell-all-special-cancel-btn'));
    expect(screen.queryByTestId('sell-all-special-confirm-dialog')).not.toBeInTheDocument();
    expect(useGameStore.getState().collection).toHaveLength(2);
    expect(useGameStore.getState().gold).toBe(50);

    // 再次点一键卖出并点确定：卖出包含 F 卡在内的全部可售未锁定卡
    fireEvent.click(screen.getByTestId('sell-all-btn'));
    fireEvent.click(screen.getByTestId('sell-all-special-confirm-btn'));
    expect(screen.queryByTestId('sell-all-special-confirm-dialog')).not.toBeInTheDocument();
    expect(useGameStore.getState().collection).toHaveLength(0);
    expect(useGameStore.getState().gold).toBe(50 + dCard.goldValue);

    // 切换到库存页验证左对齐与间距分隔格式（特殊 X/Y | 神 X/Y | 区 X/Y）
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    const progressEl = screen.getByTestId('collection-special-progress');
    expect(progressEl.className).toContain('mt-3.5');
    expect(progressEl.className).toContain('gap-x-3');
    expect(progressEl.textContent).toMatch(/^特殊 \d+\/\d+\|神 \d+\/\d+\|区 \d+\/\d+$/);
  });

  it('batches profile grid rendering to 24 initial cards while select-all selects all 60 filtered cards and visibilitychange flushes dirty save', async () => {
    const sample = buildPhase0PreviewCards();
    const dTpl = sample.find((c) => c.rarity === 'D')!;
    const sTpl = sample.find((c) => c.rarity === 'S')!;
    const largeCollection: HumanCard[] = Array.from({ length: 60 }, (_, idx) => ({
      ...(idx === 59 ? sTpl : dTpl),
      uid: `bulk-card-${idx}`,
      name: idx === 59 ? sTpl.name : `普通人${idx}`,
      serialNumber: String(idx + 1).padStart(12, '0'),
      obtainedAt: 1764790000000 + idx,
    }));

    useGameStore.setState({
      hydrated: true,
      collection: largeCollection,
    });

    render(<App />);
    // 默认在开包页，离屏仓库与商店挂有 .tab-inactive
    expect(screen.getByTestId('page-shop').className).toContain('tab-inactive');
    expect(screen.getByTestId('page-profile').className).toContain('tab-inactive');
    expect(screen.getByTestId('page-pack').className).not.toContain('tab-inactive');

    // 切到库存页，仅渲染可视窗口及缓冲行卡（不挂载全量 60 张）；S 卡在列表中走轻量 grid 样式
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    expect(screen.getByTestId('page-profile').className).not.toContain('tab-inactive');
    const grid = screen.getByTestId('collection-grid');
    expect(grid.children.length).toBeGreaterThan(0);
    expect(grid.children.length).toBeLessThan(60);
    expect(screen.getByTestId('collection-grid-virtual-outer')).toHaveAttribute(
      'data-virtual-total-count',
      '60',
    );

    const sCardInGrid = grid.querySelector('[data-testid="human-card-S"]');
    expect(sCardInGrid?.className).toContain('s-card-prism-ring-grid');

    // 在库存卡面上横向右滑回开包页，松手后的尾随 click 不得误触弹出卡牌详情框
    const firstCardInProfile = grid.children[0] as HTMLElement;
    const shell = screen.getByTestId('main-swipe-shell');
    fireEvent.touchStart(firstCardInProfile, {
      touches: [{ clientX: 20, clientY: 200 }],
    });
    fireEvent.touchMove(shell, {
      touches: [{ clientX: 160, clientY: 205 }],
    });
    fireEvent.touchEnd(shell, {
      changedTouches: [{ clientX: 160, clientY: 205 }],
    });
    fireEvent.click(sCardInGrid!);
    expect(useGameStore.getState().activeTab).toBe('pack');
    expect(screen.queryByTestId('card-inspect-modal')).toBeNull();

    // 切回库存页测试第 5 排全选按钮仍选中全部 60 张（含尚未滚到底部的卡片）
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    fireEvent.click(screen.getByTestId('profile-select-all-btn'));
    expect(screen.getByTestId('selection-sell-btn')).toHaveTextContent(/出售\(\d+G\)/);
    // 批量锁定全部未锁定卡片后立即切后台 visibilitychange 兜底落盘
    const flushSpy = vi.spyOn(useGameStore.getState(), 'flushPendingSave');
    fireEvent.click(screen.getByTestId('selection-lock-btn'));
    expect(useGameStore.getState().collection.every((c) => c.isLocked === true)).toBe(true);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(flushSpy).toHaveBeenCalled();

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
  });

  it('removes starry background layers, unmounts dormant off-screen pages after transition, and restores profile/synthesis UI prefs', () => {
    vi.useFakeTimers();
    const sample = buildPhase0PreviewCards();
    const sTpl = sample.find((c) => c.rarity === 'S')!;
    const fTpl = sample.find((c) => c.rarity === 'F')!;
    useGameStore.setState({
      hydrated: true,
      collection: [
        { ...sTpl, uid: 'dormant-s-1', obtainedAt: 1764790000001 },
        { ...sTpl, uid: 'dormant-s-2', obtainedAt: 1764790000002 },
        { ...fTpl, uid: 'dormant-f-1', obtainedAt: 1764790000003 },
      ],
    });

    const { container } = render(<App />);

    // 第 4 项：星空闪烁图层已彻底移除
    expect(container.querySelector('.starry-stars-layer')).toBeNull();
    expect(container.querySelector('.starry-stars-layer-b')).toBeNull();

    // 初始在开包页，其他 3 个休眠页未挂载内容节点
    expect(screen.getByTestId('open-pack-view')).toBeInTheDocument();
    expect(screen.queryByTestId('shop-view')).toBeNull();
    expect(screen.queryByTestId('profile-view')).toBeNull();
    expect(screen.queryByTestId('synthesis-view')).toBeNull();

    // 切到库存页并勾选「特殊」筛选，动画结束后开包页卸载
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    fireEvent.click(screen.getByTestId('filter-special'));
    expect(screen.getByTestId('filter-special')).toHaveAttribute('aria-pressed', 'true');

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByTestId('open-pack-view')).toBeNull();
    expect(screen.getByTestId('profile-view')).toBeInTheDocument();

    // 切到合成页放入 1 张卡，动画结束后库存页卸载
    fireEvent.click(screen.getByTestId('nav-tab-synthesis'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByTestId('profile-view')).toBeNull();
    expect(screen.getByTestId('synthesis-view')).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByTestId('synthesis-picker-card-dormant-s-1')).getByTestId('human-card-S'),
    );
    expect(useGameStore.getState().synthesisPrefs.slotUids).toEqual(['dormant-s-1']);

    // 切回库存页再切回合成页：筛选与合成槽位均无缝保留
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByTestId('filter-special')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('nav-tab-synthesis'));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByTestId('synthesis-selected-badge-dormant-s-1')).toBeInTheDocument();
    vi.useRealTimers();
  });
});
