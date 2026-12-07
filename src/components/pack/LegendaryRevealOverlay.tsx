import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { FastForward, Sparkles } from 'lucide-react';
import { playLegendaryBuildUp, playLegendaryBurst, playLegendaryStep } from '../../services/sfx';
import { LegendaryRevealItem } from '../../store/useGameStore';
import { HumanCard, RARITY_META } from '../../types/card';
import { HumanCardView } from '../card/HumanCardView';

interface LegendaryRevealOverlayProps {
  item: LegendaryRevealItem | null;
  onComplete: () => void;
  onZoomRadar?: (card: HumanCard) => void;
}

type RevealSubPhase = 'focus' | 'landed';

const FOCUS_DURATION_MS = 450;
const FLY_DURATION_MS = 170;
const STEP_TOTAL_MS = FOCUS_DURATION_MS + FLY_DURATION_MS;

interface LegendaryRevealStageProps {
  item: LegendaryRevealItem;
  onComplete: () => void;
  onZoomRadar?: (card: HumanCard) => void;
}

function LegendaryRevealStage({
  item,
  onComplete,
  onZoomRadar,
}: LegendaryRevealStageProps) {
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [subPhase, setSubPhase] = useState<RevealSubPhase>('focus');
  const [isRevealed, setIsRevealed] = useState<boolean>(false);
  const timersRef = useRef<number[]>([]);

  const { card } = item;
  const isS = card.rarity === 'S';
  const isF = card.rarity === 'F';
  const sfxRarity: 'S' | 'F' = isS ? 'S' : 'F';
  const rarityLabel = RARITY_META[card.rarity]?.label ?? card.rarity;

  const clearScheduledTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  useEffect(() => {
    clearScheduledTimers();
    playLegendaryBuildUp(sfxRarity);

    const timers: number[] = [];
    for (let idx = 0; idx < 6; idx += 1) {
      const startAt = idx * STEP_TOTAL_MS;
      timers.push(
        window.setTimeout(() => {
          setStepIndex(idx);
          setSubPhase('focus');
          playLegendaryStep(idx, sfxRarity);
        }, startAt),
      );
      timers.push(
        window.setTimeout(() => {
          setSubPhase('landed');
        }, startAt + FOCUS_DURATION_MS),
      );
    }

    timers.push(
      window.setTimeout(() => {
        setIsRevealed(true);
        playLegendaryBurst(sfxRarity);
      }, 6 * STEP_TOTAL_MS),
    );

    timersRef.current = timers;

    return () => {
      clearScheduledTimers();
    };
  }, [item.id, sfxRarity]);

  const stepValues = [
    card.gender,
    card.era,
    card.civilization,
    card.occupation,
    isS ? `${card.domainName ?? '领域排名'} #${card.domainRank ?? 1}` : `综合评分 ${card.totalScore}`,
    card.name,
  ] as const;

  const handleSkip = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!isRevealed) {
      clearScheduledTimers();
      setIsRevealed(true);
      playLegendaryBurst(sfxRarity);
    } else {
      onComplete();
    }
  };

  const isSlotLanded = (idx: number) =>
    isRevealed || stepIndex > idx || (stepIndex === idx && subPhase === 'landed');

  return (
    <div
      onClick={() => {
        if (isRevealed) onComplete();
      }}
      data-testid="legendary-reveal-overlay"
      data-rarity={card.rarity}
      role="dialog"
      aria-modal="true"
      aria-label={`${rarityLabel}级名人专属揭晓`}
      className="font-sans-ui fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-black p-4"
    >
      {/* 极微弱幕布氛围光晕：仅作用于揭晓或极暗衬底，不显露任何边框或轮廓 */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
          isRevealed ? 'opacity-100' : 'opacity-25'
        } ${isF ? 'legendary-aura-f' : 'legendary-aura-s'}`}
      />

      {/* 里程碑提示标签 */}
      {item.source === 'milestone' && (
        <div className="relative z-20 mb-3 inline-flex items-center gap-1.5 rounded-[7px] border border-sky-300/40 bg-sky-400/15 px-3.5 py-1 text-xs font-semibold text-sky-100">
          <Sparkles className="h-3.5 w-3.5 text-amber-300" />
          <span>lv.{item.milestoneLevel ?? 10} 里程碑必得「神」级名人</span>
        </div>
      )}

      {/* 主舞台：纯黑底无边框无细线无小字居中落位 / 强收缩回弹+直角破屏光效显形 */}
      {!isRevealed ? (
        <LayoutGroup id={`lg-${item.id}`}>
          <div className="relative z-10 flex w-full max-w-[400px] items-center justify-center">
            {/* 不可见 2:3 虚拟定位区（严禁任何边框、细线、背景块、剪影或左上角“神/区”） */}
            <div className="human-card-shell relative w-[min(84vw,380px)] p-[3.5px]">
              <div className="relative flex h-full w-full flex-col pt-[2.6cqw] pb-[1.3cqw] text-white">
                {/* 1. 顶部虚拟落位：性别 / 时代 / 国家文明 / 职业 */}
                <div className="mx-[4.0cqw] grid grid-cols-4 gap-[1cqw] pb-[1.2cqw] text-center text-[3.4cqw] font-bold">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="flex min-h-[4.6cqw] items-center justify-center px-[0.6cqw]"
                      data-testid={`legendary-target-slot-${idx}`}
                    >
                      {isSlotLanded(idx) && (
                        <motion.span
                          layoutId={`legendary-slot-${item.id}-${idx}`}
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="truncate text-white"
                        >
                          {stepValues[idx]}
                        </motion.span>
                      )}
                    </div>
                  ))}
                </div>

                {/* 2. 右上角评分/排名 & 左下角人名虚拟落位 */}
                <div className="flex flex-1 flex-col justify-between px-[4.0cqw] pt-[3cqw] pb-[4.5cqw]">
                  <div className="flex items-start justify-end">
                    <div
                      className="flex min-h-[14cqw] min-w-[26cqw] flex-col items-end justify-center px-2 text-right"
                      data-testid="legendary-target-slot-4"
                    >
                      {isSlotLanded(4) && (
                        <motion.span
                          layoutId={`legendary-slot-${item.id}-4`}
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="text-[5.2cqw] font-black leading-none tracking-tight text-white tabular-nums"
                        >
                          {stepValues[4]}
                        </motion.span>
                      )}
                    </div>
                  </div>

                  <div
                    className="flex min-h-[13cqw] items-center px-2"
                    data-testid="legendary-target-slot-5"
                  >
                    {isSlotLanded(5) && (
                      <motion.span
                        layoutId={`legendary-slot-${item.id}-5`}
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="truncate text-[8.4cqw] font-black text-white"
                      >
                        {card.name}
                      </motion.span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 中央大号粗无衬线黑体居中落位特写（严禁小字标签与边框） */}
            {subPhase === 'focus' && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
                <motion.div
                  layoutId={`legendary-slot-${item.id}-${stepIndex}`}
                  initial={{ opacity: 0, scale: 0.78 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.18 }}
                  data-testid="legendary-center-spotlight"
                  className="font-sans-ui flex max-w-[92%] items-center justify-center px-4 text-center"
                >
                  <span className="text-4xl font-black tracking-tight text-white tabular-nums sm:text-5xl">
                    {stepValues[stepIndex]}
                  </span>
                </motion.div>
              </div>
            )}
          </div>
        </LayoutGroup>
      ) : (
        /* 完整显形阶段：全屏直角扩散光效（冲出屏幕外） + 强收缩后猛烈回弹过冲卡面 */
        <>
          <div
            aria-hidden="true"
            data-testid="legendary-burst-layer"
            className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden"
          >
            <div
              data-testid="legendary-burst-rect"
              className={`aspect-[2/3] w-[min(86vw,390px)] rounded-none ${
                isF ? 'legendary-burst-f' : 'legendary-burst-s'
              }`}
            />
          </div>

          <div
            className="relative z-20 flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
            data-testid="legendary-full-card-stage"
          >
            <motion.div
              initial={{ scale: 0.75, opacity: 0.25 }}
              animate={{ scale: [0.75, 1.055, 1], opacity: [0.25, 1, 1] }}
              transition={{ duration: 0.52, times: [0, 0.56, 1], ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-[min(86vw,390px)]"
            >
              {card.isNew && (
                <span
                  data-testid="legendary-new-badge"
                  className="pointer-events-none absolute left-0 bottom-[calc(100%+2px)] z-30 inline-flex items-center justify-center rounded-none bg-amber-400 px-1.5 py-0.5 text-xs font-bold leading-none text-[#1a1a1a] opacity-80"
                >
                  新
                </span>
              )}
              <HumanCardView
                card={card}
                onZoomRadar={onZoomRadar}
                enableTilt={true}
              />
            </motion.div>

            <button
              type="button"
              onClick={onComplete}
              data-testid="legendary-continue-btn"
              className={`relative z-10 mt-5 cursor-pointer rounded-[7px] border px-6 py-2 text-xs font-semibold tracking-wide ${
                isS
                  ? 'border-sky-300/60 bg-sky-500/25 text-white hover:bg-sky-500/40'
                  : 'border-white/40 bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              收下此卡 · 继续
            </button>
          </div>
        </>
      )}

      {/* 右下角低调“跳过动画”按钮 */}
      <button
        type="button"
        onClick={handleSkip}
        data-testid="skip-legendary-btn"
        className="fixed right-5 bottom-5 z-30 inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-white/18 bg-white/8 px-3.5 py-1.5 text-xs font-medium text-white/75 hover:bg-white/18 hover:text-white"
      >
        <FastForward className="h-3.5 w-3.5" />
        <span>{isRevealed ? '继续' : '跳过动画'}</span>
      </button>
    </div>
  );
}

export function LegendaryRevealOverlay({
  item,
  onComplete,
  onZoomRadar,
}: LegendaryRevealOverlayProps) {
  if (!item) {
    return null;
  }

  const overlay = (
    <AnimatePresence>
      <LegendaryRevealStage
        key={item.id}
        item={item}
        onComplete={onComplete}
        onZoomRadar={onZoomRadar}
      />
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay;
}
