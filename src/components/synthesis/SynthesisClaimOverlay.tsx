import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { resolveFxPresetForCard } from '../../engine/fxPresets';
import { emitFx } from '../../services/fxBus';
import { HumanCard } from '../../types/card';
import { CardSpotlight } from '../card/CardSpotlight';

interface SynthesisClaimOverlayProps {
  card: HumanCard | null;
  rewardedType: 'new-special' | 'completed-fallback-d' | null;
  onZoomRadar: (card: HumanCard) => void;
  onClaim: () => void;
}

export function SynthesisClaimOverlay({
  card,
  rewardedType,
  onZoomRadar,
  onClaim,
}: SynthesisClaimOverlayProps) {
  useEffect(() => {
    if (!card) return;
    emitFx({
      preset: resolveFxPresetForCard(card),
      kind: 'synthesis-claim',
    });
  }, [card?.uid]);

  if (!card) return null;

  const isS = card.rarity === 'S';
  const isF = card.rarity === 'F';
  const auraClass = isS
    ? 'legendary-aura-s'
    : isF
      ? 'legendary-aura-f'
      : 'opacity-40 bg-gradient-to-b from-amber-500/20 via-transparent to-transparent';

  const titleText =
    rewardedType === 'completed-fallback-d' ? '全图鉴回馈 · 合成成功' : '合成成功';

  const content = (
    <div
      data-testid="synthesis-claim-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="合成结果领取"
      className="font-sans-ui fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-black/92 p-4 text-white"
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 opacity-90 ${auraClass}`}
      />

      <div className="relative z-20 mb-4 text-center">
        <p className="text-sm font-bold tracking-wider text-white/90">{titleText}</p>
      </div>

      <div
        key={card.uid}
        className="synthesis-claim-pop relative z-20 w-[min(84vw,360px)]"
      >
        {card.isNew && (
          <span
            data-testid="synthesis-new-badge"
            className="pointer-events-none absolute left-0 bottom-[calc(100%+2px)] z-30 inline-flex items-center justify-center rounded-none bg-amber-400 px-1.5 py-0.5 text-xs font-bold leading-none text-[#1a1a1a] opacity-90"
          >
            新
          </span>
        )}
        <CardSpotlight
          card={card}
          onZoomRadar={onZoomRadar}
          enableTilt={true}
        />
      </div>

      <button
        type="button"
        onClick={onClaim}
        data-testid="synthesis-claim-btn"
        className="relative z-20 mt-6 w-[min(84vw,240px)] cursor-pointer rounded-[7px] bg-white py-2.5 text-sm font-semibold text-[#1a1a1a] shadow-sm hover:bg-white/90 active:scale-[0.98]"
      >
        收下
      </button>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
