import { memo, useCallback, useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { resolveCardPortraitUrl } from '../../services/specialLoader';
import { HumanCard, RARITY_META } from '../../types/card';
import { CelebrityPortrait } from './CelebrityPortrait';
import { getWoodcutPortraitDataUrl, WoodcutPortrait } from './WoodcutPortrait';
import {
  formatLifespanLine,
  formatQuotedBio,
  getChineseNameFontSizeClass,
  getInkBorder,
  getPeakStatSummary,
  GRID_FRAME_CLASS_MAP,
  renderChineseName,
  resolveInnerRimBorder,
} from './cardFormatters';

export interface CardThumbnailProps {
  card: HumanCard;
  onClick?: (card: HumanCard) => void;
  showNewBadge?: boolean;
  showLockedBadge?: boolean;
  className?: string;
}

function SpecialThumbnailPortrait({ card }: { card: HumanCard }) {
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const src =
    card.portraitMode === 'svg-preset' ? undefined : resolveCardPortraitUrl(card, 'thumbs');
  const showImage = Boolean(src && failedPath !== src);

  if (showImage && src) {
    return (
      <img
        key={src}
        src={src}
        alt={card.name}
        loading="lazy"
        decoding="async"
        onError={() => setFailedPath(src)}
        className="block h-full w-full object-cover"
      />
    );
  }

  return <CelebrityPortrait card={card} />;
}

function OrdinaryThumbnailPortrait({ card }: { card: HumanCard }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = useMemo(
    () =>
      getWoodcutPortraitDataUrl({
        seed: card.woodcutSeed ?? 1001,
        gender: card.gender,
        era: card.era,
        civilization: card.civilization,
        cultureGroup: card.cultureGroup,
      }),
    [card.woodcutSeed, card.gender, card.era, card.civilization, card.cultureGroup],
  );

  if (failedSrc === src) {
    return (
      <WoodcutPortrait
        seed={card.woodcutSeed ?? 1001}
        gender={card.gender}
        era={card.era}
        civilization={card.civilization}
        cultureGroup={card.cultureGroup}
      />
    );
  }

  return (
    <img
      src={src}
      alt={card.name}
      decoding="async"
      onError={() => setFailedSrc(src)}
      data-testid="ordinary-thumb-portrait"
      className="block h-full w-full object-cover"
    />
  );
}

/**
 * 列表/图鉴/合成/总览专用极简缩略卡组件：
 * - 特殊卡仅挂载 thumbs/*.webp（不预挂载兜底 SVG，失败时才按需兜底）
 * - 普通卡以 LRU 缓存的 SVG 位图 URL 展示真实版画肖像，同时精简雷达图 SVG 与 6 格完整天赋 DOM
 */
export const CardThumbnail = memo(function CardThumbnail({
  card,
  onClick,
  showNewBadge = false,
  showLockedBadge = false,
  className = '',
}: CardThumbnailProps) {
  const meta = RARITY_META[card.rarity];
  const isDark = meta.isDark;
  const isS = card.rarity === 'S';

  const handleCardClick = useCallback(() => {
    onClick?.(card);
  }, [onClick, card]);

  const inkBorder = getInkBorder(isDark);
  const innerRimBorder = resolveInnerRimBorder(card.rarity, isDark);
  const frameClass = GRID_FRAME_CLASS_MAP[card.rarity];
  const peakStat = getPeakStatSummary(card);
  const topTalents = card.talents.slice(0, 2);

  return (
    <div
      onClick={onClick ? handleCardClick : undefined}
      data-testid={`human-card-${card.rarity}`}
      data-rarity={card.rarity}
      data-card-variant="grid"
      className={`human-card-shell font-sans-ui relative w-full select-none rounded-[7px] p-[3.5px] ${frameClass} ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`}
    >
      <div
        className={`relative flex h-full w-full flex-col overflow-hidden rounded-[4.5px] ${
          isDark ? 'card-paper-dark' : 'card-paper-light'
        }`}
      >
        {/* 极简内框（列表态省略 4 角装饰 DOM） */}
        <div
          className={`pointer-events-none absolute inset-[1.3cqw] z-20 rounded-[2px] border ${innerRimBorder}`}
        />

        <div className="relative z-10 flex h-full w-full flex-col pt-[2.6cqw] pb-[1.3cqw]">
          {/* 1. 顶部信息栏 */}
          <header
            className={`relative mx-[4.0cqw] flex items-center justify-between border-b pb-[1.2cqw] text-[3.6cqw] font-medium leading-none tracking-tight ${inkBorder}`}
          >
            <span className="truncate px-[0.7cqw]">{card.gender}</span>
            <span aria-hidden="true" className="opacity-45">|</span>
            <span className="truncate px-[0.7cqw]">{card.era}</span>
            <span aria-hidden="true" className="opacity-45">|</span>
            <span className="truncate px-[0.7cqw]">{card.civilization}</span>
            <span aria-hidden="true" className="opacity-45">|</span>
            <span className="truncate px-[0.7cqw]">{card.occupation}</span>

            {showNewBadge && card.isNew && (
              <span
                data-testid="card-new-badge"
                className={`pointer-events-none absolute left-0 top-[calc(100%+2px)] z-30 inline-flex items-center justify-center rounded-none px-[1.2cqw] py-[0.55cqw] text-[3.6cqw] font-bold leading-none opacity-80 ${
                  isDark ? 'bg-white text-[#17171C]' : 'bg-[#1a1a1a] text-white'
                }`}
              >
                新
              </span>
            )}

            {showLockedBadge && card.isLocked && (
              <span
                data-testid={`inventory-lock-badge-${card.uid}`}
                aria-label="已锁定"
                className="pointer-events-none absolute right-0 top-[calc(100%+2.7cqw)] z-30 flex h-6 w-6 items-center justify-center rounded-[7px] border border-amber-300 bg-amber-400 text-[#1a1a1a] shadow-sm"
              >
                <Lock className="h-3.5 w-3.5 stroke-[2.2]" />
              </span>
            )}
          </header>

          {/* 2. 主体 + 轻量 L 线结构 */}
          <div className="relative flex flex-1 min-h-0 flex-col pl-[3.4cqw] pr-[4.0cqw]">
            <div className="relative flex flex-1 min-h-0 flex-col">
              <div className="flex flex-1 min-h-[14cqw] items-stretch pt-[2.2cqw]">
                <div className="w-[2.0cqw] shrink-0" aria-hidden="true" />

                <div className="flex min-w-0 flex-1 items-end justify-between pb-[5.2cqw]">
                  <div
                    aria-label={`稀有度 ${meta.label}`}
                    className="-ml-[2.0cqw] flex flex-col items-center gap-[0.25cqw] text-[3.7cqw] font-semibold leading-[1.08]"
                    style={{ color: isDark ? '#ffffff' : meta.accentColor }}
                    data-testid="card-rarity-label"
                  >
                    {meta.verticalChars.map((ch, idx) => (
                      <span key={`${ch}-${idx}`}>{ch}</span>
                    ))}
                  </div>

                  <div
                    className={`flex shrink-0 flex-col items-end text-right ${
                      showLockedBadge && card.isLocked ? 'mr-[calc(24px+1.6cqw)]' : ''
                    }`}
                  >
                    <span className="text-[2.85cqw] font-medium leading-tight opacity-85">
                      {isS ? (card.domainName ?? '领域排名') : '综合评分'}
                    </span>
                    <span
                      className={`mt-[0.25cqw] text-[10.8cqw] font-bold leading-[0.9] tracking-tight tabular-nums ${
                        isS ? 's-rank-prism-text-grid' : ''
                      }`}
                      data-testid="card-rank-score"
                    >
                      {isS ? `#${card.domainRank ?? 1}` : card.totalScore}
                    </span>
                  </div>
                </div>
              </div>

              <div className="relative flex flex-col">
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 right-0 left-[1.0cqw] border-l border-b ${inkBorder}`}
                />

                <div className="flex items-stretch">
                  <div className="w-[2.0cqw] shrink-0" aria-hidden="true" />

                  <div className="flex min-w-0 flex-1 flex-col pl-[1.6cqw]">
                    <p className="mb-[0.95cqw] line-clamp-2 text-[2.7cqw] leading-[1.16] opacity-90">
                      {formatQuotedBio(card.shortBio)}
                    </p>

                    <div className="flex items-stretch gap-[3.2cqw]">
                      <div
                        className={`relative aspect-[3/4] min-w-0 flex-1 overflow-hidden border ${inkBorder} ${
                          isDark ? 'bg-[#111116]' : 'bg-[#e7e7e5]'
                        }`}
                        data-testid="card-portrait-box"
                      >
                        {card.isCelebrity ? (
                          <SpecialThumbnailPortrait card={card} />
                        ) : (
                          <OrdinaryThumbnailPortrait card={card} />
                        )}
                      </div>

                      {/* 列表态精简右侧栏：最多展示 2 条主天赋 + 峰值属性摘要，零雷达图 SVG / 零 6 格天赋 DOM */}
                      <div className="flex w-[35%] shrink-0 flex-col justify-between">
                        <div className="flex flex-col gap-[1.1cqw]">
                          {topTalents.map((talent, index) => (
                            <div
                              key={`${talent.name}-${index}`}
                              className={`flex items-center justify-between gap-[0.6cqw] border px-[1.2cqw] py-[0.9cqw] leading-none ${inkBorder}`}
                            >
                              <span className="min-w-0 truncate text-[2.85cqw] font-medium">
                                {talent.name}
                              </span>
                              <span className="shrink-0 text-[3.0cqw] font-bold">
                                {talent.grade}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div
                          className={`mt-[1.6cqw] flex flex-col items-center justify-center border py-[1.4cqw] text-center leading-tight ${inkBorder}`}
                        >
                          <span className="text-[2.4cqw] opacity-70">{peakStat.label}</span>
                          <span className="text-[4.0cqw] font-bold tabular-nums">
                            {peakStat.value}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 下部身份区块 */}
                <div className="flex items-stretch">
                  <div className="w-[2.0cqw] shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1 pl-[1.6cqw] pt-[3.2cqw] pb-[1.35cqw]">
                    <p className="truncate text-[3.0cqw] font-medium leading-[1.22] opacity-85">
                      {card.originalName}
                    </p>
                    <h2
                      className={`font-songti-name -ml-[1.4cqw] translate-x-[2px] mt-[0.4cqw] truncate font-bold leading-[1.06] tracking-tight ${getChineseNameFontSizeClass(
                        card.name,
                      )}`}
                      data-testid="card-chinese-name"
                    >
                      {renderChineseName(card.name)}
                    </h2>
                    <p className="mt-[0.55cqw] truncate text-[2.65cqw] leading-[1.22] opacity-85 tabular-nums">
                      {formatLifespanLine(card)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <footer className="flex h-[3.2cqw] items-center justify-end text-right text-[2.25cqw] leading-none tracking-[0.06em] opacity-40 tabular-nums">
              {card.serialNumber}
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
});
