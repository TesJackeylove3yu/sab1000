import { useEffect } from 'react';
import { X } from 'lucide-react';
import { HumanCard } from '../../types/card';
import { CardSpotlight } from './CardSpotlight';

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

  if (!card) {
    return null;
  }

  return (
    <div
      onClick={onClose}
      className="modal-backdrop-enter fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#1a1a1a]/96 p-4"
      data-testid="fullscreen-card-view"
      role="dialog"
      aria-modal="true"
      aria-label={`${card.name} 全屏卡面展示`}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="退出全屏展示"
        className="absolute top-4 right-4 cursor-pointer rounded-[7px] border border-white/15 bg-white/10 p-2 text-white/80 hover:bg-white/20 hover:text-white"
      >
        <X className="h-5 w-5" />
      </button>

      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-panel-enter w-[min(88vw,430px)]"
      >
        <CardSpotlight
          card={card}
          onZoomRadar={onZoomRadar}
          enableTilt={true}
        />
      </div>
    </div>
  );
}
