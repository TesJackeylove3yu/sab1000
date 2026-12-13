import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { TearablePack } from '../components/pack/TearablePack';
import { resetMemoryFallbackStorage } from '../services/authService';
import {
  isSfxMuted,
  playCardFlip,
  playLegendaryBuildUp,
  playLegendaryBurst,
  playLegendaryStep,
  playLevelUp,
  playPackSelect,
  playSellCoin,
  playTearProgress,
  playTearRip,
  setSfxMuted,
} from '../services/sfx';
import { useGameStore } from '../store/useGameStore';
import { CelebrityTemplate } from '../types/card';
import { SpecialCardRuntime, SpecialCardsManifest } from '../types/specialCard';
import { rollRandomSpecialAge } from '../services/specialAge';

function loadCelebritiesFromDisk(): CelebrityTemplate[] {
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
  useGameStore.getState().setCelebrities(loadCelebritiesFromDisk());
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('Web Audio sfx synthesizer fallback & mute state', () => {
  it('executes all sound cues safely without AudioContext and toggles mute state', () => {
    expect(isSfxMuted()).toBe(false);
    setSfxMuted(true);
    expect(isSfxMuted()).toBe(true);
    setSfxMuted(false);

    expect(() => {
      playPackSelect();
      playTearProgress(0.5);
      playTearRip();
      playCardFlip('D');
      playCardFlip('S');
      playCardFlip('F');
      playLegendaryBuildUp('S');
      playLegendaryStep(2, 'S');
      playLegendaryBurst('F');
      playLevelUp();
      playSellCoin();
    }).not.toThrow();
  });
});

describe('TearablePack V1.5.0 click-anywhere 1.00s tear animation & non-blocking swipe', () => {
  it('renders bright Latin motto overlay, does not block swipe propagation, ignores second click, and completes 3-stage 1000ms tear with star cascade', () => {
    vi.useFakeTimers();
    const parentPointerDown = vi.fn();
    const onTearOpen = vi.fn();

    render(
      <div onPointerDown={parentPointerDown}>
        <TearablePack tier="green" stock={2} onTearOpen={onTearOpen} />
      </div>,
    );

    const tearZone = screen.getByTestId('pack-tear-zone');
    const mottoEl = screen.getByTestId('pack-latin-motto');
    expect(mottoEl).toHaveTextContent('Terra et Vita');
    expect(Number.parseFloat(mottoEl.style.opacity)).toBeGreaterThanOrEqual(0.3);
    expect(tearZone).toHaveAttribute('data-tear-stage', 'idle');

    // Does NOT stop pointerdown propagation so horizontal swipe over pack works smoothly
    const downEvt = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10 });
    act(() => {
      tearZone.dispatchEvent(downEvt);
    });
    expect(parentPointerDown).toHaveBeenCalled();

    // Clicking pack body triggers 1.00s 3-stage animation without skip on double click
    fireEvent.click(tearZone);
    expect(tearZone).toHaveAttribute('data-tear-stage', 'pinch');
    expect(screen.getByTestId('pack-notch-sparks')).toBeInTheDocument();
    expect(screen.getByTestId('pack-guide-cut-line')).toBeInTheDocument();

    fireEvent.click(tearZone); // double click cannot skip
    expect(onTearOpen).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(tearZone).toHaveAttribute('data-tear-stage', 'rip');
    expect(screen.getByTestId('pack-tear-seam-flash')).toBeInTheDocument();
    expect(screen.getByTestId('pack-seam-waterfall')).toBeInTheDocument();
    expect(screen.getByTestId('pack-stage-bloom')).toBeInTheDocument();
    expect(onTearOpen).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(420);
    });
    expect(tearZone).toHaveAttribute('data-tear-stage', 'exit');
    expect(onTearOpen).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onTearOpen).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 2 dimmed draw flow, quick-sell, minimal progress bar, and S-card protection', () => {
  it('dimmed draw shows bright card + quick-sell, disables hover/inspect, advances on backdrop/card click, and enters summary with sell-all', () => {
    vi.useFakeTimers();
    render(<App />);
    expect(screen.getByTestId('open-pack-view')).toBeInTheDocument();

    // Only tiers with stock > 0 appear as bottom-edge gradient strips without × prefix (starter white pack = 1)
    expect(screen.getByTestId('pack-bottom-stock-strips')).toBeInTheDocument();
    expect(screen.getByTestId('pack-tier-btn-white')).toHaveTextContent('1');
    expect(screen.getByTestId('pack-tier-btn-white')).not.toHaveTextContent('×');
    expect(screen.queryByTestId('pack-tier-btn-green')).not.toBeInTheDocument();
    expect(screen.getByTestId('pack-remaining-stock')).toHaveTextContent('剩余 1');
    fireEvent.click(screen.getByTestId('pack-tier-btn-white'));

    // Tear open starter white pack -> stays in 1000ms animation before revealing Card #1
    fireEvent.click(screen.getByTestId('pack-tear-zone'));
    expect(screen.queryByTestId('tenpull-sequential-stage')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1020);
    });

    // Skip if Card #1 happened to be S/F
    while (screen.queryByTestId('legendary-reveal-overlay')) {
      fireEvent.click(screen.getByTestId('skip-legendary-btn'));
      fireEvent.click(screen.getByTestId('legendary-continue-btn'));
    }

    const stage = screen.getByTestId('tenpull-sequential-stage');
    expect(stage).toBeInTheDocument();
    expect(screen.queryByText(/一键打开全部|一键全开|翻开下一张/)).not.toBeInTheDocument();

    // Card wrapper disables pointer/hover/inspect during draw
    expect(screen.getByTestId('tenpull-current-card').className).toContain('pointer-events-none');
    expect(screen.queryByTestId('radar-chart-trigger')).not.toBeInTheDocument();

    // Minimal edge-to-edge bottom progress bar: 10 segments, zero text, only segment 0 lit initially
    const bar = screen.getByTestId('tenpull-progress-bar');
    expect(bar.textContent).toBe('');
    expect(screen.getByTestId('tenpull-progress-segment-0')).toHaveAttribute('data-lit', 'true');
    expect(screen.getByTestId('tenpull-progress-segment-1')).toHaveAttribute('data-lit', 'false');

    // Quick-sell Card #1 if not S, else advance
    const activeCard = useGameStore.getState().activePull!.cards[0]!;
    if (activeCard.rarity !== 'S') {
      const goldBefore = useGameStore.getState().gold;
      fireEvent.click(screen.getByTestId('quick-sell-btn'));
      expect(useGameStore.getState().gold).toBe(goldBefore + activeCard.goldValue);
      expect(useGameStore.getState().activePull?.soldUids).toContain(activeCard.uid);
    } else {
      fireEvent.click(stage);
    }

    // Segment 1 is now lit
    while (screen.queryByTestId('legendary-reveal-overlay')) {
      fireEvent.click(screen.getByTestId('skip-legendary-btn'));
      fireEvent.click(screen.getByTestId('legendary-continue-btn'));
    }
    expect(screen.getByTestId('tenpull-progress-segment-1')).toHaveAttribute('data-lit', 'true');

    // Click stage (anywhere outside sell/skip) to advance through remaining cards into summary grid
    for (let step = 1; step < 10; step += 1) {
      fireEvent.click(screen.getByTestId('tenpull-sequential-stage'));
      while (screen.queryByTestId('legendary-reveal-overlay')) {
        fireEvent.click(screen.getByTestId('skip-legendary-btn'));
        fireEvent.click(screen.getByTestId('legendary-continue-btn'));
      }
    }

    // Summary grid: NO yield banner, floating sell-all (卖出全部（XXG）) + continue, radar disabled, lock button on cards
    expect(screen.getByTestId('tenpull-summary-grid')).toBeInTheDocument();
    expect(screen.queryByText(/本次收益/)).not.toBeInTheDocument();
    expect(screen.getByTestId('sell-all-btn')).toHaveTextContent(/卖出全部（\d+G）/);
    expect(screen.getByTestId('continue-open-pack-btn')).toBeInTheDocument();
    expect(screen.queryByTestId('radar-chart-trigger')).not.toBeInTheDocument();

    // Clicking sell-all sells remaining non-S cards cleanly
    const goldBeforeSellAll = useGameStore.getState().gold;
    fireEvent.click(screen.getByTestId('sell-all-btn'));
    expect(useGameStore.getState().gold).toBeGreaterThanOrEqual(goldBeforeSellAll);
  });

  it('allows quick-selling an S-rank card during sequential draw and sells F-rank card cleanly', () => {
    render(<App />);

    // Inject deterministic session starting with an S card and an F card
    const templates = loadCelebritiesFromDisk();
    const sTemplate = templates.find((c) => c.rarity === 'S')!;
    const fTemplate = templates.find((c) => c.rarity === 'F')!;

    act(() => {
      useGameStore.setState({
        activePull: {
          tier: 'white',
          cards: [
            {
              uid: 'test-s-card',
              serialNumber: '100000000000',
              templateId: sTemplate.id,
              isCelebrity: true,
              rarity: 'S',
              name: sTemplate.name,
              originalName: sTemplate.originalName,
              gender: sTemplate.gender,
              era: sTemplate.era,
              civilization: sTemplate.civilization,
              occupation: sTemplate.occupation,
              shortBio: sTemplate.shortBio,
              domainName: sTemplate.domainName,
              domainRank: sTemplate.domainRank,
              totalScore: sTemplate.totalScore,
              birthDate: sTemplate.birthDate,
              deathDate: sTemplate.deathDate,
              ageDisplay: sTemplate.ageDisplay,
              remainingLifespan: sTemplate.remainingLifespan,
              stats: sTemplate.stats,
              talents: sTemplate.talents,
              xpValue: 500,
              goldValue: 88,
              obtainedAt: 1764790000000,
            },
            {
              uid: 'test-f-card',
              serialNumber: '000000000001',
              templateId: fTemplate.id,
              isCelebrity: true,
              rarity: 'F',
              name: fTemplate.name,
              originalName: fTemplate.originalName,
              gender: fTemplate.gender,
              era: fTemplate.era,
              civilization: fTemplate.civilization,
              occupation: fTemplate.occupation,
              shortBio: fTemplate.shortBio,
              totalScore: fTemplate.totalScore,
              birthDate: fTemplate.birthDate,
              deathDate: fTemplate.deathDate,
              ageDisplay: fTemplate.ageDisplay,
              remainingLifespan: fTemplate.remainingLifespan,
              stats: fTemplate.stats,
              talents: fTemplate.talents,
              xpValue: 300,
              goldValue: 0,
              obtainedAt: 1764790000001,
            },
          ],
          activeIndex: 0,
          inSummary: false,
          soldUids: [],
          settledXp: false,
          gainedXp: 800,
          rewardedPacks: [],
          newLevel: 1,
          levelsGained: 0,
          milestoneCount: 0,
        },
      });
    });

    const goldBefore = useGameStore.getState().gold;
    expect(screen.getByTestId('quick-sell-btn')).toHaveTextContent('直接售出 88G');
    fireEvent.click(screen.getByTestId('quick-sell-btn'));

    // V1.4: S card quick-sell awards gold and advances to F card (0G)
    expect(useGameStore.getState().gold).toBe(goldBefore + 88);
    expect(useGameStore.getState().activePull?.soldUids).toContain('test-s-card');
    expect(useGameStore.getState().activePull?.activeIndex).toBe(1);
    expect(screen.getByTestId('quick-sell-btn')).toHaveTextContent('直接售出 0G');
  });

  it('plays 6-step black-bg bold sans-serif S/F sequence with sharp full-screen burst and supports skip + multi-queue', () => {
    vi.useFakeTimers();
    render(<App />);

    act(() => {
      useGameStore.getState().triggerLegendaryDemo('S');
      useGameStore.getState().triggerLegendaryDemo('F');
    });

    const overlay = screen.getByTestId('legendary-reveal-overlay');
    expect(overlay).toHaveAttribute('data-rarity', 'S');
    const firstSpotlight = screen.getByTestId('legendary-center-spotlight');
    const firstGender = useGameStore.getState().legendaryQueue[0]!.card.gender;
    expect(['男', '女']).toContain(firstGender);
    expect(firstSpotlight).toHaveTextContent(firstGender);
    expect(firstSpotlight.textContent).not.toContain('性别');
    expect(overlay.querySelector('.font-songti-name')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3120);
    });
    const spotlight = screen.getByTestId('legendary-center-spotlight');
    expect(spotlight.textContent).not.toContain('名讳');
    expect(spotlight.querySelector('.font-songti-name')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(screen.getByTestId('legendary-full-card-stage')).toBeInTheDocument();
    expect(screen.getByTestId('human-card-S')).toBeInTheDocument();
    expect(screen.getByTestId('legendary-burst-rect').className).toContain('rounded-none');
    expect(screen.getByTestId('legendary-burst-rect').className).toContain('legendary-burst-s');

    fireEvent.click(screen.getByTestId('legendary-continue-btn'));
    const fOverlay = screen.getByTestId('legendary-reveal-overlay');
    expect(fOverlay).toHaveAttribute('data-rarity', 'F');

    fireEvent.click(screen.getByTestId('skip-legendary-btn'));
    expect(screen.getByTestId('legendary-full-card-stage')).toBeInTheDocument();
    expect(screen.getByTestId('human-card-F')).toBeInTheDocument();
    expect(screen.getByTestId('legendary-burst-rect').className).toContain('rounded-none');
    expect(screen.getByTestId('legendary-burst-rect').className).toContain('legendary-burst-f');

    fireEvent.click(screen.getByTestId('legendary-continue-btn'));
    expect(screen.queryByTestId('legendary-reveal-overlay')).not.toBeInTheDocument();
  });

  it('triggers single-card elastic pulse without ghost cards on rapid taps, resets after pause, and interrupts cleanly on S/F', () => {
    vi.useFakeTimers();
    render(<App />);

    const templates = loadCelebritiesFromDisk();
    const sTemplate = templates.find((c) => c.rarity === 'S')!;
    const baseOrdinary = {
      serialNumber: '000000000010',
      isCelebrity: false,
      rarity: 'D' as const,
      name: '普通甲',
      originalName: 'Normal A',
      gender: '男',
      era: '现代',
      civilization: '中国',
      occupation: '职员',
      shortBio: '平凡的一天',
      totalScore: 40,
      birthDate: '1995年1月',
      deathDate: null,
      ageDisplay: '31岁',
      stats: { physique: 50, intellect: 50, appearance: 50, wealth: 50, fame: 50, luck: 50 },
      talents: [{ name: '平凡', grade: 'D' as const }],
      xpValue: 1,
      goldValue: 2,
      woodcutSeed: 100,
      obtainedAt: 1764790000000,
    };

    act(() => {
      useGameStore.setState({
        activePull: {
          tier: 'white',
          cards: [
            { ...baseOrdinary, uid: 'rapid-1', name: '普通一' },
            { ...baseOrdinary, uid: 'rapid-2', name: '普通二' },
            { ...baseOrdinary, uid: 'rapid-3', name: '普通三' },
            { ...baseOrdinary, uid: 'rapid-4', name: '普通四' },
            {
              ...baseOrdinary,
              uid: 'rapid-s',
              templateId: sTemplate.id,
              isCelebrity: true,
              rarity: 'S',
              name: sTemplate.name,
              originalName: sTemplate.originalName,
              domainName: sTemplate.domainName,
              domainRank: sTemplate.domainRank,
              goldValue: 0,
              xpValue: 500,
            },
          ],
          activeIndex: 0,
          inSummary: false,
          soldUids: [],
          settledXp: false,
          gainedXp: 504,
          rewardedPacks: [],
          newLevel: 1,
          levelsGained: 0,
          milestoneCount: 0,
        },
      });
    });

    const stage = screen.getByTestId('tenpull-sequential-stage');
    expect(screen.getByTestId('tenpull-current-card')).toHaveAttribute('data-tap-mode', 'normal');
    expect(screen.queryAllByTestId('tenpull-leaving-ghost')).toHaveLength(0);

    // 首次推进为 normal，间隔 < 350ms 连续快速点击切换为单卡极速脉冲（绝不生成残影卡）
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(stage);
    expect(screen.getByTestId('tenpull-current-card')).toHaveAttribute('data-tap-mode', 'normal');
    expect(screen.queryAllByTestId('tenpull-leaving-ghost')).toHaveLength(0);

    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(stage);
    expect(screen.getByTestId('tenpull-current-card')).toHaveAttribute('data-tap-mode', 'rapid');
    expect(screen.getByTestId('tenpull-rapid-pulse')).toBeInTheDocument();
    expect(screen.queryAllByTestId('tenpull-leaving-ghost')).toHaveLength(0);

    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.click(stage);
    expect(screen.getByTestId('tenpull-current-card')).toHaveAttribute('data-tap-mode', 'rapid');
    expect(screen.queryAllByTestId('tenpull-leaving-ghost')).toHaveLength(0);

    // 停顿 > 450ms 后回到 normal 模式
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByTestId('tenpull-current-card')).toHaveAttribute('data-tap-mode', 'normal');
    expect(screen.queryByTestId('tenpull-rapid-pulse')).toBeNull();

    // 遇到 S 卡立刻打断并播放专属出场动画
    fireEvent.click(stage);
    expect(screen.getByTestId('legendary-reveal-overlay')).toHaveAttribute('data-rarity', 'S');
  });
});
