import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../editor/EditorApp';
import {
  applyPortraitFilterToPixels,
  computePortraitDrawRect,
} from '../editor/portraitFilters';
import {
  createEmptyCelebrityTemplate,
  normalizeCelebrityTemplate,
  slugifyCelebrityId,
  validateCelebrityLibrary,
} from '../services/celebritySchema';
import { CelebrityTemplate } from '../types/card';

function createSampleLibrary(): CelebrityTemplate[] {
  return [
    {
      id: 'isaac-newton',
      rarity: 'S',
      name: '艾萨克·牛顿',
      originalName: 'Isaac Newton',
      gender: '男',
      era: '近代',
      civilization: '英国',
      occupation: '物理学家',
      shortBio: '用微积分与万有引力重写宇宙法则的人',
      domainName: '物理学',
      domainRank: 1,
      birthDate: '1643年1月',
      deathDate: '1727年3月',
      ageDisplay: '44岁',
      remainingLifespan: '剩余40年',
      stats: { physique: 68, intellect: 100, appearance: 64, wealth: 78, fame: 100, luck: 74 },
      talents: [
        { name: '万有引力', grade: 'S' },
        { name: '微积分奠基', grade: 'S' },
      ],
      totalScore: 99,
      customXp: 600,
    },
    {
      id: 'ea-nasir',
      rarity: 'F',
      name: '埃阿·纳西尔',
      originalName: 'Ea-nasir',
      gender: '男',
      era: '上古',
      civilization: '乌尔城邦',
      occupation: '铜锭商人',
      shortBio: '人类史上首位被泥板差评千年的奸商',
      birthDate: '公元前1780年',
      deathDate: '公元前1725年',
      ageDisplay: '40岁',
      stats: { physique: 46, intellect: 54, appearance: 38, wealth: 62, fame: 82, luck: 41 },
      talents: [{ name: '以次充好', grade: 'F' }],
      totalScore: 14,
      customGold: 0,
    },
  ];
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  cleanup();
});

describe('celebritySchema strict JSON Schema validation', () => {
  it('validates valid templates including deceased entries with optional remainingLifespan omitted', () => {
    const library = createSampleLibrary();
    const res = validateCelebrityLibrary(library);
    expect(res.valid).toBe(true);
    expect(res.issues).toEqual([]);
  });

  it('rejects duplicate ids, invalid id patterns, over-long shortBio, out-of-range stats, and extra keys', () => {
    const base = createSampleLibrary();
    const invalidSecond: Record<string, unknown> = {
      ...base[1]!,
      id: 'isaac-newton', // duplicate
      shortBio: 'x'.repeat(49),
      stats: { ...base[1]!.stats, luck: 151 },
      extraUnknownProp: true,
    };

    const res = validateCelebrityLibrary([base[0], invalidSecond]);
    expect(res.valid).toBe(false);
    const fields = new Set(res.issues.map((i) => i.field));
    expect(fields.has('id')).toBe(true);
    expect(fields.has('shortBio')).toBe(true);
    expect(fields.has('stats.luck')).toBe(true);
    expect(fields.has('extraUnknownProp')).toBe(true);

    const badPattern = validateCelebrityLibrary([{ ...base[0]!, id: 'Bad_ID!' }]);
    expect(badPattern.valid).toBe(false);
    expect(badPattern.issues.some((i) => i.field === 'id')).toBe(true);
  });

  it('normalizes living/deceased lifespan fields cleanly and slugifies ids', () => {
    expect(slugifyCelebrityId('Marie Skłodowska-Curie')).toBe('marie-sklodowska-curie');
    const draft = createEmptyCelebrityTemplate('F', new Set(['new-fool-1']));
    expect(draft.id).toBe('new-fool-2');

    const livingNormalized = normalizeCelebrityTemplate({
      ...draft,
      deathDate: null,
      remainingLifespan: '剩余10年',
    });
    expect(livingNormalized.deathDate).toBeNull();
    expect('remainingLifespan' in livingNormalized).toBe(false);

    const deceasedNoRemaining = normalizeCelebrityTemplate({
      ...draft,
      deathDate: '1940年1月',
      remainingLifespan: '   ',
    });
    expect(deceasedNoRemaining.deathDate).toBe('1940年1月');
    expect('remainingLifespan' in deceasedNoRemaining).toBe(false);
  });
});

describe('portraitFilters pixel & 3:4 crop math', () => {
  it('applies high-contrast, woodcut, and invert transforms while preserving alpha', () => {
    const raw = new Uint8ClampedArray([
      20, 20, 20, 255,
      235, 235, 235, 180,
    ]);

    const highContrast = new Uint8ClampedArray(raw);
    applyPortraitFilterToPixels(highContrast, 2, 1, {
      mode: 'high-contrast',
      contrast: 1.8,
      threshold: 128,
      invert: false,
    });
    expect(highContrast[0]).toBeLessThan(30);
    expect(highContrast[4]).toBeGreaterThan(220);
    expect(highContrast[7]).toBe(180);

    const woodcutInverted = new Uint8ClampedArray(raw);
    applyPortraitFilterToPixels(woodcutInverted, 2, 1, {
      mode: 'woodcut',
      contrast: 1.5,
      threshold: 128,
      invert: true,
    });
    // 反色后原本暗部变亮白，原本亮部变深黑，且 RGB 三通道一致
    expect(woodcutInverted[0]).toBeGreaterThan(200);
    expect(woodcutInverted[0]).toBe(woodcutInverted[1]);
    expect(woodcutInverted[4]).toBeLessThan(40);
    expect(woodcutInverted[7]).toBe(180);
  });

  it('computes 3:4 cover draw rect with zoom and offsets', () => {
    const rect = computePortraitDrawRect(1200, 800, 600, 800, {
      offsetX: 15,
      offsetY: -10,
      zoom: 1,
    });
    // 1200x800 cover 600x800 -> scale 1.0 (drawW=1200, drawH=800), centered at x=-300
    expect(rect.drawW).toBe(1200);
    expect(rect.drawH).toBe(800);
    expect(rect.drawX).toBe(-285);
    expect(rect.drawY).toBe(-10);
  });
});

describe('EditorApp integration with HumanCardView, RadarZoomModal, schema validation, and save', () => {
  it('loads state, previews S/F cards 1:1, opens radar zoom, validates bio length, and saves to API', async () => {
    let serverTemplates = createSampleLibrary();
    const putPayloads: unknown[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/editor/state')) {
        return new Response(
          JSON.stringify({
            templates: serverTemplates,
            portraits: [{ id: 'isaac-newton', url: 'assets/celebrities/isaac-newton.webp', size: 1234, updatedAt: 100 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/editor/celebrities' && init?.method === 'PUT') {
        const parsed = JSON.parse(String(init.body)) as { templates: CelebrityTemplate[] };
        putPayloads.push(parsed);
        serverTemplates = parsed.templates;
        return new Response(
          JSON.stringify({
            ok: true,
            templates: serverTemplates,
            portraits: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<EditorApp />);

    // 1. 等待加载完成，右侧展示首张 S 卡实时预览
    await waitFor(() => {
      expect(screen.getByTestId('editor-live-card-preview')).toBeInTheDocument();
    });
    const previewContainer = screen.getByTestId('editor-live-card-preview');
    expect(within(previewContainer).getByTestId('human-card-S')).toBeInTheDocument();
    expect(within(previewContainer).getByText('#1')).toBeInTheDocument();

    // 2. 点击六维图打开 RadarZoomModal
    fireEvent.click(within(previewContainer).getByTestId('radar-chart-trigger'));
    expect(screen.getByTestId('radar-zoom-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('radar-zoom-backdrop'));
    await waitFor(() => {
      expect(screen.queryByTestId('radar-zoom-panel')).not.toBeInTheDocument();
    });

    // 3. 切换到 F 卡，验证暗黑反色卡面
    fireEvent.click(screen.getByTestId('sidebar-card-ea-nasir'));
    expect(within(previewContainer).getByTestId('human-card-F')).toBeInTheDocument();
    expect(within(previewContainer).getByTestId('human-card-F').querySelector('.card-paper-dark')).toBeInTheDocument();

    // 4. 输入超过 48 字的简介，验证实时 Schema 校验拦截保存
    const bioInput = screen.getByTestId('input-shortBio');
    fireEvent.change(bioInput, { target: { value: '超'.repeat(50) } });
    expect(screen.getByTestId('form-issues-banner')).toBeInTheDocument();
    expect(screen.getByTestId('save-library-btn')).toBeDisabled();

    // 修正简介并新建一张 F 卡（留空 remainingLifespan 应允许保存）
    fireEvent.change(bioInput, { target: { value: '被千年泥板差评记住的商人' } });
    expect(screen.getByTestId('save-library-btn')).not.toBeDisabled();

    fireEvent.click(screen.getByTestId('create-f-card-btn'));
    const remInput = screen.getByTestId('input-remainingLifespan');
    fireEvent.change(remInput, { target: { value: '' } });

    // 5. 触发单卡揭晓演出按钮，确认 LegendaryRevealOverlay 挂载
    fireEvent.click(screen.getByTestId('preview-reveal-btn'));
    expect(screen.getByTestId('legendary-reveal-overlay')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('skip-legendary-btn'));
    fireEvent.click(screen.getByTestId('legendary-continue-btn'));

    // 6. 保存卡池并校验服务端收到的规范化数据
    fireEvent.click(screen.getByTestId('save-library-btn'));
    await waitFor(() => {
      expect(putPayloads).toHaveLength(1);
    });
    const saved = putPayloads[0] as { templates: CelebrityTemplate[] };
    expect(saved.templates).toHaveLength(3);
    const createdF = saved.templates[2]!;
    expect(createdF.rarity).toBe('F');
    expect('remainingLifespan' in createdF).toBe(false);
  });
});
