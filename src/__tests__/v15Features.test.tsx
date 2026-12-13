import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { ACHIEVEMENTS } from '../data/achievements';
import { buildPhase0PreviewCards } from '../data/previewCards';
import {
  createDefaultAchievementMeta,
  evaluateAchievements,
  resolveCappedPackRewardTier,
  resolveClaimAchievementReward,
  syncAchievementStatsSnapshot,
} from '../engine/achievements';
import { getLegacyCumulativeXp, getXpForNextLevel, XP_CURVE_VERSION } from '../engine/leveling';
import { createAuthService, resetMemoryFallbackStorage } from '../services/authService';
import { buildSpecialLibraryIndex } from '../services/specialLoader';
import { useGameStore } from '../store/useGameStore';
import { SpecialCardRuntime, SpecialCardsManifest } from '../types/specialCard';

function loadAllSpecialsFromDisk(): SpecialCardRuntime[] {
  const manifest = JSON.parse(
    readFileSync(resolve(process.cwd(), 'public/data/special/manifest.json'), 'utf-8'),
  ) as SpecialCardsManifest;
  const out: SpecialCardRuntime[] = [];
  for (const r of ['S', 'A', 'B', 'C', 'D', 'F'] as const) {
    const entries = manifest.chunks?.[r] ?? (manifest.shards[r].total > 0 ? [manifest.shards[r]] : []);
    for (const entry of entries) {
      const arr = JSON.parse(
        readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8'),
      ) as SpecialCardRuntime[];
      out.push(...arr);
    }
  }
  return out;
}

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
});

describe('V1.5.0 Achievements, Legacy Migration, Anti-Spoiler Tear & Visuals', () => {
  it('validates all 45 achievements, real special card IDs, and zero probability/pity text leaks', () => {
    expect(ACHIEVEMENTS).toHaveLength(45);
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
    expect(ids.size).toBe(45);

    const specials = loadAllSpecialsFromDisk();
    const specialIds = new Set(specials.map((s) => s.id));
    for (const realId of ['liang-zu', 'jiang-jieshi', 'chun-doo-hwan', 'kanye-west', 'wu-jing']) {
      expect(specialIds.has(realId)).toBe(true);
    }

    for (const ach of ACHIEVEMENTS) {
      expect(ach.title).not.toMatch(/概率|保底|%|3连/);
      expect(ach.description).not.toMatch(/概率|保底|%|3连/);
    }
  });

  it('caps achievement pack rewards to player unlocked tier and rewards random-age jiang-jieshi', () => {
    const specials = loadAllSpecialsFromDisk();
    expect(resolveCappedPackRewardTier('prismatic', 1)).toBe('green');
    expect(resolveCappedPackRewardTier('prismatic', 20)).toBe('blue');
    expect(resolveCappedPackRewardTier('prismatic', 60)).toBe('gold');
    expect(resolveCappedPackRewardTier('prismatic', 100)).toBe('prismatic');

    const meta = {
      ...createDefaultAchievementMeta(),
      stats: {
        ...createDefaultAchievementMeta().stats,
        packsOpenedTotal: 100,
      },
    };
    const evalLv10 = evaluateAchievements(meta, 10, ['jiang-jieshi']);
    const pack100Entry = evalLv10.entries.find((e) => e.definition.id === 'pack_open_100')!;
    expect(pack100Entry.claimable).toBe(true);
    // Target is purple, but at Lv 10 highest unlocked is green -> preview & claim strictly capped!
    expect(pack100Entry.rewardLabel).toBe('绿色卡包 ×2');

    const claimPackRes = resolveClaimAchievementReward({
      achievementId: 'pack_open_100',
      meta,
      level: 10,
      discoveredSpecialIds: ['jiang-jieshi'],
      specialCards: specials,
    });
    expect(claimPackRes.ok).toBe(true);
    if (claimPackRes.ok) {
      expect(claimPackRes.grantedPack).toEqual({ tier: 'green', count: 2 });
    }

    const claimJiang = resolveClaimAchievementReward({
      achievementId: 'special_jiang_jieshi',
      meta,
      level: 10,
      discoveredSpecialIds: ['jiang-jieshi'],
      specialCards: specials,
      rng: () => 0.35,
    });
    expect(claimJiang.ok).toBe(true);
    if (claimJiang.ok) {
      expect(claimJiang.grantedCard?.templateId).toBe('jiang-jieshi');
      expect(claimJiang.grantedCard?.name).toBe('蒋介石');
      expect(claimJiang.grantedCard?.snapshotAge).toBeGreaterThanOrEqual(0);
    }
  });

  it('retroactively lights up achievements for legacy players and controls TopStatusBar rainbow name dynamically', async () => {
    const specials = loadAllSpecialsFromDisk();
    const specialIndex = buildSpecialLibraryIndex(specials, null);
    useGameStore.getState().setSpecialLibrary(specialIndex);

    const previewCards = buildPhase0PreviewCards();
    const zeroAgeS = {
      ...previewCards.find((c) => c.rarity === 'S')!,
      uid: 'retro-s-0',
      snapshotAge: 0,
      ageDisplay: '0岁',
      isLocked: true,
    };
    const geniusD = {
      ...previewCards.find((c) => c.rarity === 'D')!,
      uid: 'retro-genius',
      stats: { physique: 99, intellect: 40, appearance: 40, wealth: 30, fame: 20, luck: 50 },
    };

    const syncedMeta = syncAchievementStatsSnapshot(createDefaultAchievementMeta(), {
      gold: 5200,
      packInventory: {
        white: 10, green: 10, blue: 0, purple: 0, gold: 0, orange: 0, prismatic: 0,
      },
      collection: [zeroAgeS, geniusD],
      paidRefreshCount: 5,
    });

    const evalRes = evaluateAchievements(syncedMeta, 100, ['liang-zu', 'jiang-jieshi']);
    const claimableIds = new Set(evalRes.entries.filter((e) => e.claimable).map((e) => e.definition.id));
    expect(claimableIds.has('gold_5000')).toBe(true);
    expect(claimableIds.has('pack_hold_20')).toBe(true);
    expect(claimableIds.has('level_100')).toBe(true);
    expect(claimableIds.has('egg_lock_card')).toBe(true);
    expect(claimableIds.has('egg_zero_age_special')).toBe(true);
    expect(claimableIds.has('egg_genius_ordinary')).toBe(true);
    expect(claimableIds.has('shop_paid_refresh_5')).toBe(true);
    expect(claimableIds.has('special_liang_zu')).toBe(true);
    expect(claimableIds.has('special_jiang_jieshi')).toBe(true);

    // Logged-in user sees Achievements button right below profile card, with NO Claim All button
    useGameStore.setState({
      hydrated: true,
      level: 100,
      gold: 5200,
      achievementMeta: syncedMeta,
      authSession: {
        mode: 'user',
        username: '原区玩家',
        playerId: 'HC-888888',
        createdAt: 1764790000000,
      },
    });

    render(<App />);
    const playerName = screen.getByTestId('status-player-name');
    expect(playerName).toHaveAttribute('data-all-achievements', 'false');
    expect(playerName.className).not.toContain('player-name-prism');

    fireEvent.click(screen.getByTestId('status-account-btn'));
    const entryBtn = await screen.findByTestId('achievements-entry-btn');
    expect(within(entryBtn).getByTestId('achievement-unclaimed-dot')).toBeInTheDocument();
    fireEvent.click(entryBtn);

    const achView = await screen.findByTestId('achievements-view');
    expect(within(achView).queryByText(/一键全部领取|全部领取/)).not.toBeInTheDocument();

    // Claiming all achievements lights up rainbow name; shrinking/adding new un-claimed disables it
    act(() => {
      useGameStore.setState({
        achievementMeta: {
          ...syncedMeta,
          claimedIds: ACHIEVEMENTS.map((a) => a.id),
        },
      });
    });
    expect(screen.getByTestId('status-player-name')).toHaveAttribute('data-all-achievements', 'true');
    expect(screen.getByTestId('status-player-name').className).toContain('player-name-prism');

    act(() => {
      useGameStore.setState({
        achievementMeta: {
          ...syncedMeta,
          claimedIds: ACHIEVEMENTS.slice(0, -1).map((a) => a.id),
        },
      });
    });
    expect(screen.getByTestId('status-player-name')).toHaveAttribute('data-all-achievements', 'false');
  });

  it('migrates legacy V3 save XP curve exactly once and preserves total XP without truncation', async () => {
    const storeMap = new Map<string, unknown>();
    const driver = {
      async get<T>(k: string) { return storeMap.get(k) as T | undefined; },
      async getMany<T>(ks: readonly string[]) { return ks.map((k) => storeMap.get(k) as T | undefined); },
      async set<T>(k: string, v: T) { storeMap.set(k, structuredClone(v)); },
      async del(k: string) { storeMap.delete(k); },
    };

    // Simulate a legacy Lv 99 save with 85,000 XP (> new Lv99 max 29,689!)
    const legacyTotal = getLegacyCumulativeXp(99, 85000);
    storeMap.set('hc:v3:meta:guest', {
      version: 3,
      level: 99,
      currentXp: 85000,
      gold: 500,
      pityNewSCounter: 12,
      specialDupStreak: 0,
      packInventory: { white: 2, green: 0, blue: 0, purple: 0, gold: 0, orange: 0, prismatic: 0 },
      shop: { slots: [], freeRefreshesLeft: 5, maxFreeRefreshes: 5, nextFreeRefreshAt: null, paidRefreshCount: 0 },
      activePull: null,
      legendaryQueue: [],
      discoveredSpecialIds: [],
      updatedAt: 1000,
    });

    const svc = createAuthService(driver);
    const { saveState } = await svc.loadInitialSessionAndSave();
    expect(saveState.xpCurveVersion).toBe(XP_CURVE_VERSION);

    let convertedTotal = saveState.currentXp;
    for (let lv = 1; lv < saveState.level; lv += 1) {
      convertedTotal += getXpForNextLevel(lv);
    }
    expect(convertedTotal).toBe(legacyTotal);
    expect(saveState.level).toBe(99);

    // Second load must NOT re-convert
    const { saveState: secondLoad } = await svc.loadInitialSessionAndSave();
    expect(secondLoad.level).toBe(saveState.level);
    expect(secondLoad.currentXp).toBe(saveState.currentXp);
  });

  it('keeps last-1 pack mounted for full 1000ms tear animation without spoilers, hides gyro button, and renders aligned compact horizontal shop', async () => {
    vi.useFakeTimers();
    const specials = loadAllSpecialsFromDisk();
    useGameStore.getState().setSpecialLibrary(buildSpecialLibraryIndex(specials, null));

    render(<App />);
    expect(screen.getByTestId('bg-dynamic-grid')).toBeInTheDocument();
    expect(screen.queryByTestId('gyro-permission-toggle')).not.toBeInTheDocument();
    expect(screen.queryByText('体感')).not.toBeInTheDocument();
    expect(screen.getByTestId('pack-remaining-stock')).toHaveTextContent('剩余 1');

    // Click last starter white pack -> pack stays mounted throughout 1000ms tear animation!
    fireEvent.click(screen.getByTestId('pack-tear-zone'));
    expect(useGameStore.getState().packInventory.white).toBe(0);
    expect(useGameStore.getState().activePull).not.toBeNull();
    expect(screen.getByTestId('tearable-pack')).toBeInTheDocument();
    expect(screen.queryByTestId('tenpull-sequential-stage')).not.toBeInTheDocument();
    expect(screen.queryByTestId('legendary-reveal-overlay')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(screen.getByTestId('pack-tear-seam-flash')).toBeInTheDocument();
    expect(screen.getByTestId('pack-seam-waterfall')).toBeInTheDocument();
    expect(screen.queryByTestId('tenpull-sequential-stage')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(820);
    });
    // Now 1000ms completed -> reveal begins cleanly
    expect(screen.queryByTestId('tearable-pack')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('tenpull-sequential-stage') ||
      screen.queryByTestId('legendary-reveal-overlay'),
    ).not.toBeNull();
    expect(screen.queryByTestId('gyro-permission-toggle')).not.toBeInTheDocument();
    expect(screen.queryByText('体感')).not.toBeInTheDocument();

    vi.useRealTimers();

    // Complete pull so BottomNav unlocks, then check compact horizontal shop layout with icon-only top-right lock & bottom left-aligned name/price
    act(() => {
      useGameStore.getState().completeActivePull();
    });
    fireEvent.click(screen.getByTestId('nav-tab-shop'));
    const slot0 = screen.getByTestId('shop-slot-0');
    expect(slot0.className).toContain('items-center');
    expect(screen.getByTestId('shop-lock-btn-0').textContent).toBe('');
    expect(screen.getByTestId('shop-pack-name-0')).toBeInTheDocument();
    expect(screen.getByTestId('shop-pack-price-0')).toHaveTextContent(/\d+G/);
    expect(screen.getByTestId('shop-buy-btn-0')).toHaveTextContent('购买');
  });
});
