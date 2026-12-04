import { useId } from 'react';

interface WoodcutPortraitProps {
  seed: number;
  gender: string;
  era: string;
  inverted?: boolean;
  className?: string;
}

function createPrng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 超轻量化木刻/铜版画风 SVG 人物头像（节点数 < 20，干净明朗无面部脏阴影）
 */
export function WoodcutPortrait({
  seed,
  gender,
  era,
  inverted = false,
  className = '',
}: WoodcutPortraitProps) {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, '');
  const hatchBgId = `wc-bg-${safeId}`;

  const rand = createPrng(seed);
  const faceVariant = Math.floor(rand() * 3);
  const hairVariant = Math.floor(rand() * 4);
  const browVariant = Math.floor(rand() * 3);
  const mouthVariant = Math.floor(rand() * 3);
  const hasMustache = gender === '男' && rand() > 0.58;
  const hasGlasses = (era === '现代' || era === '当代' || era === '近代') && rand() > 0.65;

  const ink = inverted ? '#f4f4f5' : '#18181b';
  const paper = inverted ? '#111116' : '#f7f7f5';
  const mid = inverted ? '#27272a' : '#262629';

  const isFemale = gender === '女';
  const isClassicEra = era === '古代' || era === '唐代' || era === '战国' || era === '上古' || era === '古典';

  const facePaths = [
    'M50 62 C50 40, 100 40, 100 62 C102 86, 94 114, 75 118 C56 114, 48 86, 50 62 Z',
    'M49 60 C51 39, 99 39, 101 60 C102 89, 95 112, 75 119 C55 112, 48 89, 49 60 Z',
    'M52 61 C53 41, 97 41, 98 61 C99 88, 90 113, 75 117 C60 113, 51 88, 52 61 Z',
  ] as const;

  const hairPath = isFemale
    ? hairVariant % 2 === 0
      ? 'M44 68 C43 32, 107 32, 106 68 C110 92, 108 118, 98 124 L95 72 C88 53, 62 53, 55 72 L52 124 C42 118, 40 92, 44 68 Z'
      : 'M46 66 C45 34, 105 34, 104 66 C103 78, 99 78, 97 65 C87 50, 63 50, 53 65 C51 78, 47 78, 46 66 Z M60 36 C65 24, 85 24, 90 36 Z'
    : isClassicEra
      ? 'M47 64 C47 36, 103 36, 103 64 C96 52, 54 52, 47 64 Z M63 36 L66 22 L84 22 L87 36 Z'
      : hairVariant === 0
        ? 'M47 68 C45 36, 105 34, 103 68 C99 54, 86 48, 75 50 C63 48, 51 54, 47 68 Z'
        : hairVariant === 1
          ? 'M48 67 C46 31, 106 33, 102 67 C95 51, 56 50, 48 67 Z'
          : 'M48 66 C49 41, 101 41, 102 66 C94 56, 56 56, 48 66 Z';

  const collarPath = isClassicEra
    ? 'M56 128 L75 156 L94 128 M59 135 L82 172'
    : 'M53 128 L67 162 L75 148 L83 162 L97 128 M75 148 L75 198';

  const browY = browVariant === 0 ? 69 : browVariant === 1 ? 68 : 70;
  const mouthPaths = [
    'M66 99 Q75 103 84 99',
    'M67 100 L83 100',
    'M66 101 Q75 98 84 101',
  ] as const;

  return (
    <svg
      viewBox="0 0 150 200"
      className={`block h-full w-full ${className}`}
      role="img"
      aria-label="版画风人物肖像"
      data-testid="woodcut-portrait"
    >
      <defs>
        <pattern
          id={hatchBgId}
          width="6"
          height="6"
          patternTransform="rotate(35)"
          patternUnits="userSpaceOnUse"
        >
          <line x1="0" y1="0" x2="0" y2="6" stroke={ink} strokeWidth="1.1" strokeOpacity="0.32" />
        </pattern>
      </defs>

      {/* 背景暗场与版画斜线排线光影 */}
      <rect x="0" y="0" width="150" height="200" fill={mid} />
      <rect x="0" y="0" width="150" height="200" fill={`url(#${hatchBgId})`} />
      <path d="M0 0 L88 0 L52 140 L0 165 Z" fill={paper} fillOpacity="0.1" />

      {/* 肩部与服饰轮廓 */}
      <path
        d="M14 200 C18 152, 42 132, 62 128 L88 128 C108 132, 132 152, 136 200 Z"
        fill={ink}
        stroke={paper}
        strokeWidth="1.5"
      />
      <path d={collarPath} fill="none" stroke={paper} strokeWidth="1.8" strokeLinecap="round" />

      {/* 颈部（干净无阴影） */}
      <path d="M62 108 L88 108 L89 132 L61 132 Z" fill={paper} stroke={ink} strokeWidth="1.6" />

      {/* 面部底形（干净明朗，无脸部暗块阴影） */}
      <path d={facePaths[faceVariant] ?? facePaths[0]} fill={paper} stroke={ink} strokeWidth="2.1" />

      {/* 发型/帽冠 */}
      <path d={hairPath} fill={ink} stroke={ink} strokeWidth="1.5" strokeLinejoin="round" />

      {/* 眉眼五官 */}
      <path
        d={`M57 ${browY} Q64 ${browY - 3} 70 ${browY} M80 ${browY} Q86 ${browY - 3} 93 ${browY} M60 76 Q64 74 68 76 M82 76 Q86 74 90 76`}
        fill="none"
        stroke={ink}
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M75 74 L73 89 L78 90"
        fill="none"
        stroke={ink}
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={mouthPaths[mouthVariant] ?? mouthPaths[0]}
        fill="none"
        stroke={ink}
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {hasMustache && (
        <path
          d="M64 95 Q70 92 75 95 Q80 92 86 95"
          fill="none"
          stroke={ink}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      )}

      {hasGlasses && (
        <path
          d="M56 72 H71 V81 H56 Z M79 72 H94 V81 H79 Z M71 76 H79"
          fill="none"
          stroke={ink}
          strokeWidth="1.35"
        />
      )}
    </svg>
  );
}
