import { useEffect, useState, type MouseEvent } from 'react';
import { motion, useMotionTemplate, useMotionValue, useSpring } from 'framer-motion';
import { resolveCardPortraitUrl } from '../../services/celebrityLoader';
import { HumanCard, RARITY_META, Rarity } from '../../types/card';
import { CelebrityPortrait } from './CelebrityPortrait';
import { RadarChartBox } from './RadarChartBox';
import { WoodcutPortrait } from './WoodcutPortrait';

interface HumanCardViewProps {
  card: HumanCard;
  onZoomRadar?: (card: HumanCard) => void;
  onClick?: (card: HumanCard) => void;
  enableTilt?: boolean;
  showNewBadge?: boolean;
  className?: string;
}

const FRAME_CLASS_MAP: Readonly<Record<Rarity, string>> = {
  F: 'rarity-frame-F',
  D: 'rarity-frame-D',
  C: 'rarity-frame-C',
  B: 'rarity-frame-B',
  A: 'rarity-frame-A',
  S: 's-card-prism-ring',
};

function getChineseNameFontSizeClass(name: string): string {
  const len = Array.from(name).length;
  if (len <= 4) return 'text-[9.4cqw]';
  if (len <= 6) return 'text-[8.0cqw]';
  if (len <= 8) return 'text-[6.8cqw]';
  return 'text-[5.8cqw]';
}

function formatQuotedBio(bio: string): string {
  const trimmed = bio.trim();
  const stripped = trimmed.replace(/^[“"「]+|[”"」]+$/g, '');
  return `“${stripped}”`;
}

function formatLifespanLine(card: HumanCard): string {
  if (card.deathDate === null) {
    return `${card.birthDate} | ${card.ageDisplay}`;
  }
  const base = `${card.birthDate} ~ ${card.deathDate} | ${card.ageDisplay}`;
  return card.remainingLifespan ? `${base} | ${card.remainingLifespan}` : base;
}

function renderChineseName(name: string) {
  if (!name.includes('·')) {
    return name;
  }
  const parts = name.split('·');
  return parts.map((part, idx) => (
    <span key={`${part}-${idx}`}>
      {part}
      {idx < parts.length - 1 && (
        <span
          className="font-sans-ui inline-flex w-[0.333em] items-center justify-center overflow-visible align-baseline leading-none"
          data-testid="card-name-dot"
        >
          ·
        </span>
      )}
    </span>
  ));
}

interface CelebrityPortraitBoxProps {
  card: HumanCard;
}

function CelebrityPortraitBox({ card }: CelebrityPortraitBoxProps) {
  const [failedPath, setFailedPath] = useState<string | null>(null);
  const src = resolveCardPortraitUrl(card);
  const showImage = Boolean(src && failedPath !== src);

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* 彩色历史参考 SVG 肖像底图（若外部 .webp 加载失败或未放入时兜底展示） */}
      <CelebrityPortrait card={card} />

      {showImage && src && (
        <img
          key={src}
          src={src}
          alt={card.name}
          decoding="async"
          onError={() => setFailedPath(src)}
          className="absolute inset-0 z-10 block h-full w-full object-cover"
        />
      )}
    </div>
  );
}

export function HumanCardView({
  card,
  onZoomRadar,
  onClick,
  enableTilt = true,
  showNewBadge = false,
  className = '',
}: HumanCardViewProps) {
  const meta = RARITY_META[card.rarity];
  const isDark = meta.isDark;
  const isS = card.rarity === 'S';

  const [supportsFineHover, setSupportsFineHover] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    setSupportsFineHover(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setSupportsFineHover(event.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const tiltActive = enableTilt && supportsFineHover;

  const rotateXRaw = useMotionValue(0);
  const rotateYRaw = useMotionValue(0);
  const sheenX = useMotionValue(50);
  const sheenY = useMotionValue(50);

  const rotateX = useSpring(rotateXRaw, { stiffness: 260, damping: 22 });
  const rotateY = useSpring(rotateYRaw, { stiffness: 260, damping: 22 });
  const holoSpotlight = useMotionTemplate`radial-gradient(circle at ${sheenX}% ${sheenY}%, rgba(255,255,255,0.56) 0%, rgba(56,189,248,0.24) 26%, rgba(244,114,182,0.18) 46%, rgba(250,204,21,0.12) 62%, transparent 76%)`;

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!tiltActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    rotateXRaw.set((0.5 - py) * 9);
    rotateYRaw.set((px - 0.5) * 9);
    sheenX.set(px * 100);
    sheenY.set(py * 100);
  };

  const handleMouseLeave = () => {
    if (!tiltActive) return;
    rotateXRaw.set(0);
    rotateYRaw.set(0);
    sheenX.set(50);
    sheenY.set(50);
  };

  const inkBorder = isDark ? 'border-white/80' : 'border-[#2d2d2d]';
  const innerRimBorder = isDark
    ? 'border-white/30'
    : card.rarity === 'D'
      ? 'border-slate-500/35'
      : card.rarity === 'C'
        ? 'border-blue-600/40'
        : card.rarity === 'B'
          ? 'border-purple-600/40'
          : card.rarity === 'A'
            ? 'border-amber-600/45'
            : 'border-sky-500/45';

  return (
    <motion.div
      style={
        tiltActive
          ? { rotateX, rotateY, transformPerspective: 900 }
          : undefined
      }
      whileHover={tiltActive ? { y: -4 } : undefined}
      transition={{ duration: 0.2 }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={() => onClick?.(card)}
      data-testid={`human-card-${card.rarity}`}
      data-rarity={card.rarity}
      className={`human-card-shell font-sans-ui relative w-full select-none rounded-[7px] p-[3.5px] ${
        FRAME_CLASS_MAP[card.rarity]
      } ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {/* 卡面纸张本体 */}
      <div
        className={`relative flex h-full w-full flex-col overflow-hidden rounded-[4.5px] ${
          isDark ? 'card-paper-dark' : 'card-paper-light'
        }`}
      >
        {/* 典藏双线/切角内框 */}
        <div
          className={`pointer-events-none absolute inset-[1.3cqw] z-20 rounded-[2px] border ${innerRimBorder}`}
        >
          <span className={`absolute -top-[1px] -left-[1px] h-[2.1cqw] w-[2.1cqw] border-t-2 border-l-2 ${inkBorder} opacity-55`} />
          <span className={`absolute -top-[1px] -right-[1px] h-[2.1cqw] w-[2.1cqw] border-t-2 border-r-2 ${inkBorder} opacity-55`} />
          <span className={`absolute -bottom-[1px] -left-[1px] h-[2.1cqw] w-[2.1cqw] border-b-2 border-l-2 ${inkBorder} opacity-55`} />
          <span className={`absolute -bottom-[1px] -right-[1px] h-[2.1cqw] w-[2.1cqw] border-b-2 border-r-2 ${inkBorder} opacity-55`} />
        </div>

        {/* S 卡常驻全息彩虹扫光 + 3D 悬停聚光覆层 */}
        {isS && (
          <>
            <div
              aria-hidden="true"
              className="s-holo-sweep pointer-events-none absolute inset-0 z-10"
            />
            <motion.div
              aria-hidden="true"
              className="s-holo-sheen pointer-events-none absolute inset-0 z-10 opacity-90"
              style={{ backgroundImage: holoSpotlight }}
            />
          </>
        )}

        {/* 卡面内容区：统一 gutter = 3.2cqw；L 线与编号及右侧所有元素整体右移至 x = 4.4cqw */}
        <div className="relative z-10 flex h-full w-full flex-col pt-[2.6cqw] pb-[1.3cqw]">
          {/* 1. 顶部信息栏 [中号 无衬线 + 通栏横线] */}
          <header
            className={`relative mx-[4.0cqw] flex items-center justify-between border-b pb-[1.2cqw] text-[3.6cqw] font-medium leading-none tracking-tight ${inkBorder}`}
          >
            <span className="truncate px-[0.7cqw]">{card.gender}</span>
            <span aria-hidden="true" className="opacity-45">|</span>
            <span className="truncate px-[0.7cqw]">{card.era}</span>
            <span aria-hidden="true" className="opacity-45">|</span>
            <span className="truncate px-[0.7cqw]">{card.civilization}</span>
            <span aria-hidden="true" className="opacity-45">|</span>
            <span className="truncate px-[0.7cqw]">{card.occupation}</span>

            {showNewBadge && card.isNew && (
              <span
                data-testid="card-new-badge"
                className={`pointer-events-none absolute left-0 top-[calc(100%+2px)] z-30 inline-flex items-center justify-center rounded-none px-[1.2cqw] py-[0.55cqw] text-[3.6cqw] font-bold leading-none opacity-80 ${
                  isDark ? 'bg-white text-[#17171C]' : 'bg-[#1a1a1a] text-white'
                }`}
              >
                新
              </span>
            )}
          </header>

          {/* 2. 主体 + L 型线框架（L 竖线中线位于 x = 3.4 + 1.0 = 4.4cqw；右侧天赋框右边界于 right = 4.0cqw） */}
          <div className="relative flex flex-1 min-h-0 flex-col pl-[3.4cqw] pr-[4.0cqw]">
            <div className="relative flex flex-1 min-h-0 flex-col">
              {/* Row 1：稀有度文字底部与评分/排名数字底部对齐（此区域不画 L 线，L 线顶端对齐简介顶部） */}
              <div className="flex flex-1 min-h-[14cqw] items-stretch pt-[2.2cqw]">
                <div className="w-[2.0cqw] shrink-0" aria-hidden="true" />

                <div className="flex min-w-0 flex-1 items-end justify-between pb-[5.2cqw]">
                  <div
                    aria-label={`稀有度 ${meta.label}`}
                    className="-ml-[2.0cqw] flex flex-col items-center gap-[0.25cqw] text-[3.7cqw] font-semibold leading-[1.08]"
                    style={{ color: isDark ? '#ffffff' : meta.accentColor }}
                    data-testid="card-rarity-label"
                  >
                    {meta.verticalChars.map((ch, idx) => (
                      <span key={`${ch}-${idx}`}>{ch}</span>
                    ))}
                  </div>

                  <div className="flex shrink-0 flex-col items-end text-right">
                    <span className="text-[2.85cqw] font-medium leading-tight opacity-85">
                      {isS ? (card.domainName ?? '领域排名') : '综合评分'}
                    </span>
                    <span
                      className={`mt-[0.25cqw] text-[10.8cqw] font-bold leading-[0.9] tracking-tight tabular-nums ${
                        isS ? 's-rank-prism-text' : ''
                      }`}
                      data-testid="card-rank-score"
                    >
                      {isS ? `#${card.domainRank ?? 1}` : card.totalScore}
                    </span>
                  </div>
                </div>
              </div>

              {/* Row 2 + Row 3 共用唯一一体式 L 型边框：顶端严格齐平简介顶部，底边与左侧严格同粗 (1px border-l border-b)，右端严格齐平天赋栏/六维图右侧 */}
              <div className="relative flex flex-col">
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 right-0 left-[1.0cqw] border-l border-b ${inkBorder}`}
                  data-testid="card-l-frame"
                />

                {/* Row 2：简介 + [3:4 画像 | 天赋栏(6格)+1gutter+六维图] */}
                <div className="flex items-stretch">
                  <div className="w-[2.0cqw] shrink-0" aria-hidden="true" />

                  <div className="flex min-w-0 flex-1 flex-col pl-[1.6cqw]">
                    {/* 一句话简介（顶部与 L 竖线顶端严格齐平） */}
                    <div className="flex gap-[3.2cqw]">
                      <div className="min-w-0 flex-1">
                        <p
                          className="mb-[0.95cqw] line-clamp-2 text-[2.7cqw] leading-[1.16] opacity-90"
                          data-testid="card-bio"
                        >
                          {formatQuotedBio(card.shortBio)}
                        </p>
                      </div>
                      <div className="w-[35%] shrink-0" aria-hidden="true" />
                    </div>

                    {/* 画像与天赋/六维图主对齐区（统一 gutter = 3.2cqw） */}
                    <div className="flex items-stretch gap-[3.2cqw]">
                      <div
                        className={`relative isolate aspect-[3/4] min-w-0 flex-1 overflow-hidden border ${inkBorder} ${
                          isDark ? 'bg-[#111116]' : 'bg-[#e7e7e5]'
                        }`}
                        data-testid="card-portrait-box"
                      >
                        {card.isCelebrity ? (
                          <CelebrityPortraitBox card={card} />
                        ) : (
                          <WoodcutPortrait
                            seed={card.woodcutSeed ?? 1001}
                            gender={card.gender}
                            era={card.era}
                          />
                        )}
                      </div>

                      {/* 右侧天赋栏：顶部与画像顶部对齐，6格均分填满至 [六维图顶部 - 1 gutter] */}
                      <div className="flex w-[35%] shrink-0 flex-col">
                        <div
                          className="grid min-h-0 flex-1 grid-rows-6 gap-[0.85cqw]"
                          data-testid="card-talents-list"
                        >
                          {card.talents.slice(0, 6).map((talent, index) => {
                            const isSTalent = talent.grade === 'S';
                            const sTalentColor = isDark ? '#ffffff' : meta.accentColor;
                            return (
                              <div
                                key={`${talent.name}-${index}`}
                                className={`flex items-center justify-between gap-[0.8cqw] border px-[1.3cqw] leading-none ${inkBorder}`}
                              >
                                <span
                                  className="min-w-0 truncate text-[3.0cqw] font-medium"
                                  style={isSTalent ? { color: sTalentColor } : undefined}
                                >
                                  {talent.name}
                                </span>
                                <span
                                  className="shrink-0 text-[3.15cqw] font-bold"
                                  style={isSTalent ? { color: sTalentColor } : undefined}
                                >
                                  {talent.grade}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        <div className="mt-[3.2cqw] shrink-0">
                          <RadarChartBox
                            stats={card.stats}
                            rarity={card.rarity}
                            onZoom={() => onZoomRadar?.(card)}
                            interactive={Boolean(onZoomRadar)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Row 3：下部身份区块（距画像底部 1 gutter = 3.2cqw；英文名与生卒左对齐，中文名左移 ~5px，间隔点缩小紧凑） */}
                <div className="flex items-stretch">
                  <div className="w-[2.0cqw] shrink-0" aria-hidden="true" />

                  <div className="min-w-0 flex-1 pl-[1.6cqw] pt-[3.2cqw] pb-[1.35cqw]">
                    <p
                      className="truncate text-[3.0cqw] font-medium leading-[1.22] opacity-85"
                      data-testid="card-original-name"
                    >
                      {card.originalName}
                    </p>
                    <h2
                      className={`font-songti-name -ml-[1.4cqw] translate-x-[2px] mt-[0.4cqw] truncate font-bold leading-[1.06] tracking-tight ${getChineseNameFontSizeClass(
                        card.name,
                      )}`}
                      data-testid="card-chinese-name"
                    >
                      {renderChineseName(card.name)}
                    </h2>
                    <p
                      className="mt-[0.55cqw] truncate text-[2.65cqw] leading-[1.22] opacity-85 tabular-nums"
                      data-testid="card-lifespan-line"
                    >
                      {formatLifespanLine(card)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* 3. 最底部 L 线外：高度严格为 1 gutter (3.2cqw)，直抵下方稀有度彩色细线边框；12 位编号在其中垂直居中且与天赋栏/六维图右对齐 */}
            <footer
              className="flex h-[3.2cqw] items-center justify-end text-right text-[2.25cqw] leading-none tracking-[0.06em] opacity-40 tabular-nums"
              data-testid="card-serial-footer"
            >
              {card.serialNumber}
            </footer>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
