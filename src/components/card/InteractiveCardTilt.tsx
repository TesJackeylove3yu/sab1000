import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { motion, useMotionValue, useSpring } from 'framer-motion';
import { Rarity } from '../../types/card';

interface InteractiveCardTiltProps {
  onClick?: () => void;
  className?: string;
  testId: string;
  rarity: Rarity;
  renderContent: (holoOverlay: ReactNode) => ReactNode;
}

let cachedFineHover: boolean | null = null;
const fineHoverListeners = new Set<(val: boolean) => void>();
let fineHoverBound = false;

function getSupportsFineHover(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  if (cachedFineHover === null) {
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    cachedFineHover = mq.matches;
    if (!fineHoverBound) {
      fineHoverBound = true;
      mq.addEventListener?.('change', (event) => {
        cachedFineHover = event.matches;
        for (const cb of fineHoverListeners) {
          cb(event.matches);
        }
      });
    }
  }
  return cachedFineHover;
}

/**
 * 独立 3D 倾角交互外壳：仅在启用倾斜且为完整大图态时挂载，避免列表缩略卡承担额外 Hook 开销。
 */
export function InteractiveCardTilt({
  onClick,
  className = '',
  testId,
  rarity,
  renderContent,
}: InteractiveCardTiltProps) {
  const [supportsFineHover, setSupportsFineHover] = useState<boolean>(getSupportsFineHover);

  useEffect(() => {
    const cb = (val: boolean) => setSupportsFineHover(val);
    fineHoverListeners.add(cb);
    setSupportsFineHover(getSupportsFineHover());
    return () => {
      fineHoverListeners.delete(cb);
    };
  }, []);

  const rotateXRaw = useMotionValue(0);
  const rotateYRaw = useMotionValue(0);

  const rotateX = useSpring(rotateXRaw, { stiffness: 260, damping: 22 });
  const rotateY = useSpring(rotateYRaw, { stiffness: 260, damping: 22 });

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!supportsFineHover) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    rotateXRaw.set((0.5 - py) * 9);
    rotateYRaw.set((px - 0.5) * 9);
  };

  const handleMouseLeave = () => {
    if (!supportsFineHover) return;
    rotateXRaw.set(0);
    rotateYRaw.set(0);
  };

  if (!supportsFineHover) {
    return (
      <div
        onClick={onClick}
        data-testid={testId}
        data-rarity={rarity}
        className={className}
      >
        {renderContent(null)}
      </div>
    );
  }

  const holoOverlay: ReactNode = null;

  return (
    <motion.div
      style={{ rotateX, rotateY, transformPerspective: 900 }}
      whileHover={{ y: -4 }}
      transition={{ duration: 0.2 }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      data-testid={testId}
      data-rarity={rarity}
      className={className}
    >
      {renderContent(holoOverlay)}
    </motion.div>
  );
}
