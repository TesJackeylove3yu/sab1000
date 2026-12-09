import { memo } from 'react';
import { HumanCard } from '../../types/card';
import { CardSpotlight } from './CardSpotlight';
import { CardThumbnail } from './CardThumbnail';

export type HumanCardVariant = 'full' | 'grid';

interface HumanCardViewProps {
  card: HumanCard;
  onZoomRadar?: (card: HumanCard) => void;
  onClick?: (card: HumanCard) => void;
  enableTilt?: boolean;
  showNewBadge?: boolean;
  showLockedBadge?: boolean;
  variant?: HumanCardVariant;
  className?: string;
}

/**
 * 兼容路由壳：
 * - variant === 'grid' 委托极简 <CardThumbnail />（零雷达图/零 6 格天赋/零预挂载 SVG）
 * - variant === 'full' 委托高保真 <CardSpotlight />（thumbs 先占位 + full 加载 + rAF 3D 倾角）
 */
export const HumanCardView = memo(function HumanCardView({
  card,
  onZoomRadar,
  onClick,
  enableTilt = true,
  showNewBadge = false,
  showLockedBadge = false,
  variant = 'full',
  className = '',
}: HumanCardViewProps) {
  if (variant === 'grid') {
    return (
      <CardThumbnail
        card={card}
        onClick={onClick}
        showNewBadge={showNewBadge}
        showLockedBadge={showLockedBadge}
        className={className}
      />
    );
  }

  return (
    <CardSpotlight
      card={card}
      onZoomRadar={onZoomRadar}
      onClick={onClick}
      enableTilt={enableTilt}
      showNewBadge={showNewBadge}
      showLockedBadge={showLockedBadge}
      className={className}
    />
  );
});
