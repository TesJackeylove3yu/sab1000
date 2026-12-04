import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { HumanCard } from '../../types/card';
import { HumanCardView } from './HumanCardView';

interface FullscreenCardViewProps {
  card: HumanCard | null;
  onClose: () => void;
  onZoomRadar: (card: HumanCard) => void;
}

export function FullscreenCardView({
  card,
  onClose,
  onZoomRadar,
}: FullscreenCardViewProps) {
  useEffect(() => {
    if (!card) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [card, onClose]);

  return (
    <AnimatePresence>
      {card && (
        <motion.div
          key="fullscreen-card-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#1a1a1a]/95 p-4 backdrop-blur-sm"
          data-testid="fullscreen-card-view"
          role="dialog"
          aria-modal="true"
          aria-label={`${card.name} 全屏卡面展示`}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="退出全屏展示"
            className="absolute top-4 right-4 cursor-pointer rounded-[7px] border border-white/15 bg-white/10 p-2 text-white/80 transition hover:bg-white/20 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>

          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="w-[min(88vw,430px)]"
          >
            <HumanCardView
              card={card}
              onZoomRadar={onZoomRadar}
              enableTilt={true}
            />
          </motion.div>

          <p className="mt-4 text-xs text-slate-300/75">
            点击空白处退出全屏 · 点击右下角六维图可放大数值
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
