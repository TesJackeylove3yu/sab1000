import { memo, useCallback, useMemo, useState } from 'react';
import { resolveCardPortraitUrl } from '../../services/specialLoader';
import { HumanCard } from '../../types/card';
import { CelebrityPortrait } from './CelebrityPortrait';
import { GRID_FRAME_CLASS_MAP } from './cardFormatters';
import { HumanCardFace } from './HumanCardFace';
import { getWoodcutPortraitDataUrl, WoodcutPortrait } from './WoodcutPortrait';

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
 * 列表/图鉴/合成/总览专用缩略卡组件：
 * - 复用共享 HumanCardFace 排版，确保卡片外部缩略图与点击详情完全一致（含完整 6 格天赋与非交互六维雷达图）
 * - 特殊卡仅加载 thumbs/*.webp（不预挂载兜底 SVG），普通卡以 LRU 缓存 SVG 位图 URL 展示真实版画肖像
 */
export const CardThumbnail = memo(function CardThumbnail({
  card,
  onClick,
  showNewBadge = false,
  showLockedBadge = false,
  className = '',
}: CardThumbnailProps) {
  const handleCardClick = useCallback(() => {
    onClick?.(card);
  }, [onClick, card]);

  const frameClass = GRID_FRAME_CLASS_MAP[card.rarity];
  const portraitSlot = card.isCelebrity ? (
    <SpecialThumbnailPortrait card={card} />
  ) : (
    <OrdinaryThumbnailPortrait card={card} />
  );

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
      <HumanCardFace
        card={card}
        portraitSlot={portraitSlot}
        showNewBadge={showNewBadge}
        showLockedBadge={showLockedBadge}
        sRankTextClass="s-rank-prism-text-grid"
      />
    </div>
  );
});
