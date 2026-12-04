import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { FastForward, Sparkles } from 'lucide-react';
import { playLegendaryBuildUp, playLegendaryBurst, playLegendaryStep } from '../../services/sfx';
import { LegendaryRevealItem } from '../../store/useGameStore';
import { HumanCard } from '../../types/card';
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

const STEP_LABELS = [
  '性别',
  '时代',
  '国家 / 文明',
  '职业',
  '评价',
  '名讳',
] as const;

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
  const rarity = card.rarity === 'F' ? 'F' : 'S';
  const isS = rarity === 'S';

  const clearScheduledTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  };

  useEffect(() => {
    clearScheduledTimers();
    playLegendaryBuildUp(rarity);

    const timers: number[] = [];
    for (let idx = 0; idx < 6; idx += 1) {
      const startAt = idx * STEP_TOTAL_MS;
      timers.push(
        window.setTimeout(() => {
          setStepIndex(idx);
          setSubPhase('focus');
          playLegendaryStep(idx, rarity);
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
        playLegendaryBurst(rarity);
      }, 6 * STEP_TOTAL_MS),
    );

    timersRef.current = timers;

    return () => {
      clearScheduledTimers();
    };
  }, [item.id, rarity]);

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
      playLegendaryBurst(rarity);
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
      aria-label={`${isS ? '神' : '区'}级名人专属揭晓`}
      className="font-sans-ui fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#040711]/96 p-4 backdrop-blur-md"
    >
      {/* 幕布氛围光晕：神卡炫彩微光 / 区卡冷冽黑白暗影 */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${
          isS ? 'legendary-aura-s' : 'legendary-aura-f'
        }`}
      />

      {/* 里程碑提示标签 */}
      {item.source === 'milestone' && (
        <div className="relative z-20 mb-3 inline-flex items-center gap-1.5 rounded-[7px] border border-sky-300/40 bg-sky-400/15 px-3.5 py-1 text-xs font-semibold text-sky-100">
          <Sparkles className="h-3.5 w-3.5 text-amber-300" />
          <span>lv.{item.milestoneLevel ?? 10} 里程碑必得「神」级名人</span>
        </div>
      )}

      {/* 主舞台：逐项飞入落位轮廓卡 / 完整点亮卡面 */}
      {!isRevealed ? (
        <LayoutGroup id={`lg-${item.id}`}>
          <div className="relative z-10 flex w-full max-w-[400px] items-center justify-center">
            {/* 2:3 暗场轮廓卡底框 */}
            <div
              className={`human-card-shell relative w-[min(84vw,380px)] overflow-hidden rounded-[8px] border-2 p-[3.5px] ${
                isS
                  ? 'border-sky-300/50 bg-slate-900/55 shadow-[0_0_55px_-10px_rgba(56,189,248,0.45)]'
                  : 'border-zinc-400/45 bg-black/75 shadow-[0_0_55px_-10px_rgba(255,255,255,0.22)]'
              }`}
            >
              <div className="relative flex h-full w-full flex-col rounded-[5px] bg-[#090d1a]/80 pt-[2.6cqw] pb-[1.3cqw] text-white">
                {/* 1. 顶部栏：性别 | 时代 | 国家/文明 | 职业 */}
                <header className="mx-[4.0cqw] grid grid-cols-4 gap-[1cqw] border-b border-white/25 pb-[1.2cqw] text-center text-[3.4cqw] font-medium">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="flex min-h-[4.6cqw] items-center justify-center rounded border border-dashed border-white/15 px-[0.6cqw]"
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
                </header>

                {/* 2. 右上角：领域排名 (#N) / 综合评分 */}
                <div className="flex flex-1 flex-col justify-between px-[4.0cqw] pt-[3cqw] pb-[4.5cqw]">
                  <div className="flex items-start justify-between">
                    <span
                      className={`rounded border px-2 py-0.5 text-[3.1cqw] font-bold ${
                        isS
                          ? 'border-sky-300/50 bg-sky-400/15 text-sky-200'
                          : 'border-white/35 bg-white/10 text-zinc-200'
                      }`}
                    >
                      {isS ? '神' : '区'}
                    </span>

                    <div
                      className="flex min-h-[14cqw] min-w-[26cqw] flex-col items-end justify-center rounded border border-dashed border-white/15 px-2 text-right"
                      data-testid="legendary-target-slot-4"
                    >
                      {isSlotLanded(4) && (
                        <motion.div
                          layoutId={`legendary-slot-${item.id}-4`}
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="flex flex-col items-end"
                        >
                          <span className="text-[2.6cqw] opacity-80">
                            {isS ? (card.domainName ?? '领域排名') : '综合评分'}
                          </span>
                          <span
                            className={`text-[8.6cqw] font-bold leading-none tabular-nums ${
                              isS ? 's-rank-prism-text' : 'text-white'
                            }`}
                          >
                            {isS ? `#${card.domainRank ?? 1}` : card.totalScore}
                          </span>
                        </motion.div>
                      )}
                    </div>
                  </div>

                  {/* 中部人物神秘剪影占位 */}
                  <div className="my-auto flex items-center justify-center">
                    <div className="h-[24cqw] w-[18cqw] rounded border border-white/10 bg-white/[0.03]" />
                  </div>

                  {/* 3. 左下角：中文名字（唯一宋体） */}
                  <div
                    className="flex min-h-[13cqw] items-center rounded border border-dashed border-white/15 px-2"
                    data-testid="legendary-target-slot-5"
                  >
                    {isSlotLanded(5) && (
                      <motion.span
                        layoutId={`legendary-slot-${item.id}-5`}
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="font-songti-name truncate text-[8.4cqw] font-bold text-white"
                      >
                        {card.name}
                      </motion.span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 中央聚焦悬浮特写层（0.45s 居中停留后切到 landed 触发 layoutId 飞入卡槽） */}
            {subPhase === 'focus' && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
                <motion.div
                  layoutId={`legendary-slot-${item.id}-${stepIndex}`}
                  initial={{ opacity: 0, scale: 0.72 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.2 }}
                  data-testid="legendary-center-spotlight"
                  className={`flex max-w-[90%] flex-col items-center rounded-2xl border px-6 py-4 text-center backdrop-blur-md ${
                    isS
                      ? 'border-sky-300/60 bg-slate-950/90 shadow-[0_0_50px_rgba(56,189,248,0.55)]'
                      : 'border-white/45 bg-black/92 shadow-[0_0_45px_rgba(255,255,255,0.28)]'
                  }`}
                >
                  <span className="mb-1 text-[11px] font-medium tracking-widest text-white/60">
                    {stepIndex === 4
                      ? isS
                        ? (card.domainName ?? '领域排名')
                        : '综合评分'
                      : STEP_LABELS[stepIndex]}
                  </span>
                  <span
                    className={
                      stepIndex === 5
                        ? 'font-songti-name text-3xl font-bold tracking-tight text-white sm:text-4xl'
                        : stepIndex === 4
                          ? `text-3xl font-bold tabular-nums sm:text-4xl ${
                              isS ? 's-rank-prism-text' : 'text-white'
                            }`
                          : 'text-2xl font-bold text-white sm:text-3xl'
                    }
                  >
                    {stepIndex === 4
                      ? isS
                        ? `#${card.domainRank ?? 1}`
                        : card.totalScore
                      : stepValues[stepIndex]}
                  </span>
                </motion.div>
              </div>
            )}
          </div>
        </LayoutGroup>
      ) : (
        /* 完整显形阶段：爆闪粒子冲击波 + 完整点亮 HumanCardView */
        <div
          className="relative z-20 flex flex-col items-center"
          onClick={(e) => e.stopPropagation()}
          data-testid="legendary-full-card-stage"
        >
          {/* 爆闪冲击波环 */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-12 z-0 rounded-full ${
              isS ? 'legendary-burst-s' : 'legendary-burst-f'
            }`}
          />

          <motion.div
            initial={{ scale: 0.9, opacity: 0.4 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 320, damping: 24 }}
            className="relative z-10 w-[min(86vw,390px)]"
          >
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
            className={`relative z-10 mt-5 cursor-pointer rounded-[7px] border px-6 py-2 text-xs font-semibold tracking-wide transition ${
              isS
                ? 'border-sky-300/60 bg-sky-500/25 text-white hover:bg-sky-500/40'
                : 'border-white/40 bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            收下此卡 · 继续
          </button>
        </div>
      )}

      {/* 右下角低调“跳过动画”按钮 */}
      <button
        type="button"
        onClick={handleSkip}
        data-testid="skip-legendary-btn"
        className="fixed right-5 bottom-5 z-30 inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-white/18 bg-white/8 px-3.5 py-1.5 text-xs font-medium text-white/75 transition hover:bg-white/18 hover:text-white"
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
