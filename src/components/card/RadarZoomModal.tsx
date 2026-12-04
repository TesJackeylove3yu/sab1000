import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { CORE_STAT_AXES, HumanCard, RARITY_META } from '../../types/card';

interface RadarZoomModalProps {
  card: HumanCard | null;
  onClose: () => void;
}

function vertexCoord(index: number, ratio: number, cx: number, cy: number, radius: number): { x: number; y: number } {
  const angle = (-Math.PI / 2) + (index * Math.PI) / 3;
  return {
    x: cx + Math.cos(angle) * radius * ratio,
    y: cy + Math.sin(angle) * radius * ratio,
  };
}

export function RadarZoomModal({ card, onClose }: RadarZoomModalProps) {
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

  const meta = card ? RARITY_META[card.rarity] : null;
  const isDark = meta?.isDark ?? false;

  const cx = 180;
  const cy = 165;
  const maxRadius = 104;
  const labelRadius = 136;

  const maxScale = card
    ? Math.max(
        100,
        card.stats.physique,
        card.stats.intellect,
        card.stats.appearance,
        card.stats.wealth,
        card.stats.fame,
        card.stats.luck,
      )
    : 100;

  return (
    <AnimatePresence>
      {card && meta && (
        <motion.div
          key="radar-zoom-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          data-testid="radar-zoom-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`${card.name} 六维属性详情`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 6 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full max-w-[420px] rounded-xl border p-5 shadow-2xl ${
              isDark
                ? 'border-zinc-500/60 bg-[#17171C] text-white'
                : 'border-slate-300 bg-[#FAFAFA] text-[#2d2d2d]'
            }`}
            data-testid="radar-zoom-panel"
          >
            <div className="flex items-start justify-between border-b pb-3 border-current/15">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-songti-name text-2xl font-bold leading-none">
                    {card.name}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                      isDark ? 'bg-white/15 text-white' : 'bg-slate-900/10 text-[#2d2d2d]'
                    }`}
                  >
                    {meta.label}
                  </span>
                </div>
                <p className="mt-1 text-xs opacity-70">
                  {card.rarity === 'S'
                    ? `${card.domainName ?? '领域排名'} #${card.domainRank ?? 1} · 六维数值档案`
                    : `综合评分 ${card.totalScore} · 六维数值档案`}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭六维图弹窗"
                className={`cursor-pointer rounded-[7px] p-1.5 transition-colors ${
                  isDark ? 'hover:bg-white/15 text-white/80' : 'hover:bg-black/10 text-[#2d2d2d]/75'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="my-2 flex justify-center">
              <svg viewBox="0 0 360 330" className="w-full max-w-[340px]">
                {/* 五档参考刻度六边形 */}
                {[0.2, 0.4, 0.6, 0.8, 1].map((ratio) => {
                  const pts = CORE_STAT_AXES.map((_, idx) => {
                    const p = vertexCoord(idx, ratio, cx, cy, maxRadius);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  }).join(' ');
                  return (
                    <polygon
                      key={ratio}
                      points={pts}
                      fill="none"
                      stroke={isDark ? 'rgba(255,255,255,0.2)' : 'rgba(45,45,45,0.18)'}
                      strokeWidth={ratio === 1 ? '1.3' : '0.9'}
                    />
                  );
                })}

                {/* 轴线 */}
                {CORE_STAT_AXES.map((axis, idx) => {
                  const end = vertexCoord(idx, 1, cx, cy, maxRadius);
                  return (
                    <line
                      key={axis.key}
                      x1={cx}
                      y1={cy}
                      x2={end.x.toFixed(1)}
                      y2={end.y.toFixed(1)}
                      stroke={isDark ? 'rgba(255,255,255,0.22)' : 'rgba(45,45,45,0.22)'}
                      strokeWidth="1"
                    />
                  );
                })}

                {/* 属性填充多边形 */}
                <polygon
                  points={CORE_STAT_AXES.map((axis, idx) => {
                    const ratio = Math.max(0.06, Math.min(1, card.stats[axis.key] / maxScale));
                    const p = vertexCoord(idx, ratio, cx, cy, maxRadius);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  }).join(' ')}
                  fill={meta.radarFill}
                  stroke={meta.radarStroke}
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                />

                {/* 顶点圆点 */}
                {CORE_STAT_AXES.map((axis, idx) => {
                  const ratio = Math.max(0.06, Math.min(1, card.stats[axis.key] / maxScale));
                  const p = vertexCoord(idx, ratio, cx, cy, maxRadius);
                  return (
                    <circle
                      key={axis.key}
                      cx={p.x.toFixed(1)}
                      cy={p.y.toFixed(1)}
                      r="3.8"
                      fill={meta.radarStroke}
                      stroke={isDark ? '#17171C' : '#FAFAFA'}
                      strokeWidth="1.4"
                    />
                  );
                })}

                {/* 六维标签与数值 */}
                {CORE_STAT_AXES.map((axis, idx) => {
                  const pos = vertexCoord(idx, 1, cx, cy, labelRadius);
                  const value = card.stats[axis.key];
                  return (
                    <g key={axis.key} transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}>
                      <text
                        x="0"
                        y="-4"
                        textAnchor="middle"
                        fill={isDark ? '#e4e4e7' : '#3f3f46'}
                        fontSize="13"
                        fontWeight="600"
                        className="font-sans-ui"
                      >
                        {axis.label}
                      </text>
                      <text
                        x="0"
                        y="13"
                        textAnchor="middle"
                        fill={isDark ? '#ffffff' : '#111827'}
                        fontSize="14"
                        fontWeight="700"
                        className="font-sans-ui"
                      >
                        {value}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              {CORE_STAT_AXES.map((axis) => (
                <div
                  key={axis.key}
                  className={`rounded-md border px-2 py-1.5 ${
                    isDark ? 'border-white/15 bg-white/5' : 'border-black/10 bg-black/[0.03]'
                  }`}
                >
                  <span className="opacity-70">{axis.label}</span>
                  <span className="ml-1.5 font-bold tabular-nums">{card.stats[axis.key]}</span>
                </div>
              ))}
            </div>

            <p className="mt-3 text-center text-[11px] opacity-55">
              点击弹窗外任意空白处关闭并返回卡面
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
