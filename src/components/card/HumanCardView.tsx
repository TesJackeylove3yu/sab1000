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
 * - variant === 'grid' 委托 <CardThumbnail />（共享全内容排版、缓存肖像与非交互六维雷达图）
 * - variant === 'full' 委托 <CardSpotlight />（thumbs 先占位 + full 加载 + 交互式六维雷达 + rAF 3D 倾角）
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
