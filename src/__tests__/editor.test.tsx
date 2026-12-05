import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HumanCardView } from '../components/card/HumanCardView';
import { extractImageFileFromClipboardData } from '../editor/clipboardImage';
import { EditorApp } from '../editor/EditorApp';
import {
  applyPortraitFilterToPixels,
  computePortraitDrawRect,
  estimateDataUrlBytes,
  exportCanvasAsWebpDataUrl,
} from '../editor/portraitFilters';
import { resetMemoryFallbackStorage } from '../services/authService';
import {
  resolveCardPortraitUrl,
  resolvePublicUrl,
  syncCardsWithCelebrityLibrary,
  templateToHumanCard,
} from '../services/celebrityLoader';
import {
  buildCelebritySuggestionFromEncyclopedia,
  normalizeLookupSuggestion,
  parseWikidataTime,
} from '../services/celebrityLookup';
import {
  createEmptyCelebrityTemplate,
  normalizeCelebrityTemplate,
  slugifyCelebrityId,
  validateCelebrityLibrary,
  validateCelebrityTemplateStrict,
} from '../services/celebritySchema';
import { useGameStore } from '../store/useGameStore';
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
  }, 15000);

  it('supports one-click save & GitHub publish (first-time setup, auto-push, and live deploy polling)', async () => {
    let remoteUrl: string | null = null;
    let deployPollCount = 0;
    const calls: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push(`${init?.method ?? 'GET'} ${url}`);

      if (url.startsWith('/api/editor/state')) {
        return new Response(
          JSON.stringify({ templates: createSampleLibrary(), portraits: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/editor/celebrities' && init?.method === 'PUT') {
        const parsed = JSON.parse(String(init.body)) as { templates: CelebrityTemplate[] };
        return new Response(
          JSON.stringify({ ok: true, templates: parsed.templates, portraits: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/editor/git/status') {
        return new Response(
          JSON.stringify({
            hasGit: true,
            branch: 'main',
            remoteUrl,
            hasUpstream: Boolean(remoteUrl),
            aheadCount: 0,
            userName: null,
            userEmail: null,
            pendingCardFiles: [],
            otherDirtyCount: 0,
            repoUrl: remoteUrl ? 'https://github.com/demo/cards' : null,
            actionsUrl: remoteUrl ? 'https://github.com/demo/cards/actions' : null,
            pagesUrl: remoteUrl ? 'https://demo.github.io/cards/' : null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/editor/git/setup' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { remoteUrl?: string };
        remoteUrl = body.remoteUrl ?? null;
        return new Response(
          JSON.stringify({
            ok: true,
            status: {
              hasGit: true,
              branch: 'main',
              remoteUrl,
              hasUpstream: false,
              aheadCount: 0,
              userName: null,
              userEmail: null,
              pendingCardFiles: [' M public/data/celebrities.json'],
              otherDirtyCount: 0,
              repoUrl: 'https://github.com/demo/cards',
              actionsUrl: 'https://github.com/demo/cards/actions',
              pagesUrl: 'https://demo.github.io/cards/',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/editor/git/publish' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            ok: true,
            committed: true,
            commitHash: 'abc1234',
            headSha: 'abc1234000000000000000000000000000000000',
            pushed: true,
            upToDate: false,
            message: '已提交并成功推送到 main 分支，正在等待 GitHub Pages 构建部署...',
            status: {
              hasGit: true,
              branch: 'main',
              remoteUrl,
              hasUpstream: true,
              aheadCount: 0,
              userName: 'Card Editor',
              userEmail: 'editor@local',
              pendingCardFiles: [],
              otherDirtyCount: 0,
              repoUrl: 'https://github.com/demo/cards',
              actionsUrl: 'https://github.com/demo/cards/actions',
              pagesUrl: 'https://demo.github.io/cards/',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/editor/git/deploy-status')) {
        deployPollCount += 1;
        if (deployPollCount === 1) {
          return new Response(
            JSON.stringify({
              ok: true,
              state: 'in_progress',
              branch: 'main',
              actionsUrl: 'https://github.com/demo/cards/actions',
              pagesUrl: 'https://demo.github.io/cards/',
              message: 'GitHub 正在安装依赖并构建网页（通常约 20~35 秒）...',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            state: 'success',
            conclusion: 'success',
            branch: 'main',
            htmlUrl: 'https://github.com/demo/cards/actions/runs/999',
            actionsUrl: 'https://github.com/demo/cards/actions',
            pagesUrl: 'https://demo.github.io/cards/',
            message: 'GitHub Pages 已部署上线！任意设备刷新或切回游戏网页即可同步最新卡池与立绘。',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<EditorApp />);

    await waitFor(() => {
      expect(screen.getByTestId('publish-github-btn')).not.toBeDisabled();
    });

    // 1. 首次无 remoteUrl：点击一键保存并推到 GitHub -> 先保存本地再提示一次绑定仓库
    fireEvent.click(screen.getByTestId('publish-github-btn'));
    await waitFor(
      () => {
        expect(screen.getByTestId('git-setup-panel')).toBeInTheDocument();
      },
      { timeout: 4000 },
    );
    expect(calls).toContain('PUT /api/editor/celebrities');

    fireEvent.change(screen.getByTestId('git-remote-url-input'), {
      target: { value: 'https://github.com/demo/cards.git' },
    });
    fireEvent.click(screen.getByTestId('git-bind-and-push-btn'));

    await waitFor(
      () => {
        expect(screen.getByTestId('git-publish-success')).toBeInTheDocument();
      },
      { timeout: 4000 },
    );
    expect(screen.getByText(/abc1234/)).toBeInTheDocument();

    // 轮询应在约 4.2 秒后进入 success（第 1 次 in_progress -> 第 2 次 success）
    await waitFor(
      () => {
        expect(screen.getByTestId('git-deploy-step-text')).toHaveTextContent('已部署上线');
      },
      { timeout: 7000 },
    );
    expect(deployPollCount).toBeGreaterThanOrEqual(2);

    // 关闭弹窗，再次点击：已有 remoteUrl -> 保存本地后直接自动推送，无需二次确认
    fireEvent.click(screen.getByLabelText('关闭发布弹窗'));
    await waitFor(
      () => {
        expect(screen.queryByTestId('git-publish-modal')).not.toBeInTheDocument();
      },
      { timeout: 4000 },
    );

    fireEvent.click(screen.getByTestId('publish-github-btn'));
    await waitFor(
      () => {
        expect(screen.getByTestId('git-publish-success')).toBeInTheDocument();
      },
      { timeout: 4000 },
    );
    expect(calls.filter((c) => c === 'POST /api/editor/git/publish')).toHaveLength(2);
  }, 15000);

  it('renders streamlined UI (卡牌编辑器, sidebar green .webp check, hidden sandbox/JSON) and supports Ctrl+V paste + web lookup', async () => {
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-pasted-portrait');
    URL.revokeObjectURL = vi.fn();

    try {

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/editor/state')) {
        return new Response(
          JSON.stringify({
            templates: createSampleLibrary(),
            portraits: [
              { id: 'isaac-newton', url: 'assets/celebrities/isaac-newton.webp', size: 1234, updatedAt: 100 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/editor/lookup-person' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { name: string; rarity: 'S' | 'F' };
        const suggestion = buildCelebritySuggestionFromEncyclopedia(
          {
            queryName: body.name,
            title: '诸葛亮',
            originalName: 'Zhuge Liang',
            gender: '男',
            birthTime: '+0181-01-01T00:00:00Z',
            deathTime: '+0234-08-23T00:00:00Z',
            citizenships: ['蜀汉'],
            occupations: ['政治家', '军事家'],
            description: '三国时期蜀汉丞相',
            extract: '鞠躬尽瘁，死而后已的蜀汉丞相',
          },
          body.rarity,
        );
        return new Response(
          JSON.stringify({
            ok: true,
            source: 'wikipedia',
            suggestion,
            summary: '三国时期蜀汉丞相',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    render(<EditorApp />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '卡牌编辑器' })).toBeInTheDocument();
    });

    // 1. 验证精简 UI 变更：无副标题/图标、侧边栏无 .webp 文字徽标但牛顿名字后有绿色对勾、右侧无试抽和JSON按钮
    expect(screen.queryByText(/实时读写/)).not.toBeInTheDocument();
    expect(screen.queryByText('已绑定 .webp')).not.toBeInTheDocument();
    expect(screen.queryByText('使用 SVG 底图')).not.toBeInTheDocument();
    expect(screen.getByTestId('webp-bound-check-isaac-newton')).toBeInTheDocument();
    expect(screen.queryByTestId('webp-bound-check-ea-nasir')).not.toBeInTheDocument();
    expect(screen.queryByTestId('open-sandbox-btn')).not.toBeInTheDocument();
    expect(screen.queryByText('查看输出 JSON')).not.toBeInTheDocument();
    expect(screen.queryByText(/点击右下角六维图可放大/)).not.toBeInTheDocument();

    // 2. 新建 S 卡，输入“诸葛亮”并点联网搜索自动填充，并验证撤销功能
    fireEvent.click(screen.getByTestId('create-s-card-btn'));
    const nameInput = screen.getByTestId('input-name');
    fireEvent.change(nameInput, { target: { value: '诸葛亮' } });
    fireEvent.click(screen.getByTestId('lookup-person-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('lookup-notice-banner')).toBeInTheDocument();
    });
    expect((screen.getByTestId('input-originalName') as HTMLInputElement).value).toBe('Zhuge Liang');
    expect((screen.getByTestId('input-id') as HTMLInputElement).value).toBe('zhuge-liang');
    expect(screen.getByTestId('undo-lookup-btn')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('undo-lookup-btn'));
    expect((screen.getByTestId('input-originalName') as HTMLInputElement).value).toBe('New Legend');

    // 3. 验证全局 Ctrl+V 粘贴图片自动弹出裁切窗口
    const fakeImgFile = new File([new Uint8Array([137, 80, 78, 71])], 'clip.png', {
      type: 'image/png',
    });
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
      clipboardData: DataTransfer;
    };
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => fakeImgFile }],
        files: [fakeImgFile],
      },
    });
    window.dispatchEvent(pasteEvent);

    await waitFor(() => {
      expect(screen.getByTestId('portrait-cropper-modal')).toBeInTheDocument();
    });
    } finally {
      cleanup();
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }
  }, 15000);
});

describe('celebrityLookup & clipboard helpers', () => {
  it('parses CE/BCE Wikidata dates, builds S/F suggestions within schema rules, and cleans AI output', () => {
    expect(parseWikidataTime('+0181-01-01T00:00:00Z', 11)?.formatted).toBe('181年1月');
    expect(parseWikidataTime('-0259-00-00T00:00:00Z', 9)?.formatted).toBe('公元前259年');

    const sCard = buildCelebritySuggestionFromEncyclopedia(
      {
        queryName: '诸葛亮',
        title: '诸葛亮',
        originalName: 'Zhuge Liang',
        gender: '男',
        birthTime: '+0181-01-01T00:00:00Z',
        deathTime: '+0234-08-23T00:00:00Z',
        citizenships: ['蜀汉'],
        occupations: ['政治家', '军事家'],
        description: '三国时期蜀汉丞相',
      },
      'S',
    );
    expect(sCard.era).toBe('三国');
    expect(sCard.shortBio.length).toBeLessThanOrEqual(48);
    expect(sCard.domainName).toBe('军事谋略');
    expect(sCard.talents.length).toBeGreaterThanOrEqual(1);

    const fCard = buildCelebritySuggestionFromEncyclopedia(
      {
        queryName: '测试反派',
        title: '测试反派',
        originalName: 'Test Villain',
        birthTime: '+1990-05-01T00:00:00Z',
        deathTime: null,
        occupations: ['投机客'],
      },
      'F',
      2026,
    );
    expect(fCard.deathDate).toBeNull();
    expect(fCard.ageDisplay).toBe('36岁');
    expect(fCard.remainingLifespan).toBeUndefined();

    const cleanedAi = normalizeLookupSuggestion(
      {
        shortBio: `“${'超'.repeat(60)}”`,
        stats: { physique: 999, intellect: -10 },
      },
      sCard,
      'S',
    );
    expect(cleanedAi.shortBio.length).toBeLessThanOrEqual(48);
    expect(cleanedAi.stats.physique).toBe(150);
    expect(cleanedAi.stats.intellect).toBe(0);
  });

  it('extracts image files from clipboard DataTransfer safely', () => {
    const imgFile = new File([new Uint8Array([1, 2, 3])], 'pic.png', { type: 'image/png' });
    const dt = {
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => imgFile }],
      files: [],
    } as unknown as DataTransfer;
    expect(extractImageFileFromClipboardData(dt)).toBe(imgFile);
    expect(extractImageFileFromClipboardData(null)).toBeNull();
  });
});

describe('inventory card sync & portrait cache-busting', () => {
  it('syncs existing owned celebrity cards with latest templates while preserving uid, serialNumber, obtainedAt, and deleted cards', async () => {
    resetMemoryFallbackStorage();
    useGameStore.getState().resetStore();

    const baseLib = createSampleLibrary();
    const oldNewton = templateToHumanCard(baseLib[0]!, '000000000007', 'owned-newton-uid');
    oldNewton.obtainedAt = 1700000001234;
    const removedHero = templateToHumanCard(
      {
        ...baseLib[0]!,
        id: 'legacy-hero',
        name: '已退场传奇',
      },
      '000000000088',
      'owned-legacy-uid',
    );
    removedHero.obtainedAt = 1700000005678;

    useGameStore.setState({
      collection: [oldNewton, removedHero],
      hydrated: true,
    });

    const updatedNewton: CelebrityTemplate = {
      ...baseLib[0]!,
      name: '牛顿·新版',
      shortBio: '修改后的简介并更换了新头像版本',
      totalScore: 100,
      stats: { ...baseLib[0]!.stats, luck: 99 },
      portraitVersion: 'deadbeef',
    };

    // 1. setCelebrities 同步库存已有卡牌并保留已删卡
    useGameStore.getState().setCelebrities([updatedNewton, baseLib[1]!]);
    const afterSync = useGameStore.getState().collection;
    expect(afterSync).toHaveLength(2);

    const syncedNewton = afterSync.find((c) => c.uid === 'owned-newton-uid')!;
    expect(syncedNewton.serialNumber).toBe('000000000007');
    expect(syncedNewton.obtainedAt).toBe(1700000001234);
    expect(syncedNewton.name).toBe('牛顿·新版');
    expect(syncedNewton.shortBio).toBe('修改后的简介并更换了新头像版本');
    expect(syncedNewton.stats.luck).toBe(99);
    expect(syncedNewton.portraitVersion).toBe('deadbeef');

    // 从卡池移出的旧卡仍保留
    expect(afterSync.find((c) => c.uid === 'owned-legacy-uid')?.name).toBe('已退场传奇');

    // 2. 验证 HumanCardView 渲染的 <img> src 带上 ?v=portraitVersion
    const portraitUrl = resolveCardPortraitUrl(syncedNewton);
    expect(portraitUrl).toContain('assets/celebrities/isaac-newton.webp?v=deadbeef');

    const { container } = render(<HumanCardView card={syncedNewton} enableTilt={false} />);
    const imgEl = container.querySelector('img');
    expect(imgEl).toBeInTheDocument();
    expect(imgEl?.getAttribute('src')).toContain('v=deadbeef');
    expect(imgEl).not.toHaveAttribute('loading', 'lazy');
    expect(imgEl?.className).not.toContain('opacity-0');

    // 3. 验证无变更时 syncCardsWithCelebrityLibrary 不产生脏变更
    const noChange = syncCardsWithCelebrityLibrary(afterSync, [updatedNewton, baseLib[1]!]);
    expect(noChange.changed).toBe(false);
    expect(noChange.cards).toBe(afterSync);

    // 4. 验证「先加载新版卡池，后异步 hydrateFromStorage 读旧存档」也会同步更新库存旧卡
    useGameStore.setState({ collection: [oldNewton], hydrated: true });
    await useGameStore.getState().flushPendingSave();
    useGameStore.getState().resetStore();
    useGameStore.getState().setCelebrities([updatedNewton, baseLib[1]!]);
    await useGameStore.getState().hydrateFromStorage();
    const hydratedNewton = useGameStore
      .getState()
      .collection.find((c) => c.uid === 'owned-newton-uid');
    expect(hydratedNewton?.name).toBe('牛顿·新版');
    expect(hydratedNewton?.portraitVersion).toBe('deadbeef');
    expect(hydratedNewton?.serialNumber).toBe('000000000007');
  });

  it('migrates renamed legacy celebrity IDs (faker -> t1-faker, legacyIds, name fallback), validates portraitPath, handles /sab1000 path, and caps exported WebP size', () => {
    const baseLib = createSampleLibrary();
    const t1FakerTpl: CelebrityTemplate = {
      ...baseLib[0]!,
      id: 't1-faker',
      name: '李相赫',
      portraitVersion: '17f2da3e',
    };
    const customRenamedTpl: CelebrityTemplate = {
      ...baseLib[1]!,
      id: 'new-custom-id',
      name: '改名测试卡',
      legacyIds: ['old-custom-id'],
      portraitVersion: 'cafe1234',
    };

    const oldFakerCard = templateToHumanCard(
      { ...t1FakerTpl, id: 'faker', portraitVersion: undefined },
      '000000000099',
      'owned-old-faker',
    );
    const oldCustomCard = templateToHumanCard(
      { ...customRenamedTpl, id: 'old-custom-id', legacyIds: undefined, portraitVersion: undefined },
      '000000000100',
      'owned-old-custom',
    );

    const migrated = syncCardsWithCelebrityLibrary([oldFakerCard, oldCustomCard], [t1FakerTpl, customRenamedTpl]);
    expect(migrated.changed).toBe(true);
    expect(migrated.cards[0]!.templateId).toBe('t1-faker');
    expect(migrated.cards[0]!.portraitPath).toBe('assets/celebrities/t1-faker.webp');
    expect(migrated.cards[0]!.portraitVersion).toBe('17f2da3e');
    expect(migrated.cards[0]!.serialNumber).toBe('000000000099');
    expect(migrated.cards[1]!.templateId).toBe('new-custom-id');
    expect(migrated.cards[1]!.portraitPath).toBe('assets/celebrities/new-custom-id.webp');
    expect(migrated.cards[1]!.portraitVersion).toBe('cafe1234');

    // 无末尾斜杠的 GitHub Pages 子路径 /sab1000 也能正确解析到 /sab1000/assets/celebrities/...
    const origUrl = window.location.href;
    try {
      window.history.replaceState({}, '', '/sab1000');
      expect(resolvePublicUrl('assets/celebrities/t1-faker.webp', './')).toBe(
        `${window.location.origin}/sab1000/assets/celebrities/t1-faker.webp`,
      );
    } finally {
      window.history.replaceState({}, '', origUrl);
    }

    // portraitPath 安全校验：禁止外链、前导 /、空格/中文
    const badExternal = validateCelebrityTemplateStrict({
      ...baseLib[0]!,
      portraitPath: 'https://example.com/a.webp',
    });
    expect(badExternal.some((i) => i.field === 'portraitPath')).toBe(true);

    const badRootSlash = validateCelebrityTemplateStrict({
      ...baseLib[0]!,
      portraitPath: '/assets/celebrities/isaac-newton.webp',
    });
    expect(badRootSlash.some((i) => i.field === 'portraitPath')).toBe(true);

    // WebP 自适应降质压缩：超限时自动降低 quality 直至满足 maxBytes
    const bigB64 = Buffer.alloc(600, 1).toString('base64');
    const smallB64 = Buffer.alloc(100, 2).toString('base64');
    const mockCanvas = {
      toDataURL: (_type: string, q?: number) =>
        `data:image/webp;base64,${(q ?? 0.9) > 0.7 ? bigB64 : smallB64}`,
    } as unknown as HTMLCanvasElement;
    const compressed = exportCanvasAsWebpDataUrl(mockCanvas, 0.88, 250);
    expect(estimateDataUrlBytes(compressed)).toBeLessThanOrEqual(250);
  });
});
