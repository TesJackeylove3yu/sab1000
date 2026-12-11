import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import * as synthesisEngine from '../engine/synthesis';
import { resetMemoryFallbackStorage } from '../services/authService';
import { buildSpecialLibraryIndex, specialCardToHumanCard } from '../services/specialLoader';
import { useGameStore } from '../store/useGameStore';
import { SpecialCardRuntime } from '../types/specialCard';

function makeSpecials(): SpecialCardRuntime[] {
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
      id: 's-low',
      rarity: 'S',
      name: '低分神一',
      originalName: 'S Low',
      gender: '男',
      era: '古代',
      civilization: '中国',
      occupation: '学者',
      shortBio: '67 分基准神卡',
      domainName: '物理学',
      domainRank: 9,
      birthYear: 1643,
      deathYear: 1727,
      stats: { ...baseStats },
      talents: [{ name: '格物', grade: 'S' }],
      totalScore: 67,
      customXp: 600,
      drawable: true,
      addedVersion: '1.4.0',
    },
    {
      id: 's-high',
      rarity: 'S',
      name: '满分神二',
      originalName: 'S High',
      gender: '女',
      era: '现代',
      civilization: '英国',
      occupation: '科学家',
      shortBio: '100 分顶配神卡',
      domainName: '化学',
      domainRank: 1,
      birthYear: 1867,
      deathYear: 1934,
      stats: { ...baseStats },
      talents: [{ name: '发现', grade: 'S' }],
      totalScore: 100,
      customXp: 600,
      drawable: true,
      addedVersion: '1.4.0',
    },
    {
      id: 's-target-new',
      rarity: 'S',
      name: '合成新神',
      originalName: 'Synth New S',
      gender: '男',
      era: '近代',
      civilization: '德国',
      occupation: '数学家',
      shortBio: '等待通过合成解锁',
      domainName: '数学',
      domainRank: 2,
      birthYear: 1777,
      deathYear: 1855,
      stats: { ...baseStats },
      talents: [{ name: '数论', grade: 'S' }],
      totalScore: 98,
      customXp: 600,
      drawable: true,
      addedVersion: '1.4.0',
    },
    {
      id: 'f-low',
      rarity: 'F',
      name: '零分区一',
      originalName: 'F Low',
      gender: '男',
      era: '上古',
      civilization: '乌尔城邦',
      occupation: '商人',
      shortBio: '0 分区卡',
      birthYear: -1780,
      deathYear: -1725,
      stats: { physique: 10, intellect: 10, appearance: 10, wealth: 10, fame: 10, luck: 10 },
      talents: [{ name: '差评', grade: 'F' }],
      totalScore: 0,
      customXp: 320,
      customGold: 0,
      drawable: true,
      addedVersion: '1.4.0',
    },
    {
      id: 'f-high',
      rarity: 'F',
      name: '高分区二',
      originalName: 'F High',
      gender: '男',
      era: '当代',
      civilization: '日本',
      occupation: '打工人',
      shortBio: '102 分顶配区卡',
      birthYear: 1995,
      deathYear: null,
      stats: { physique: 90, intellect: 95, appearance: 90, wealth: 90, fame: 95, luck: 95 },
      talents: [{ name: '整活', grade: 'F' }],
      totalScore: 102,
      customXp: 320,
      customGold: 0,
      drawable: true,
      addedVersion: '1.4.0',
    },
  ];
}

beforeEach(() => {
  resetMemoryFallbackStorage();
  useGameStore.getState().resetStore();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('V1.4 Phase 3: synthesis engine, calibration #4 normalized rate, store persistence & UI', () => {
  it('normalizes synthesis success rate over [67,100] for S and [0,102] for F, capped strictly at 80%', () => {
    const specials = makeSpecials();
    const sLow = specialCardToHumanCard(specials[0]!, { serialNumber: '000000000001', uid: 'sl1' });
    const sHigh = specialCardToHumanCard(specials[1]!, { serialNumber: '000000000002', uid: 'sh1' });
    const fLow = specialCardToHumanCard(specials[3]!, { serialNumber: '000000000003', uid: 'fl1' });
    const fHigh = specialCardToHumanCard(specials[4]!, { serialNumber: '000000000004', uid: 'fh1' });

    // S 卡 67 分严格贴近底线 20% / 40% / 60%
    expect(synthesisEngine.computeSynthesisSuccessRate([sLow, sLow])).toBeCloseTo(0.2, 6);
    expect(synthesisEngine.computeSynthesisSuccessRate([sLow, sLow, sLow])).toBeCloseTo(0.4, 6);
    expect(synthesisEngine.computeSynthesisSuccessRate([sLow, sLow, sLow, sLow])).toBeCloseTo(0.6, 6);

    // S 卡 100 分上限 +20%，4 张严守不超过 80%
    expect(synthesisEngine.computeSynthesisSuccessRate([sHigh, sHigh])).toBeCloseTo(0.4, 6);
    expect(synthesisEngine.computeSynthesisSuccessRate([sHigh, sHigh, sHigh])).toBeCloseTo(0.6, 6);
    expect(synthesisEngine.computeSynthesisSuccessRate([sHigh, sHigh, sHigh, sHigh])).toBeCloseTo(0.8, 6);

    // F 卡按 [0, 102] 归一化
    expect(synthesisEngine.computeSynthesisSuccessRate([fLow, fLow])).toBeCloseTo(0.2, 6);
    expect(synthesisEngine.computeSynthesisSuccessRate([fHigh, fHigh])).toBeCloseTo(0.4, 6);
    expect(synthesisEngine.computeSynthesisSuccessRate([fHigh, fHigh, fHigh, fHigh])).toBeCloseTo(0.8, 6);

    // 校验拦截锁定卡、混放 S/F、人数不足
    expect(synthesisEngine.validateSynthesisSelection([sLow]).valid).toBe(false);
    expect(synthesisEngine.validateSynthesisSelection([sLow, fLow]).valid).toBe(false);
    expect(synthesisEngine.validateSynthesisSelection([{ ...sLow, isLocked: true }, sHigh]).valid).toBe(false);
    expect(synthesisEngine.validateSynthesisSelection([sLow, sHigh]).valid).toBe(true);
  });

  it('produces undiscovered special card on success, falls back to D card when pool completed, charges floating cost <= 1500G with 0 refund on failure', () => {
    const specials = makeSpecials();
    const sLow = specialCardToHumanCard(specials[0]!, { serialNumber: '000000000001', uid: 'sl1' }); // totalScore 67
    const sHigh = specialCardToHumanCard(specials[1]!, { serialNumber: '000000000002', uid: 'sh1' }); // totalScore 100
    const fLow = specialCardToHumanCard(specials[3]!, { serialNumber: '000000000003', uid: 'fl1' }); // totalScore 0
    const fHigh = specialCardToHumanCard(specials[4]!, { serialNumber: '000000000004', uid: 'fh1' }); // totalScore 102

    // Cost scales monotonically with card count (2/3/4 -> ~250/500/1000) and totalScore, capped <= 1500
    expect(synthesisEngine.computeSynthesisCost([sLow])).toBe(0);
    const sCost2Low = synthesisEngine.computeSynthesisCost([sLow, sLow]);
    const sCost2Mid = synthesisEngine.computeSynthesisCost([sLow, sHigh]);
    const sCost2High = synthesisEngine.computeSynthesisCost([sHigh, sHigh]);
    expect(sCost2Low).toBe(100);
    expect(sCost2Mid).toBe(250);
    expect(sCost2High).toBe(400);
    expect(sCost2Low).toBeLessThan(sCost2Mid);
    expect(sCost2Mid).toBeLessThan(sCost2High);

    const sCost3Mid = synthesisEngine.computeSynthesisCost([sLow, sHigh, { ...sLow, totalScore: 83.5 }]);
    expect(sCost3Mid).toBeGreaterThanOrEqual(490);
    expect(sCost3Mid).toBeLessThanOrEqual(510);

    const sCost4High = synthesisEngine.computeSynthesisCost([sHigh, sHigh, sHigh, sHigh]);
    expect(sCost4High).toBe(1200);
    expect(sCost4High).toBeLessThanOrEqual(1500);

    const fCost4Low = synthesisEngine.computeSynthesisCost([fLow, fLow, fLow, fLow]);
    const fCost4High = synthesisEngine.computeSynthesisCost([fHigh, fHigh, fHigh, fHigh]);
    expect(fCost4Low).toBe(800);
    expect(fCost4High).toBe(1200);
    const cappedHighCost = synthesisEngine.computeSynthesisCost([
      { ...sHigh, totalScore: 999 },
      { ...sHigh, totalScore: 999 },
      { ...sHigh, totalScore: 999 },
      { ...sHigh, totalScore: 999 },
    ]);
    expect(cappedHighCost).toBe(1200);
    expect(cappedHighCost).toBeLessThanOrEqual(synthesisEngine.SYNTHESIS_MAX_COST);

    // Insufficient player gold blocks synthesis cleanly
    const poorRes = synthesisEngine.executeSynthesis({
      selectedCards: [sLow, sHigh],
      playerGold: 249,
      specialCards: specials,
      discoveredSpecialIds: ['s-low', 's-high'],
      rng: () => 0.05,
    });
    expect(poorRes).toEqual({ ok: false, error: '金币不足，还差 1 G' });

    // Success -> undiscovered S card (`s-target-new`) and charges costGold
    const successRes = synthesisEngine.executeSynthesis({
      selectedCards: [sLow, sHigh],
      playerGold: 500,
      specialCards: specials,
      discoveredSpecialIds: ['s-low', 's-high'],
      rng: () => 0.05,
    });
    expect(successRes.ok).toBe(true);
    if (successRes.ok && successRes.succeeded) {
      expect(successRes.costGold).toBe(250);
      expect(successRes.rewardedType).toBe('new-special');
      expect(successRes.resultCard.templateId).toBe('s-target-new');
      expect(successRes.resultCard.isNew).toBe(true);
    }

    // All S cards already discovered -> fallback ordinary D card
    const fallbackRes = synthesisEngine.executeSynthesis({
      selectedCards: [sLow, sHigh],
      specialCards: specials,
      discoveredSpecialIds: ['s-low', 's-high', 's-target-new'],
      rng: () => 0.05,
    });
    expect(fallbackRes.ok).toBe(true);
    if (fallbackRes.ok && fallbackRes.succeeded) {
      expect(fallbackRes.rewardedType).toBe('completed-fallback-d');
      expect(fallbackRes.resultCard.rarity).toBe('D');
      expect(fallbackRes.resultCard.isCelebrity).toBe(false);
    }

    // Failure with S cards: charges 250G with NO gold refund
    const failSRes = synthesisEngine.executeSynthesis({
      selectedCards: [sLow, sHigh],
      playerGold: 500,
      specialCards: specials,
      discoveredSpecialIds: ['s-low', 's-high'],
      rng: () => 0.99,
    });
    expect(failSRes.ok).toBe(true);
    if (failSRes.ok && !failSRes.succeeded) {
      expect(failSRes.costGold).toBe(250);
      expect('refundGold' in failSRes).toBe(false);
    }

    // Failure with F cards: charges 100G with NO gold refund
    const fLow2 = { ...fLow, uid: 'fl2' };
    const failFRes = synthesisEngine.executeSynthesis({
      selectedCards: [fLow, fLow2],
      playerGold: 500,
      specialCards: specials,
      discoveredSpecialIds: ['f-low'],
      rng: () => 0.99,
    });
    expect(failFRes.ok).toBe(true);
    if (failFRes.ok && !failFRes.succeeded) {
      expect(failFRes.costGold).toBe(100);
    }
  });

  it('renders 4th tab 合成 cleanly with live fee, duplicate score grouping, claim overlay & failure dialog', async () => {
    const specials = makeSpecials();
    const s1 = {
      ...specialCardToHumanCard(specials[0]!, { serialNumber: '000000000011', uid: 'u-s1' }),
      obtainedAt: 1000,
    };
    const sHighDupA = {
      ...specialCardToHumanCard(specials[1]!, { serialNumber: '000000000015', uid: 'u-sh-1' }),
      obtainedAt: 500,
    };
    const sHighDupB = {
      ...specialCardToHumanCard(specials[1]!, { serialNumber: '000000000016', uid: 'u-sh-2' }),
      obtainedAt: 3000,
    };
    const sLocked = {
      ...specialCardToHumanCard(specials[0]!, { serialNumber: '000000000013', uid: 'u-s-locked' }),
      isLocked: true,
      obtainedAt: 2000,
    };
    const f1 = specialCardToHumanCard(specials[3]!, { serialNumber: '000000000014', uid: 'u-f1' });

    const libIndex = buildSpecialLibraryIndex(specials);
    useGameStore.getState().setSpecialLibrary(libIndex);
    useGameStore.setState({
      hydrated: true,
      gold: 1000,
      collection: [s1, sHighDupA, sLocked, f1, sHighDupB],
      discoveredSpecialIds: ['s-low', 's-high', 'f-low'],
    });

    render(<App />);
    fireEvent.click(screen.getByTestId('nav-tab-synthesis'));
    const synthesisView = screen.getByTestId('synthesis-view');
    expect(synthesisView).toBeInTheDocument();

    // 标题改为「合成」且神/区数量紧贴其右侧，不含解释性小字
    const heading = within(synthesisView).getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('合成');
    expect(heading.textContent?.trim()).toBe('合成');
    expect(synthesisView.textContent).not.toContain('人物合成');
    expect(synthesisView.textContent).not.toContain('投入 2~4 张同档');
    expect(heading.parentElement?.textContent).toContain('神 4');
    expect(heading.parentElement?.textContent).toContain('区 1');

    // 严禁在合成页展示任何概率/百分比字符
    expect(synthesisView.textContent).not.toMatch(/%|概率|保底|出率/);
    expect(screen.getByTestId('synthesis-submit-btn')).toBeDisabled();
    expect(screen.getByTestId('synthesis-submit-btn')).toHaveTextContent('开始合成');

    // 已锁定卡牌覆有遮罩，点击不能放入槽位
    expect(screen.getByTestId('synthesis-locked-mask-u-s-locked')).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('synthesis-picker-card-u-s-locked')).getByTestId('human-card-S'));
    expect(screen.getByTestId('synthesis-submit-btn')).toBeDisabled();

    // 导航顺序应为：商店 | 开包 | 库存 | 合成，且 S 卡无动态光效 DOM
    const navButtons = Array.from(screen.getByTestId('bottom-nav').querySelectorAll('button'));
    expect(navButtons.map((b) => b.textContent?.trim())).toEqual(['商店', '开包', '库存', '合成']);
    expect(document.querySelector('.s-holo-sweep, .s-holo-sheen, .s-holo-sweep-grid')).toBeNull();

    // 重复筛选：按同卡聚合且从高分到低分排列（s-high 100分两组相连在前，s-low 67分含锁定组相连在后，非重复 f1 过滤）
    fireEvent.click(screen.getByTestId('synthesis-filter-dup'));
    const dupOrder = Array.from(
      screen.getByTestId('synthesis-card-grid').querySelectorAll('[data-testid^="synthesis-picker-card-"]'),
    ).map((el) => el.getAttribute('data-testid'));
    expect(dupOrder).toEqual([
      'synthesis-picker-card-u-sh-2',
      'synthesis-picker-card-u-sh-1',
      'synthesis-picker-card-u-s1',
      'synthesis-picker-card-u-s-locked',
    ]);
    expect(screen.queryByTestId('synthesis-picker-card-u-f1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('synthesis-filter-all'));
    expect(screen.queryByTestId('synthesis-picker-card-u-f1')).toBeInTheDocument();

    // 放入第 1 张 S 卡并验证右上角小 X 按钮可可靠撤回
    fireEvent.click(within(screen.getByTestId('synthesis-picker-card-u-s1')).getByTestId('human-card-S'));
    expect(screen.getByTestId('synthesis-slot-remove-0')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('synthesis-slot-remove-0'));
    expect(screen.queryByTestId('synthesis-slot-remove-0')).not.toBeInTheDocument();

    // 验证 HTML5 拖拽到槽位区可放入卡片
    const s1CardEl = screen.getByTestId('synthesis-picker-card-u-s1');
    const slotsSection = screen.getByTestId('synthesis-slots-section');
    const mockDataTransfer = {
      data: {} as Record<string, string>,
      effectAllowed: 'none',
      dropEffect: 'none',
      types: ['text/plain'],
      setData(k: string, v: string) {
        this.data[k] = v;
      },
      getData(k: string) {
        return this.data[k] ?? '';
      },
    };
    fireEvent.dragStart(s1CardEl, { dataTransfer: mockDataTransfer });
    fireEvent.dragOver(slotsSection, { dataTransfer: mockDataTransfer });
    fireEvent.drop(slotsSection, { dataTransfer: mockDataTransfer });
    expect(screen.getByTestId('synthesis-slot-remove-0')).toBeInTheDocument();

    // 锁定本次档位为 S，F 卡不可选
    expect(screen.getByTestId('synthesis-picker-card-u-f1')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(within(screen.getByTestId('synthesis-picker-card-u-f1')).getByTestId('human-card-F'));
    expect(screen.getByTestId('synthesis-submit-btn')).toBeDisabled();

    // 放入第 2 张高分 S 卡（验证移动端长按拖拽进槽位区） -> 按钮实时显示「开始合成 250G」
    slotsSection.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 400,
        bottom: 240,
        width: 400,
        height: 240,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const s2CardEl = screen.getByTestId('synthesis-picker-card-u-sh-1');
    fireEvent.touchStart(s2CardEl, { touches: [{ clientX: 120, clientY: 500 }] });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 175));
    });
    expect(screen.getByTestId('synthesis-drag-ghost')).toBeInTheDocument();
    fireEvent.touchMove(window, { touches: [{ clientX: 150, clientY: 120 }] });
    fireEvent.touchEnd(window, { changedTouches: [{ clientX: 150, clientY: 120 }] });
    expect(screen.getByTestId('synthesis-slot-remove-1')).toBeInTheDocument();
    expect(screen.getByTestId('synthesis-submit-btn')).not.toBeDisabled();
    expect(screen.getByTestId('synthesis-submit-btn')).toHaveTextContent('开始合成 250G');

    // 金币不足时拦截提示，不消耗卡牌与金币
    act(() => {
      useGameStore.setState({ gold: 100 });
    });
    fireEvent.click(screen.getByTestId('synthesis-submit-btn'));
    expect(screen.getByTestId('synthesis-notice')).toHaveTextContent('金币不足，还差 150 G');
    expect(useGameStore.getState().gold).toBe(100);
    expect(useGameStore.getState().collection.some((c) => c.uid === 'u-s1')).toBe(true);

    // 补足金币后验证成功分支：扣除 250G，出现专属领取页并含「新」标
    act(() => {
      useGameStore.setState({ gold: 1000 });
    });
    const synthSpy = vi.spyOn(synthesisEngine, 'executeSynthesis');
    const newSCard = {
      ...specialCardToHumanCard(specials[2]!, { serialNumber: '000000000099', uid: 'u-synth-new' }),
      isNew: true,
    };
    synthSpy.mockReturnValueOnce({
      ok: true,
      succeeded: true,
      rarity: 'S',
      consumedUids: ['u-s1', 'u-sh-1'],
      costGold: 250,
      resultCard: newSCard,
      rewardedType: 'new-special',
    });

    fireEvent.click(screen.getByTestId('synthesis-submit-btn'));
    expect(screen.getByTestId('synthesis-claim-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('synthesis-new-badge')).toHaveTextContent('新');
    expect(useGameStore.getState().gold).toBe(750);
    // 状态在点收下之前已经安全写入库存与图鉴
    expect(useGameStore.getState().collection.some((c) => c.uid === 'u-synth-new')).toBe(true);
    expect(useGameStore.getState().collection.some((c) => c.uid === 'u-s1')).toBe(false);
    expect(useGameStore.getState().discoveredSpecialIds).toContain('s-target-new');

    fireEvent.click(screen.getByTestId('synthesis-claim-btn'));
    expect(screen.queryByTestId('synthesis-claim-overlay')).not.toBeInTheDocument();

    // 再注入两张 S 卡测试失败分支：扣除手续费且不返还 G，弹窗显示「对不起，合成失败了喵」
    const s3 = specialCardToHumanCard(specials[0]!, { serialNumber: '000000000021', uid: 'u-s3' });
    const s4 = specialCardToHumanCard(specials[1]!, { serialNumber: '000000000022', uid: 'u-s4' });
    act(() => {
      useGameStore.setState((prev) => ({ collection: [s3, s4, ...prev.collection] }));
    });
    synthSpy.mockReturnValueOnce({
      ok: true,
      succeeded: false,
      rarity: 'S',
      consumedUids: ['u-s3', 'u-s4'],
      costGold: 250,
    });

    fireEvent.click(within(screen.getByTestId('synthesis-picker-card-u-s3')).getByTestId('human-card-S'));
    fireEvent.click(within(screen.getByTestId('synthesis-picker-card-u-s4')).getByTestId('human-card-S'));
    fireEvent.click(screen.getByTestId('synthesis-submit-btn'));

    const failDialog = screen.getByTestId('synthesis-fail-dialog');
    expect(failDialog).toHaveTextContent('对不起，合成失败了喵');
    expect(useGameStore.getState().gold).toBe(500);
    fireEvent.click(screen.getByTestId('synthesis-fail-confirm-btn'));
    expect(screen.queryByTestId('synthesis-fail-dialog')).not.toBeInTheDocument();
  });
});
