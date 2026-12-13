import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { drawSingleCard, HARD_PITY_LIMIT, openPackTenPull } from '../engine/gacha';
import { calculateCardGoldValue, isCardSellable } from '../engine/pricing';
import { resetMemoryFallbackStorage } from '../services/authService';
import { buildSpecialLibraryIndex, specialCardToHumanCard } from '../services/specialLoader';
import { useGameStore } from '../store/useGameStore';
import { SpecialCardRuntime } from '../types/specialCard';

function createSampleSpecials(): SpecialCardRuntime[] {
  const baseStats = {
    physique: 80,
    intellect: 90,
    appearance: 75,
    wealth: 70,
    fame: 85,
    luck: 78,
  };
  return [
    {
      id: 's-new-1',
      rarity: 'S',
      name: '新神一',
      originalName: 'New S 1',
      gender: '男',
      era: '古代',
      civilization: '中国',
      occupation: '学者',
      shortBio: '测试神卡一',
      domainName: '物理学',
      domainRank: 1,
      birthYear: 1643,
      deathYear: 1727,
      stats: { ...baseStats },
      talents: [{ name: '格物', grade: 'S' }],
      totalScore: 67,
      customXp: 600,
      customGold: 1200, // 遗留高额 customGold，V1.4 必须忽略
      drawable: true,
      addedVersion: '1.4.0',
    },
    {
      id: 's-old-2',
      rarity: 'S',
      name: '旧神二',
      originalName: 'Old S 2',
      gender: '女',
      era: '现代',
      civilization: '英国',
      occupation: '科学家',
      shortBio: '测试神卡二',
      domainName: '化学',
      domainRank: 2,
      birthYear: 1867,
      deathYear: 1934,
      stats: { ...baseStats },
      talents: [{ name: '放射学', grade: 'S' }],
      totalScore: 100,
      customXp: 600,
      customGold: 999,
      drawable: true,
      addedVersion: '1.4.0',
    },
    {
      id: 'f-test-1',
      rarity: 'F',
      name: '区卡一',
      originalName: 'F 1',
      gender: '男',
      era: '上古',
      civilization: '乌尔城邦',
      occupation: '商人',
      shortBio: '测试区卡',
      birthYear: -1780,
      deathYear: -1725,
      stats: { physique: 40, intellect: 50, appearance: 35, wealth: 60, fame: 75, luck: 40 },
      talents: [{ name: '差评', grade: 'F' }],
      totalScore: 14,
      customXp: 320,
      customGold: 0,
      drawable: true,
      addedVersion: '1.4.0',
    },
    {
      id: 'a-special-1',
      rarity: 'A',
      name: '定制超人',
      originalName: 'Custom A',
      gender: '女',
      era: '当代',
      civilization: '中国',
      occupation: '特技演员',
      shortBio: 'A 级自定义特殊卡测试',
      birthYear: 1990,
      deathYear: null,
      stats: { ...baseStats },
      talents: [{ name: '凌空飞跃', grade: 'A' }],
      totalScore: 91,
      customXp: 120,
      drawable: true,
      addedVersion: '1.4.0',
    },
  ];
}

function makeSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('V1.4 Phase 2: A~D secondary special roll, dual hidden pity/anti-dup, S selling & SF confirmation', () => {
  it('prices S cards strictly by 114G base (80~160G) ignoring legacy customGold, and unlocks selling without shrinking discovery', () => {
    const specials = createSampleSpecials();
    const sLow = specialCardToHumanCard(specials[0]!, { serialNumber: '000000000001' });
    const sHigh = specialCardToHumanCard(specials[1]!, { serialNumber: '000000000002' });

    expect(isCardSellable(sLow)).toBe(true);
    expect(calculateCardGoldValue('S', 67)).toBe(80);
    expect(calculateCardGoldValue('S', 100)).toBe(160);
    expect(sLow.goldValue).toBe(80);
    expect(sHigh.goldValue).toBe(160);

    useGameStore.setState({
      hydrated: true,
      gold: 100,
      collection: [sLow],
      discoveredSpecialIds: [sLow.templateId!],
    });
    const res = useGameStore.getState().sellCollectionCard(sLow.uid);
    expect(res.sold).toBe(true);
    expect(res.goldEarned).toBe(80);
    expect(useGameStore.getState().gold).toBe(180);
    expect(useGameStore.getState().collection).toHaveLength(0);
    expect(useGameStore.getState().discoveredSpecialIds).toEqual([sLow.templateId!]);
  });

  it('triggers A/B/C/D secondary special roll at exact pS rate and reveals safely in UI with 新 badge & special filter', async () => {
    const specials = createSampleSpecials();
    const aSpecial = specials[3]!;
    // Base green Lv1: S=0.0015, F=0.0015, A=0.01 (acc S+F+A = 0.013)
    // First rng() = 0.005 -> lands in A; second rng() = 0.001 < pS(0.0015) -> hits A special!
    let step = 0;
    const seq = [0.005, 0.001, 0.2, 0.2, 0.2, 0.2, 0.2];
    const rng = () => seq[step++ % seq.length]!;

    const hitDraw = drawSingleCard({
      packTier: 'green',
      level: 1,
      pityCounter: 50,
      specialCards: specials,
      discoveredSpecialIds: ['s-old-2'],
      rng,
    });
    expect(hitDraw.card.rarity).toBe('A');
    expect(hitDraw.card.isCelebrity).toBe(true);
    expect(hitDraw.card.templateId).toBe('a-special-1');
    expect(hitDraw.isNewSpecial).toBe(true);
    // Drawing an A special does NOT reset pityNewSCounter (only undiscovered S resets it!)
    expect(hitDraw.nextPityNewSCounter).toBe(51);
    expect(hitDraw.nextSpecialDupStreak).toBe(0);

    // When second rng() >= pS, A lands as ordinary person
    let step2 = 0;
    const seq2 = [0.005, 0.5, 0.2, 0.3, 0.4, 0.5, 0.6];
    const missDraw = drawSingleCard({
      packTier: 'green',
      level: 1,
      pityCounter: 50,
      specialCards: specials,
      rng: () => seq2[step2++ % seq2.length]!,
    });
    expect(missDraw.card.rarity).toBe('A');
    expect(missDraw.card.isCelebrity).toBe(false);

    // UI flow check for A-tier custom special card in Sequential + Summary + ProfileView
    const aHuman = specialCardToHumanCard(aSpecial, {
      serialNumber: '000000000077',
      uid: 'ui-a-special',
    });
    useGameStore.getState().setSpecialLibrary(buildSpecialLibraryIndex(specials));
    useGameStore.setState({
      hydrated: true,
      packInventory: { white: 1, green: 0, blue: 0, purple: 0, gold: 0, orange: 0, prismatic: 0 },
      collection: [],
      discoveredSpecialIds: [],
    });

    const spy = vi.spyOn(await import('../engine/gacha'), 'openPackTenPull');
    spy.mockReturnValue({
      cards: [
        { ...aHuman },
        ...Array.from({ length: 9 }, (_, i) => ({
          ...aHuman,
          uid: `ord-filler-${i}`,
          isCelebrity: false,
          templateId: undefined,
          rarity: 'D' as const,
          name: `路人${i}`,
          goldValue: 2,
          xpValue: 2,
        })),
      ],
      nextPityCounter: 10,
      nextPityNewSCounter: 10,
      nextSpecialDupStreak: 0,
      totalXp: 5,
      totalGold: aHuman.goldValue + 18,
      pityTriggeredCount: 0,
    });

    render(<App />);
    act(() => {
      useGameStore.getState().openPack('white');
    });

    // A special card does NOT open S/F overlay and does show 新 badge in sequential stage
    expect(screen.queryByTestId('legendary-reveal-overlay')).not.toBeInTheDocument();
    expect(screen.getByTestId('tenpull-sequential-stage')).toBeInTheDocument();
    expect(screen.getByTestId('sequential-new-badge')).toHaveTextContent('新');

    for (let i = 0; i < 10; i += 1) {
      if (screen.queryByTestId('tenpull-sequential-stage')) {
        fireEvent.click(screen.getByTestId('tenpull-sequential-stage'));
      }
    }
    expect(screen.getByTestId('tenpull-summary-grid')).toBeInTheDocument();
    expect(screen.getAllByTestId('card-new-badge')).toHaveLength(1);

    // Pure D/A pack without S/F sells directly in 1 click without S/F confirmation modal
    fireEvent.click(screen.getByTestId('sell-all-btn'));
    expect(screen.queryByTestId('sell-all-special-confirm-dialog')).not.toBeInTheDocument();

    // Also verify A special shows in ProfileView under "特殊" filter when retained
    act(() => {
      useGameStore.setState({
        collection: [{ ...aHuman, uid: 'kept-a-special' }],
        activePull: null,
      });
    });
    fireEvent.click(screen.getByTestId('nav-tab-profile'));
    fireEvent.click(screen.getByTestId('filter-special'));
    expect(screen.getByTestId('collection-grid').children).toHaveLength(1);
    expect(within(screen.getByTestId('collection-grid')).getByText('定制超人')).toBeInTheDocument();
  });

  it('upgrades 1000-pull pity to guarantee an undiscovered S card and enforces 4~10 anti-dup streak across specials', () => {
    const specials = createSampleSpecials();

    // 1) Duplicate S card increments pityNewSCounter & specialDupStreak (does NOT reset pityNewSCounter!)
    const dupS = drawSingleCard({
      packTier: 'prismatic',
      level: 100,
      pityCounter: 500,
      specialDupStreak: 1,
      discoveredSpecialIds: ['s-old-2'],
      specialCards: [specials[1]!], // only s-old-2 in S pool
      rng: () => 0.001, // hits S
    });
    expect(dupS.card.rarity).toBe('S');
    expect(dupS.isNewSpecial).toBe(false);
    expect(dupS.nextPityNewSCounter).toBe(501);
    expect(dupS.nextSpecialDupStreak).toBe(2);

    // 2) 1000th pull guarantees UNDISCOVERED S card (`s-new-1`) and resets both counters to 0
    const hardPityDraw = drawSingleCard({
      packTier: 'white',
      level: 1,
      pityCounter: HARD_PITY_LIMIT - 1,
      specialDupStreak: 6,
      discoveredSpecialIds: ['s-old-2'],
      specialCards: specials,
      rng: () => 0.9999,
    });
    expect(hardPityDraw.triggeredPity).toBe(true);
    expect(hardPityDraw.card.rarity).toBe('S');
    expect(hardPityDraw.card.templateId).toBe('s-new-1');
    expect(hardPityDraw.nextPityNewSCounter).toBe(0);
    expect(hardPityDraw.nextSpecialDupStreak).toBe(0);

    // 3) If all S cards are already collected, 1000-pull pity safely falls back without error
    const allCollectedFallback = drawSingleCard({
      packTier: 'white',
      level: 1,
      pityCounter: HARD_PITY_LIMIT - 1,
      discoveredSpecialIds: ['s-new-1', 's-old-2'],
      specialCards: specials,
    });
    expect(allCollectedFallback.triggeredPity).toBe(true);
    expect(allCollectedFallback.card.rarity).toBe('S');
    expect(allCollectedFallback.nextPityNewSCounter).toBe(0);

    // 4) Anti-dup streak: at attempt = 10 (specialDupStreak = 9), forces 100% undiscovered card
    const manyDiscoveredS: SpecialCardRuntime[] = [
      specials[0]!,
      ...Array.from({ length: 19 }, (_, idx) => ({
        ...specials[1]!,
        id: `s-dup-${idx}`,
      })),
    ];
    const discoveredIds = manyDiscoveredS.slice(1).map((c) => c.id);
    const forcedAntiDup = drawSingleCard({
      packTier: 'prismatic',
      level: 100,
      pityCounter: 10,
      specialDupStreak: 9, // attempt = 10 -> 100% forced undiscovered
      discoveredSpecialIds: discoveredIds,
      specialCards: manyDiscoveredS,
      rng: () => 0.001, // hits S
    });
    expect(forcedAntiDup.card.templateId).toBe('s-new-1');
    expect(forcedAntiDup.isNewSpecial).toBe(true);
    expect(forcedAntiDup.nextSpecialDupStreak).toBe(0);

    // 5) Anti-dup curve at attempt = 4 (streak = 3): ~20% vs 5% natural ratio
    const rng = makeSeededRng(424242);
    let hitsNew = 0;
    const trials = 1000;
    for (let i = 0; i < trials; i += 1) {
      const res = drawSingleCard({
        packTier: 'prismatic',
        level: 100,
        pityCounter: 10,
        specialDupStreak: 3, // attempt 4 -> 20% curve > 5% natural
        discoveredSpecialIds: discoveredIds,
        specialCards: manyDiscoveredS,
        rng: () => (i % 10 === 0 ? 0.001 : rng()),
      });
      // Test specifically when S lands via seeded stream where roll < 0.01:
      void res;
    }
    // Directly test 1000 S-guaranteed draws at attempt = 4 with tiny natural ratio (1/20 = 5%)
    for (let i = 0; i < trials; i += 1) {
      let stepCall = 0;
      const res = drawSingleCard({
        packTier: 'prismatic',
        level: 100,
        pityCounter: 10,
        specialDupStreak: 3, // attempt 4 -> 20%
        discoveredSpecialIds: discoveredIds,
        specialCards: manyDiscoveredS,
        rng: () => {
          stepCall += 1;
          return stepCall === 1 ? 0.001 : rng(); // call 1 rolls rarity S (<0.01), call 2+ runs anti-dup
        },
      });
      if (res.isNewSpecial) hitsNew += 1;
    }
    expect(hitsNew / trials).toBeGreaterThan(0.15);
    expect(hitsNew / trials).toBeLessThan(0.26);

    // 6) In-pack deduplication within one 10-pull
    const tenPull = openPackTenPull({
      packTier: 'prismatic',
      level: 100,
      pityCounter: 999,
      specialCards: [specials[0]!, specials[2]!],
      discoveredSpecialIds: [],
    });
    expect(tenPull.pityTriggeredCount).toBe(1);
    expect(tenPull.cards[0]!.templateId).toBe('s-new-1');
  });

  it('shows S+F breakdown confirmation dialog when selling all in summary with both S and F cards', async () => {
    const specials = createSampleSpecials();
    const sCard = specialCardToHumanCard(specials[0]!, { serialNumber: '000000000011', uid: 'sum-s-1' }); // 47G
    const fCard = specialCardToHumanCard(specials[2]!, { serialNumber: '000000000012', uid: 'sum-f-1' }); // 0G

    useGameStore.setState({
      hydrated: true,
      gold: 10,
      collection: [sCard, fCard],
      discoveredSpecialIds: [specials[0]!.id, specials[2]!.id],
      activePull: {
        tier: 'white',
        cards: [sCard, fCard],
        activeIndex: 1,
        inSummary: true,
        soldUids: [],
        settledXp: true,
        gainedXp: 920,
        rewardedPacks: [],
        newLevel: 1,
        levelsGained: 0,
        milestoneCount: 0,
      },
    });

    render(<App />);
    fireEvent.click(screen.getByTestId('sell-all-btn'));
    const confirmDialog = screen.getByTestId('sell-all-special-confirm-dialog');
    expect(confirmDialog).toHaveTextContent('本次出售包含 1 张神卡 / 1 张区卡，共可获得 80G，确认出售吗？');

    fireEvent.click(screen.getByTestId('sell-all-special-confirm-btn'));
    expect(useGameStore.getState().gold).toBe(90);
    expect(useGameStore.getState().collection).toHaveLength(0);
    // Selling S & F never reduces permanent discovery record
    expect(useGameStore.getState().discoveredSpecialIds).toEqual([specials[0]!.id, specials[2]!.id]);
  });
});
