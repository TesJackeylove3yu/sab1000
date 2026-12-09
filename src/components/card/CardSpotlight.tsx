import { memo, useCallback, useState, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { resolveCardPortraitUrl } from '../../services/specialLoader';
import { HumanCard, RARITY_META } from '../../types/card';
import { CelebrityPortrait } from './CelebrityPortrait';
import {
  formatLifespanLine,
  formatQuotedBio,
  FRAME_CLASS_MAP,
  getChineseNameFontSizeClass,
  getInkBorder,
  renderChineseName,
  resolveInnerRimBorder,
} from './cardFormatters';
import { InteractiveCardTilt } from './InteractiveCardTilt';
import { RadarChartBox } from './RadarChartBox';
import { WoodcutPortrait } from './WoodcutPortrait';

export interface CardSpotlightProps {
  card: HumanCard;
  onZoomRadar?: (card: HumanCard) => void;
  onClick?: (card: HumanCard) => void;
  enableTilt?: boolean;
  showNewBadge?: boolean;
  showLockedBadge?: boolean;
  className?: string;
}

/**
 * 焦点态特殊卡立绘：
 * - 首节点挂载 full/*.webp（decoding="async"），同时以 thumbs/*.webp 作为底衬占位防大图加载瞬间白闪
 * - 仅在图片加载失败或显式指定 svg-preset 时才按需挂载 CelebrityPortrait SVG
 */
function SpecialSpotlightPortrait({ card }: { card: HumanCard }) {
  const [failedFull, setFailedFull] = useState<string | null>(null);
  const [failedThumb, setFailedThumb] = useState<string | null>(null);
  const [loadedFull, setLoadedFull] = useState<string | null>(null);

  const isSvgOnly = card.portraitMode === 'svg-preset';
  const fullSrc = isSvgOnly ? undefined : resolveCardPortraitUrl(card, 'full');
  const thumbSrc = isSvgOnly ? undefined : resolveCardPortraitUrl(card, 'thumbs');

  const showFull = Boolean(fullSrc && failedFull !== fullSrc);
  const showThumb = Boolean(
    showFull && thumbSrc && failedThumb !== thumbSrc && loadedFull !== fullSrc,
  );

  if (!showFull) {
    return <CelebrityPortrait card={card} />;
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      {showFull && fullSrc && (
        <img
          key={fullSrc}
          src={fullSrc}
          alt={card.name}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoadedFull(fullSrc)}
          onError={() => setFailedFull(fullSrc)}
          className="relative z-10 block h-full w-full object-cover"
        />
      )}

      {showThumb && thumbSrc && (
        <img
          key={`thumb-${thumbSrc}`}
          src={thumbSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          onError={() => setFailedThumb(thumbSrc)}
          className="absolute inset-0 z-0 block h-full w-full object-cover"
        />
      )}
    </div>
  );
}

/**
 * 焦点态全精度卡面组件（开包逐张 / 详情弹窗 / 全屏展示 / 合成领取）：
 * - 加载 full/*.webp（thumbs 占位防白闪）
 * - 完整展示 6 格天赋、交互式六维雷达图、WoodcutPortrait 精绘头像与 rAF 3D 倾角
 */
export const CardSpotlight = memo(function CardSpotlight({
  card,
  onZoomRadar,
  onClick,
  enableTilt = true,
  showNewBadge = false,
  showLockedBadge = false,
  className = '',
}: CardSpotlightProps) {
  const meta = RARITY_META[card.rarity];
  const isDark = meta.isDark;
  const isS = card.rarity === 'S';

  const handleCardClick = useCallback(() => {
    onClick?.(card);
  }, [onClick, card]);

  const handleZoomRadar = useCallback(() => {
    onZoomRadar?.(card);
  }, [onZoomRadar, card]);

  const inkBorder = getInkBorder(isDark);
  const innerRimBorder = resolveInnerRimBorder(card.rarity, isDark);
  const frameClass = FRAME_CLASS_MAP[card.rarity];
  const shellClassName = `human-card-shell font-sans-ui relative w-full select-none rounded-[7px] p-[3.5px] ${frameClass} ${
    onClick ? 'cursor-pointer' : ''
  } ${className}`;

  const renderInnerCard = (_holoOverlay: ReactNode) => (
    <div
      className={`relative flex h-full w-full flex-col overflow-hidden rounded-[4.5px] ${
        isDark ? 'card-paper-dark' : 'card-paper-light'
      }`}
    >
      {/* 典藏双线/切角内框 */}
      <div
        className={`pointer-events-none absolute inset-[1.3cqw] z-20 rounded-[2px] border ${innerRimBorder}`}
      >
        <span className={`absolute -top-[1px] -left-[1px] h-[2.1cqw] w-[2.1cqw] border-t-2 border-l-2 ${inkBorder} opacity-55`} />
        <span className={`absolute -top-[1px] -right-[1px] h-[2.1cqw] w-[2.1cqw] border-t-2 border-r-2 ${inkBorder} opacity-55`} />
        <span className={`absolute -bottom-[1px] -left-[1px] h-[2.1cqw] w-[2.1cqw] border-b-2 border-l-2 ${inkBorder} opacity-55`} />
        <span className={`absolute -bottom-[1px] -right-[1px] h-[2.1cqw] w-[2.1cqw] border-b-2 border-r-2 ${inkBorder} opacity-55`} />
      </div>

      {/* 卡面内容区 */}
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

        {/* 2. 主体 + L 型线框架 */}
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
                      isS ? 's-rank-prism-text' : ''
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
                data-testid="card-l-frame"
              />

              <div className="flex items-stretch">
                <div className="w-[2.0cqw] shrink-0" aria-hidden="true" />

                <div className="flex min-w-0 flex-1 flex-col pl-[1.6cqw]">
                  <div className="flex gap-[3.2cqw]">
                    <div className="min-w-0 flex-1">
                      <p
                        className="mb-[0.95cqw] line-clamp-2 text-[2.7cqw] leading-[1.16] opacity-90"
                        data-testid="card-bio"
                      >
                        {formatQuotedBio(card.shortBio)}
                      </p>
                    </div>
                    <div className="w-[35%] shrink-0" aria-hidden="true" />
                  </div>

                  <div className="flex items-stretch gap-[3.2cqw]">
                    <div
                      className={`relative isolate aspect-[3/4] min-w-0 flex-1 overflow-hidden border ${inkBorder} ${
                        isDark ? 'bg-[#111116]' : 'bg-[#e7e7e5]'
                      }`}
                      data-testid="card-portrait-box"
                    >
                      {card.isCelebrity ? (
                        <SpecialSpotlightPortrait
                          key={`${card.uid}:${card.templateId ?? ''}:${card.portraitVersion ?? ''}`}
                          card={card}
                        />
                      ) : (
                        <WoodcutPortrait
                          seed={card.woodcutSeed ?? 1001}
                          gender={card.gender}
                          era={card.era}
                          civilization={card.civilization}
                          cultureGroup={card.cultureGroup}
                        />
                      )}
                    </div>

                    <div className="flex w-[35%] shrink-0 flex-col">
                      <div
                        className="grid min-h-0 flex-1 grid-rows-6 gap-[0.85cqw]"
                        data-testid="card-talents-list"
                      >
                        {card.talents.slice(0, 6).map((talent, index) => {
                          const isSTalent = talent.grade === 'S';
                          const sTalentColor = isDark ? '#ffffff' : meta.accentColor;
                          return (
                            <div
                              key={`${talent.name}-${index}`}
                              className={`flex items-center justify-between gap-[0.8cqw] border px-[1.3cqw] leading-none ${inkBorder}`}
                            >
                              <span
                                className="min-w-0 truncate text-[3.0cqw] font-medium"
                                style={isSTalent ? { color: sTalentColor } : undefined}
                              >
                                {talent.name}
                              </span>
                              <span
                                className="shrink-0 text-[3.15cqw] font-bold"
                                style={isSTalent ? { color: sTalentColor } : undefined}
                              >
                                {talent.grade}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <div className="mt-[3.2cqw] shrink-0">
                        <RadarChartBox
                          stats={card.stats}
                          rarity={card.rarity}
                          onZoom={onZoomRadar ? handleZoomRadar : undefined}
                          interactive={Boolean(onZoomRadar)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-stretch">
                <div className="w-[2.0cqw] shrink-0" aria-hidden="true" />

                <div className="min-w-0 flex-1 pl-[1.6cqw] pt-[3.2cqw] pb-[1.35cqw]">
                  <p
                    className="truncate text-[3.0cqw] font-medium leading-[1.22] opacity-85"
                    data-testid="card-original-name"
                  >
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
                  <p
                    className="mt-[0.55cqw] truncate text-[2.65cqw] leading-[1.22] opacity-85 tabular-nums"
                    data-testid="card-lifespan-line"
                  >
                    {formatLifespanLine(card)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <footer
            className="flex h-[3.2cqw] items-center justify-end text-right text-[2.25cqw] leading-none tracking-[0.06em] opacity-40 tabular-nums"
            data-testid="card-serial-footer"
          >
            {card.serialNumber}
          </footer>
        </div>
      </div>
    </div>
  );

  if (enableTilt) {
    return (
      <InteractiveCardTilt
        onClick={onClick ? handleCardClick : undefined}
        className={shellClassName}
        testId={`human-card-${card.rarity}`}
        rarity={card.rarity}
        renderContent={renderInnerCard}
      />
    );
  }

  return (
    <div
      onClick={onClick ? handleCardClick : undefined}
      data-testid={`human-card-${card.rarity}`}
      data-rarity={card.rarity}
      data-card-variant="full"
      className={shellClassName}
    >
      {renderInnerCard(null)}
    </div>
  );
});
