import { memo, useCallback, useState, type ReactNode } from 'react';
import { resolveCardPortraitUrl } from '../../services/specialLoader';
import { useGameStore } from '../../store/useGameStore';
import { HumanCard } from '../../types/card';
import { CelebrityPortrait } from './CelebrityPortrait';
import { FRAME_CLASS_MAP } from './cardFormatters';
import { HumanCardFace } from './HumanCardFace';
import { InteractiveCardTilt } from './InteractiveCardTilt';
import { WoodcutPortrait } from './WoodcutPortrait';

export interface CardSpotlightProps {
  card: HumanCard;
  onZoomRadar?: (card: HumanCard) => void;
  onClick?: (card: HumanCard) => void;
  enableTilt?: boolean;
  enableTouchDrag?: boolean;
  enableGyro?: boolean;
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
 * - 复用共享 HumanCardFace 排版，完整展示 6 格天赋、交互式六维雷达图、WoodcutPortrait 精绘头像与 rAF 3D 倾角
 */
export const CardSpotlight = memo(function CardSpotlight({
  card,
  onZoomRadar,
  onClick,
  enableTilt = true,
  enableTouchDrag = true,
  enableGyro = true,
  showNewBadge = false,
  showLockedBadge = false,
  className = '',
}: CardSpotlightProps) {
  const isLiteQuality = useGameStore((s) => s.effectiveQuality === 'lite');

  const handleCardClick = useCallback(() => {
    onClick?.(card);
  }, [onClick, card]);

  const handleZoomRadar = useCallback(() => {
    onZoomRadar?.(card);
  }, [onZoomRadar, card]);

  const frameClass = FRAME_CLASS_MAP[card.rarity];
  const shellClassName = `human-card-shell font-sans-ui relative w-full select-none rounded-[7px] p-[3.5px] ${frameClass} ${
    onClick ? 'cursor-pointer' : ''
  } ${className}`;

  const portraitSlot = card.isCelebrity ? (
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
  );

  const renderInnerCard = (_holoOverlay: ReactNode) => (
    <HumanCardFace
      card={card}
      portraitSlot={portraitSlot}
      onZoomRadar={onZoomRadar ? handleZoomRadar : undefined}
      showNewBadge={showNewBadge}
      showLockedBadge={showLockedBadge}
      sRankTextClass="s-rank-prism-text"
    />
  );

  if (enableTilt) {
    return (
      <InteractiveCardTilt
        onClick={onClick ? handleCardClick : undefined}
        className={shellClassName}
        testId={`human-card-${card.rarity}`}
        rarity={card.rarity}
        disabled={isLiteQuality}
        enablePointerHover={true}
        enableTouchDrag={enableTouchDrag}
        enableGyro={enableGyro}
        dataCardVariant="full"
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
