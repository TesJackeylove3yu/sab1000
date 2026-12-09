import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HumanCardView } from '../components/card/HumanCardView';
import { RadarZoomModal } from '../components/card/RadarZoomModal';
import { WoodcutPortrait } from '../components/card/WoodcutPortrait';
import { buildPhase0PreviewCards } from '../data/previewCards';
import { isSpecialCardRuntime, validateSpecialCardLibrary } from '../services/specialCardSchema';
import { CORE_STAT_AXES, HumanCard } from '../types/card';

afterEach(() => {
  cleanup();
});

function Phase0CardGridHarness({ cards }: { cards: HumanCard[] }) {
  const [zoomedCard, setZoomedCard] = useState<HumanCard | null>(null);
  return (
    <div>
      <div className="grid grid-cols-3 gap-4">
        {cards.map((card) => (
          <HumanCardView key={card.uid} card={card} onZoomRadar={setZoomedCard} enableTilt={false} />
        ))}
      </div>
      <RadarZoomModal card={zoomedCard} onClose={() => setZoomedCard(null)} />
    </div>
  );
}

describe('special card shard library validation', () => {
  it('contains valid S-tier and F-tier shard entries matching strict V1.4 schema', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/data/special/manifest.json'), 'utf-8'),
    ) as { chunks?: { S?: Array<{ path: string }>; F?: Array<{ path: string }> }; shards: { S: { path: string }; F: { path: string } } };
    const sRaw: unknown[] = (manifest.chunks?.S ?? [manifest.shards.S]).flatMap((entry) => {
      const parsed: unknown = JSON.parse(readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8'));
      expect(Array.isArray(parsed)).toBe(true);
      return parsed as unknown[];
    });
    const fRaw: unknown[] = (manifest.chunks?.F ?? [manifest.shards.F]).flatMap((entry) => {
      const parsed: unknown = JSON.parse(readFileSync(resolve(process.cwd(), 'public', entry.path), 'utf-8'));
      expect(Array.isArray(parsed)).toBe(true);
      return parsed as unknown[];
    });
    const items = [...sRaw, ...fRaw];
    expect(items.length).toBeGreaterThanOrEqual(2);

    const validation = validateSpecialCardLibrary(items, false);
    expect(validation.issues).toEqual([]);
    expect(validation.valid).toBe(true);

    const sCount = items.filter((item) => isSpecialCardRuntime(item) && item.rarity === 'S').length;
    const fCount = items.filter((item) => isSpecialCardRuntime(item) && item.rarity === 'F').length;
    expect(sCount).toBeGreaterThanOrEqual(1);
    expect(fCount).toBeGreaterThanOrEqual(1);

    for (const item of items) {
      expect(isSpecialCardRuntime(item)).toBe(true);
    }
  });
});

describe('WoodcutPortrait SVG constraints', () => {
  it('renders an inline SVG with strictly fewer than 20 geometry nodes', () => {
    const { container } = render(<WoodcutPortrait seed={12345} gender="男" era="近代" />);
    const svg = container.querySelector('svg[data-testid="woodcut-portrait"]');
    expect(svg).toBeInTheDocument();

    const shapes = svg?.querySelectorAll('path, rect, circle, polygon, ellipse, polyline') ?? [];
    expect(shapes.length).toBeGreaterThan(5);
    expect(shapes.length).toBeLessThan(20);
  });
});

describe('HumanCardView layout, font law, rarity themes, and radar zoom', () => {
  const sampleCards = buildPhase0PreviewCards();

  it('enforces dark theme on F card and light theme on D/C/B/A/S cards', () => {
    for (const card of sampleCards) {
      const { unmount } = render(<HumanCardView card={card} enableTilt={false} />);
      const cardEl = screen.getByTestId(`human-card-${card.rarity}`);
      if (card.rarity === 'F') {
        expect(cardEl.querySelector('.card-paper-dark')).toBeInTheDocument();
      } else {
        expect(cardEl.querySelector('.card-paper-light')).toBeInTheDocument();
      }
      unmount();
    }
  });

  it('applies Songti font ONLY to Chinese name and sans-serif to everything else', () => {
    const sCard = sampleCards.find((c) => c.rarity === 'S')!;
    const { container } = render(<HumanCardView card={sCard} enableTilt={false} />);
    const songtiEls = container.querySelectorAll('.font-songti-name');
    expect(songtiEls).toHaveLength(1);
    expect(songtiEls[0]).toHaveTextContent(sCard.name);
  });

  it('renders domain rank for S card and 综合评分 for non-S cards, plus exact lifespan rules', () => {
    const dCard = sampleCards.find((c) => c.rarity === 'D')!;
    const sCard = sampleCards.find((c) => c.rarity === 'S')!;

    const { rerender } = render(<HumanCardView card={dCard} enableTilt={false} />);
    expect(screen.getByText('综合评分')).toBeInTheDocument();
    expect(screen.getByText(String(dCard.totalScore))).toBeInTheDocument();
    expect(screen.getByText('1996年4月 | 30岁')).toBeInTheDocument();
    expect(screen.queryByText(/剩余/)).not.toBeInTheDocument();

    rerender(<HumanCardView card={sCard} enableTilt={false} />);
    expect(screen.getByText('物理学')).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('1643年1月 ~ 1727年3月 | 44岁 | 剩余40年')).toBeInTheDocument();
    expect(screen.getByTestId('card-talents-list').children).toHaveLength(6);

    // 原语言名位于中文名上方，中文名向左偏移 (-ml-[1.4cqw]) 并向右微调 2px 对齐
    const origEl = screen.getByTestId('card-original-name');
    const cnEl = screen.getByTestId('card-chinese-name');
    expect(origEl.compareDocumentPosition(cnEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cnEl.className).toContain('-ml-[1.4cqw]');
    expect(cnEl.className).toContain('translate-x-[2px]');

    // 右下角编号弱化为低不透明度，右上角数字放大至视觉等高且保持无衬线
    expect(screen.getByTestId('card-serial-footer').className).toContain('opacity-40');
    expect(screen.getByTestId('card-rank-score').className).toContain('text-[10.8cqw]');
    expect(screen.getByTestId('card-rank-score').className).not.toContain('font-songti-name');

    // S 卡排名数字应用动态炫彩类，S 级天赋文字使用对应卡牌稀有度色且边框保持墨色
    expect(screen.getByTestId('card-rank-score').className).toContain('s-rank-prism-text');
    const firstTalent = screen.getByTestId('card-talents-list').children[0] as HTMLElement;
    expect(firstTalent.className).toContain('border-[#2d2d2d]');
    expect((firstTalent.firstElementChild as HTMLElement).style.color).toBe('rgb(2, 132, 199)');

    // 稀有度文字左移 2 点，姓名点使用真实字符且宽度为 1/3 汉字
    expect(screen.getByTestId('card-rarity-label').className).toContain('-ml-[2.0cqw]');
    const dotEl = screen.getByTestId('card-name-dot');
    expect(dotEl).toHaveTextContent('·');
    expect(dotEl.className).toContain('w-[0.333em]');

    // S 卡展示彩色历史参考肖像 SVG，并在外部图片加载失败时无破图回退
    const imgEl = screen.getByAltText(sCard.name);
    fireEvent.error(imgEl);
    expect(screen.queryByAltText(sCard.name)).not.toBeInTheDocument();
    expect(screen.getByTestId('celebrity-portrait-svg')).toBeInTheDocument();

    // 金色 A 卡与紫色 B 卡上的 S 级天赋跟随所在卡稀有度配色
    const aCard = sampleCards.find((c) => c.rarity === 'A')!;
    rerender(<HumanCardView card={aCard} enableTilt={false} />);
    const aFirstTalent = screen.getByTestId('card-talents-list').children[0] as HTMLElement;
    expect((aFirstTalent.firstElementChild as HTMLElement).style.color).toBe('rgb(180, 83, 9)');

    const bWithSTalent = {
      ...sampleCards.find((c) => c.rarity === 'B')!,
      uid: 'test-b-s-talent',
      talents: [{ name: '紫色天资', grade: 'S' as const }],
    };
    rerender(<HumanCardView card={bWithSTalent} enableTilt={false} />);
    const bFirstTalent = screen.getByTestId('card-talents-list').children[0] as HTMLElement;
    expect((bFirstTalent.firstElementChild as HTMLElement).style.color).toBe('rgb(109, 40, 217)');
  });

  it('renders all 6 sample preview cards and opens/closes RadarZoomModal with exact 6 stat axes', async () => {
    render(<Phase0CardGridHarness cards={sampleCards} />);
    for (const rarity of ['F', 'D', 'C', 'B', 'A', 'S'] as const) {
      expect(screen.getByTestId(`human-card-${rarity}`)).toBeInTheDocument();
    }

    const sCardEl = screen.getByTestId('human-card-S');
    const radarBtn = within(sCardEl).getByTestId('radar-chart-trigger');
    fireEvent.click(radarBtn);

    const modalPanel = screen.getByTestId('radar-zoom-panel');
    for (const axis of CORE_STAT_AXES) {
      expect(within(modalPanel).getAllByText(axis.label).length).toBeGreaterThanOrEqual(1);
    }
    expect(within(modalPanel).getByText(/物理学 #1/)).toBeInTheDocument();

    // Clicking backdrop closes modal immediately
    fireEvent.click(screen.getByTestId('radar-zoom-backdrop'));
    await waitFor(() => {
      expect(screen.queryByTestId('radar-zoom-panel')).not.toBeInTheDocument();
    });
  });
});
