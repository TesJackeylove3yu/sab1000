import { memo } from 'react';
import { CORE_STAT_AXES, CoreStats, RARITY_META, Rarity } from '../../types/card';

interface RadarChartBoxProps {
  stats: CoreStats;
  rarity: Rarity;
  onZoom?: () => void;
  interactive?: boolean;
  className?: string;
}

function getRadarPoint(index: number, ratio: number, center: number, maxRadius: number): string {
  const angle = (-Math.PI / 2) + (index * Math.PI) / 3;
  const x = center + Math.cos(angle) * maxRadius * ratio;
  const y = center + Math.sin(angle) * maxRadius * ratio;
  return `${x.toFixed(1)},${y.toFixed(1)}`;
}

function buildHexagonPoints(ratio: number, center: number, maxRadius: number): string {
  return CORE_STAT_AXES.map((_, idx) => getRadarPoint(idx, ratio, center, maxRadius)).join(' ');
}

export const RadarChartBox = memo(function RadarChartBox({
  stats,
  rarity,
  onZoom,
  interactive = true,
  className = '',
}: RadarChartBoxProps) {
  const meta = RARITY_META[rarity];
  const isDark = meta.isDark;
  const center = 64;
  const maxRadius = 35;
  const labelRadius = 51;

  const maxValue = Math.max(
    100,
    stats.physique,
    stats.intellect,
    stats.appearance,
    stats.wealth,
    stats.fame,
    stats.luck,
  );

  const statPolygon = CORE_STAT_AXES.map((axis, idx) => {
    const normalized = Math.max(0.08, Math.min(1, stats[axis.key] / maxValue));
    return getRadarPoint(idx, normalized, center, maxRadius);
  }).join(' ');

  const inkColor = isDark ? 'rgba(255,255,255,0.86)' : '#2d2d2d';
  const gridColor = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(45,45,45,0.28)';

  const content = (
    <svg
      viewBox="0 0 128 128"
      className="block h-full w-full"
      aria-hidden="true"
    >
      {/* 同心六边形网格 */}
      {[0.5, 1].map((ring) => (
        <polygon
          key={ring}
          points={buildHexagonPoints(ring, center, maxRadius)}
          fill="none"
          stroke={gridColor}
          strokeWidth="0.9"
        />
      ))}

      {/* 六条轴线 */}
      {CORE_STAT_AXES.map((axis, idx) => {
        const angle = (-Math.PI / 2) + (idx * Math.PI) / 3;
        const x2 = center + Math.cos(angle) * maxRadius;
        const y2 = center + Math.sin(angle) * maxRadius;
        return (
          <line
            key={axis.key}
            x1={center}
            y1={center}
            x2={x2.toFixed(1)}
            y2={y2.toFixed(1)}
            stroke={gridColor}
            strokeWidth="0.85"
          />
        );
      })}

      {/* 数值面积多边形 */}
      <polygon
        points={statPolygon}
        fill={meta.radarFill}
        stroke={meta.radarStroke}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />

      {/* 六个顶点极小号中文标签：体质·智力·外貌·财富·名望·运气 */}
      {CORE_STAT_AXES.map((axis, idx) => {
        const angle = (-Math.PI / 2) + (idx * Math.PI) / 3;
        const lx = center + Math.cos(angle) * labelRadius;
        const ly = center + Math.sin(angle) * labelRadius + 3.2;
        return (
          <text
            key={axis.key}
            x={lx.toFixed(1)}
            y={ly.toFixed(1)}
            textAnchor="middle"
            fill={inkColor}
            fontSize="9.8"
            fontWeight="600"
            className="font-sans-ui"
          >
            {axis.label}
          </text>
        );
      })}
    </svg>
  );

  if (!interactive) {
    return (
      <div
        data-testid="radar-chart-box"
        className={`aspect-square w-full border p-[0.6cqw] ${
          isDark ? 'border-white/75 bg-white/[0.03]' : 'border-[#2d2d2d] bg-black/[0.015]'
        } ${className}`}
      >
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onZoom?.();
      }}
      aria-label="放大查看六维图"
      title="点击放大六维图"
      className={`group relative block aspect-square w-full cursor-pointer border p-[0.6cqw] transition-colors ${
        isDark
          ? 'border-white/75 bg-white/[0.03] hover:border-white hover:bg-white/[0.09]'
          : 'border-[#2d2d2d] bg-black/[0.015] hover:border-black hover:bg-black/[0.05]'
      } focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${className}`}
      data-testid="radar-chart-trigger"
    >
      {content}
      <span
        className={`pointer-events-none absolute right-[1cqw] bottom-[0.6cqw] text-[1.8cqw] font-medium opacity-0 transition-opacity group-hover:opacity-75 ${
          isDark ? 'text-white' : 'text-[#2d2d2d]'
        }`}
      >
        放大
      </span>
    </button>
  );
});
