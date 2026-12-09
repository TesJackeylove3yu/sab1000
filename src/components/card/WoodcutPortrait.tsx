import { memo, useId } from 'react';
import { CultureGroup, KnownCultureGroup } from '../../types/ordinaryPool';

interface WoodcutPortraitProps {
  seed: number;
  gender: string;
  era: string;
  civilization?: string;
  cultureGroup?: CultureGroup;
  portraitStyle?: KnownCultureGroup;
  inverted?: boolean;
  className?: string;
}

export interface WoodcutTraitSummary {
  cultureGroup: CultureGroup;
  eraStyle: 'classic' | 'modern';
  faceLabel: string;
  headwearLabel: string;
  collarLabel: string;
  accessoryLabel: string;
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

const KNOWN_STYLES = new Set<KnownCultureGroup>([
  'east-asia',
  'mediterranean-classical',
  'europe',
  'middle-east',
  'south-asia',
  'americas',
]);

export function inferCultureGroup(
  civilization?: string,
  explicit?: CultureGroup,
  portraitStyle?: KnownCultureGroup,
): KnownCultureGroup {
  if (portraitStyle && KNOWN_STYLES.has(portraitStyle)) return portraitStyle;
  if (explicit && KNOWN_STYLES.has(explicit as KnownCultureGroup)) {
    return explicit as KnownCultureGroup;
  }
  const text = `${civilization ?? ''} ${explicit ?? ''}`.trim();
  if (/中国|日本|韩国|朝鲜|越南|泰国|东南亚|east-asia|asia/i.test(text)) return 'east-asia';
  if (/古埃及|阿拉伯|波斯|巴比伦|乌尔|奥斯曼|土耳其|middle-east/i.test(text)) return 'middle-east';
  if (/古希腊|希腊|罗马|意大利|拜占庭|mediterranean/i.test(text)) return 'mediterranean-classical';
  if (/印度|天竺|南亚|south-asia/i.test(text)) return 'south-asia';
  if (/美国|美洲|巴西|墨西哥|印加|玛雅|americas/i.test(text)) return 'americas';
  return 'europe';
}

const FACE_SHAPES: readonly { label: string; path: string }[] = [
  { label: '标准鹅蛋脸', path: 'M50 62 C50 40, 100 40, 100 62 C102 86, 94 114, 75 118 C56 114, 48 86, 50 62 Z' },
  { label: '方毅国字脸', path: 'M48 58 C50 38, 100 38, 102 58 L101 97 C100 109, 90 116, 75 117 C60 116, 50 109, 49 97 Z' },
  { label: '修长瘦削脸', path: 'M53 60 C54 39, 96 39, 97 60 C98 88, 89 116, 75 120 C61 116, 52 88, 53 60 Z' },
  { label: '圆润福相脸', path: 'M47 65 C46 40, 104 40, 103 65 C105 91, 95 114, 75 116 C55 114, 45 91, 47 65 Z' },
  { label: '棱角分明脸', path: 'M49 61 C52 40, 98 40, 101 61 L99 91 L84 115 L75 118 L66 115 L51 91 Z' },
  { label: '瓜子尖颌脸', path: 'M50 61 C51 40, 99 40, 100 61 C100 84, 88 113, 75 119 C62 113, 50 84, 50 61 Z' },
  { label: '宽额方下颌', path: 'M47 59 C48 38, 102 38, 103 59 C103 82, 97 107, 86 115 L64 115 C53 107, 47 82, 47 59 Z' },
];

const BROW_PATHS: readonly string[] = [
  'M56 68 Q63 65 70 68 M80 68 Q87 65 94 68',
  'M56 69 L70 67 M80 67 L94 69',
  'M55 67 Q63 63 71 67 M79 67 Q87 63 95 67',
  'M57 67 Q63 70 70 68 M80 68 Q87 70 93 67',
  'M56 70 Q63 66 70 66 M80 66 Q87 66 94 70',
  'M56 68 C60 64, 67 65, 70 68 M80 68 C83 65, 90 64, 94 68',
  'M56 67 L69 69 M81 69 L94 67',
];

const EYE_PATHS: readonly string[] = [
  'M59 76 Q64 73 69 76 M81 76 Q86 73 91 76',
  'M58 76 Q64 74 70 77 M80 77 Q86 74 92 76',
  'M59 76 C61 73, 67 73, 69 76 C67 78, 61 78, 59 76 Z M81 76 C83 73, 89 73, 91 76 C89 78, 83 78, 81 76 Z',
  'M59 76 L69 76 M81 76 L91 76',
  'M58 77 Q64 74 69 75 M81 75 Q86 74 92 77',
  'M60 75 Q64 78 69 75 M81 75 Q86 78 90 75',
  'M59 75 C62 72, 66 72, 69 75 M81 75 C84 72, 88 72, 91 75',
];

const NOSE_PATHS: readonly string[] = [
  'M75 73 L73 89 L78 90',
  'M75 72 L75 89 L79 88',
  'M75 74 Q71 84 74 90 Q77 91 79 88',
  'M74 75 L73 87 Q75 90 78 87',
  'M75 73 L77 86 L73 90',
  'M75 74 L75 86 M72 89 Q75 91 78 89',
];

const MOUTH_PATHS: readonly string[] = [
  'M66 99 Q75 103 84 99',
  'M67 100 L83 100',
  'M66 101 Q75 98 84 101',
  'M67 99 Q75 105 83 99',
  'M68 98 Q75 101 85 97',
  'M67 100 Q71 102 75 100 Q79 102 83 100',
  'M69 100 Q75 102 81 100 M72 103 L78 103',
];

const MUSTACHE_PATHS: readonly string[] = [
  'M64 95 Q70 92 75 95 Q80 92 86 95',
  'M62 96 Q68 91 75 94 Q82 91 88 96 Q82 97 75 95 Q68 97 62 96 Z',
  'M69 94 L81 94 M71 108 Q75 113 79 108',
  'M55 98 Q62 112 75 116 Q88 112 95 98',
  'M66 94 Q75 92 84 94 M62 104 Q75 120 88 104',
  'M71 95 L79 95',
];

function computeWoodcutDetails(
  seed: number,
  gender: string,
  era: string,
  civilization?: string,
  explicitCulture?: CultureGroup,
  portraitStyle?: KnownCultureGroup,
) {
  const rand = createPrng(seed);
  const cultureGroup = inferCultureGroup(civilization, explicitCulture, portraitStyle);
  const isFemale = gender === '女';
  const isModern = era === '近代' || era === '现代' || era === '当代';

  const faceIdx = Math.floor(rand() * FACE_SHAPES.length);
  const browIdx = Math.floor(rand() * BROW_PATHS.length);
  const eyeIdx = Math.floor(rand() * EYE_PATHS.length);
  const noseIdx = Math.floor(rand() * NOSE_PATHS.length);
  const mouthIdx = Math.floor(rand() * MOUTH_PATHS.length);
  const hairStyleRoll = Math.floor(rand() * 4);
  const attireRoll = Math.floor(rand() * 3);
  const mustacheRoll = !isFemale && rand() > 0.5 ? Math.floor(rand() * MUSTACHE_PATHS.length) : -1;
  const markRoll = Math.floor(rand() * 7); // 0..6 (6 种特征 + 无)
  const hasModernGlasses = isModern && rand() > 0.62;
  const glassesRound = rand() > 0.5;

  let headwearLabel = '自然束发';
  let collarLabel = '交领长衫';

  if (isModern) {
    headwearLabel =
      hairStyleRoll === 0
        ? '绅士礼帽'
        : hairStyleRoll === 1
          ? '报童鸭舌帽'
          : hairStyleRoll === 2
            ? '复古贝雷帽'
            : isFemale
              ? '齐肩卷发'
              : '整洁偏分';
    collarLabel =
      attireRoll === 0 ? '西装翻领' : attireRoll === 1 ? '领结礼服' : '立领工装';
  } else if (cultureGroup === 'east-asia') {
    headwearLabel = isFemale
      ? hairStyleRoll % 2 === 0
        ? '高髻云钗'
        : '双鬟垂发'
      : hairStyleRoll % 2 === 0
        ? '束发玉冠'
        : '文士儒巾';
    collarLabel = '交领广袖';
  } else if (cultureGroup === 'middle-east') {
    headwearLabel =
      hairStyleRoll % 2 === 0 ? '条纹披肩头巾' : '传统裹头巾';
    collarLabel = '宽饰带长袍';
  } else if (cultureGroup === 'south-asia') {
    headwearLabel = isFemale ? '额饰垂纱' : '南亚包头巾';
    collarLabel = '斜披长巾';
  } else {
    headwearLabel = isFemale
      ? hairStyleRoll % 2 === 0
        ? '古典卷发束带'
        : '欧陆头纱'
      : hairStyleRoll % 2 === 0
        ? '月桂枝桂冠'
        : '古典卷发';
    collarLabel = '古典斜肩披风';
  }

  const markLabels = ['雀斑', '左颊微疤', '眼角美人痣', '金属耳饰', '额纹印记', '双耳坠饰', '清爽素颜'];
  const accessoryLabel = hasModernGlasses
    ? `${glassesRound ? '圆框' : '方框'}眼镜`
    : markLabels[markRoll] ?? '清爽素颜';

  return {
    cultureGroup,
    isFemale,
    isModern,
    faceShape: FACE_SHAPES[faceIdx]!,
    browPath: BROW_PATHS[browIdx]!,
    eyePath: EYE_PATHS[eyeIdx]!,
    nosePath: NOSE_PATHS[noseIdx]!,
    mouthPath: MOUTH_PATHS[mouthIdx]!,
    hairStyleRoll,
    attireRoll,
    mustachePath: mustacheRoll >= 0 ? MUSTACHE_PATHS[mustacheRoll]! : null,
    markRoll,
    hasModernGlasses,
    glassesRound,
    summary: {
      cultureGroup,
      eraStyle: isModern ? 'modern' : 'classic',
      faceLabel: FACE_SHAPES[faceIdx]!.label,
      headwearLabel,
      collarLabel,
      accessoryLabel,
    } satisfies WoodcutTraitSummary,
  };
}

export function describeWoodcutTraits(params: {
  seed: number;
  gender: string;
  era: string;
  civilization?: string;
  cultureGroup?: CultureGroup;
}): WoodcutTraitSummary {
  return computeWoodcutDetails(
    params.seed,
    params.gender,
    params.era,
    params.civilization,
    params.cultureGroup,
  ).summary;
}

interface WoodcutPortraitParams {
  seed: number;
  gender: string;
  era: string;
  civilization?: string;
  cultureGroup?: CultureGroup;
  portraitStyle?: KnownCultureGroup;
  inverted?: boolean;
}

type SvgNode =
  | {
      tag: 'path';
      d: string;
      fill?: string;
      stroke?: string;
      strokeWidth?: string;
      strokeLinecap?: 'round' | 'butt' | 'square';
      strokeLinejoin?: 'round' | 'miter' | 'bevel';
      fillOpacity?: string;
    }
  | {
      tag: 'circle';
      cx: string;
      cy: string;
      r: string;
      fill?: string;
      stroke?: string;
      strokeWidth?: string;
    }
  | {
      tag: 'line';
      x1: string;
      y1: string;
      x2: string;
      y2: string;
      stroke?: string;
      strokeWidth?: string;
      strokeLinecap?: 'round' | 'butt' | 'square';
    }
  | {
      tag: 'rect';
      x: string;
      y: string;
      width: string;
      height: string;
      fill: string;
    };

type WoodcutDetails = ReturnType<typeof computeWoodcutDetails>;

function collectHairAndHeadwearNodes(d: WoodcutDetails, ink: string, paper: string): SvgNode[] {
  if (d.isModern) {
    if (d.hairStyleRoll === 0) {
      return [
        { tag: 'path', d: 'M47 64 C49 44, 101 44, 103 64 C94 53, 56 53, 47 64 Z', fill: ink, stroke: ink, strokeWidth: '1.4' },
        { tag: 'path', d: 'M35 48 L115 48 M49 48 L54 22 L96 22 L101 48 Z', fill: ink, stroke: paper, strokeWidth: '1.3' },
      ];
    }
    if (d.hairStyleRoll === 1) {
      return [
        { tag: 'path', d: 'M47 64 C49 45, 101 45, 103 64 C94 54, 56 54, 47 64 Z', fill: ink, stroke: ink, strokeWidth: '1.4' },
        { tag: 'path', d: 'M43 47 C46 27, 104 27, 107 47 L114 52 L42 50 Z', fill: ink, stroke: paper, strokeWidth: '1.3' },
      ];
    }
    if (d.hairStyleRoll === 2) {
      return [
        {
          tag: 'path',
          d: d.isFemale
            ? 'M45 66 C44 40, 106 40, 105 66 L104 114 L96 114 L95 70 C85 52, 65 52, 55 70 L54 114 L46 114 Z'
            : 'M48 64 C48 44, 102 44, 102 64 C92 54, 58 54, 48 64 Z',
          fill: ink,
          stroke: ink,
          strokeWidth: '1.4',
        },
        { tag: 'path', d: 'M44 46 C42 26, 98 20, 108 38 C100 45, 56 49, 44 46 Z', fill: ink, stroke: paper, strokeWidth: '1.3' },
      ];
    }
    return [
      d.isFemale
        ? {
            tag: 'path',
            d: 'M44 68 C43 32, 107 32, 106 68 C110 92, 108 118, 98 124 L95 72 C88 53, 62 53, 55 72 L52 124 C42 118, 40 92, 44 68 Z',
            fill: ink,
            stroke: ink,
            strokeWidth: '1.5',
          }
        : {
            tag: 'path',
            d: 'M47 68 C45 34, 105 32, 103 68 C97 52, 82 47, 75 50 C63 48, 51 54, 47 68 Z',
            fill: ink,
            stroke: ink,
            strokeWidth: '1.5',
          },
    ];
  }

  if (d.cultureGroup === 'east-asia') {
    if (d.isFemale) {
      return d.hairStyleRoll % 2 === 0
        ? [
            {
              tag: 'path',
              d: 'M45 66 C45 34, 105 34, 105 66 C106 88, 102 108, 96 114 L94 68 C85 50, 65 50, 56 68 L54 114 C48 108, 44 88, 45 66 Z',
              fill: ink,
              stroke: ink,
              strokeWidth: '1.4',
            },
            { tag: 'circle', cx: '75', cy: '29', r: '10', fill: ink, stroke: paper, strokeWidth: '1.2' },
            { tag: 'line', x1: '56', y1: '27', x2: '94', y2: '27', stroke: paper, strokeWidth: '1.4' },
          ]
        : [
            { tag: 'path', d: 'M46 66 C46 36, 104 36, 104 66 C94 50, 56 50, 46 66 Z', fill: ink, stroke: ink, strokeWidth: '1.4' },
            { tag: 'circle', cx: '52', cy: '36', r: '8', fill: ink, stroke: paper, strokeWidth: '1.2' },
            { tag: 'circle', cx: '98', cy: '36', r: '8', fill: ink, stroke: paper, strokeWidth: '1.2' },
          ];
    }
    return d.hairStyleRoll % 2 === 0
      ? [
          { tag: 'path', d: 'M47 64 C47 36, 103 36, 103 64 C96 52, 54 52, 47 64 Z', fill: ink, stroke: ink, strokeWidth: '1.4' },
          { tag: 'path', d: 'M64 38 L66 20 L84 20 L86 38 Z', fill: ink, stroke: paper, strokeWidth: '1.2' },
        ]
      : [
          { tag: 'path', d: 'M47 64 C47 36, 103 36, 103 64 C96 52, 54 52, 47 64 Z', fill: ink, stroke: ink, strokeWidth: '1.4' },
          { tag: 'path', d: 'M53 42 L56 23 L94 23 L97 42 Z M44 34 L106 34', fill: ink, stroke: paper, strokeWidth: '1.2' },
        ];
  }

  if (d.cultureGroup === 'middle-east') {
    return d.hairStyleRoll % 2 === 0
      ? [
          {
            tag: 'path',
            d: 'M40 58 C42 28, 108 28, 110 58 L118 122 L97 122 L99 66 C92 49, 58 49, 51 66 L53 122 L32 122 Z',
            fill: ink,
            stroke: paper,
            strokeWidth: '1.3',
          },
          { tag: 'line', x1: '39', y1: '78', x2: '49', y2: '78', stroke: paper, strokeWidth: '1.2' },
          { tag: 'line', x1: '101', y1: '78', x2: '111', y2: '78', stroke: paper, strokeWidth: '1.2' },
          { tag: 'line', x1: '36', y1: '96', x2: '50', y2: '96', stroke: paper, strokeWidth: '1.2' },
          { tag: 'line', x1: '100', y1: '96', x2: '114', y2: '96', stroke: paper, strokeWidth: '1.2' },
        ]
      : [
          { tag: 'path', d: 'M47 64 C48 44, 102 44, 103 64 C93 52, 57 52, 47 64 Z', fill: ink },
          { tag: 'path', d: 'M44 50 C42 22, 108 22, 106 50 C92 43, 58 43, 44 50 Z', fill: ink, stroke: paper, strokeWidth: '1.3' },
          { tag: 'path', d: 'M48 39 Q75 45 102 39', fill: 'none', stroke: paper, strokeWidth: '1.3' },
        ];
  }

  if (d.cultureGroup === 'south-asia') {
    return d.isFemale
      ? [
          {
            tag: 'path',
            d: 'M44 66 C43 32, 107 32, 106 66 L108 118 L97 118 L96 68 C87 50, 63 50, 54 68 L53 118 L42 118 Z',
            fill: ink,
            stroke: paper,
            strokeWidth: '1.2',
          },
          { tag: 'circle', cx: '75', cy: '60', r: '2.2', fill: ink },
        ]
      : [
          { tag: 'path', d: 'M48 64 C49 44, 101 44, 102 64 C93 53, 57 53, 48 64 Z', fill: ink },
          { tag: 'path', d: 'M43 52 C41 21, 109 21, 107 52 C92 45, 58 45, 43 52 Z', fill: ink, stroke: paper, strokeWidth: '1.3' },
          { tag: 'path', d: 'M51 31 Q75 42 99 31', fill: 'none', stroke: paper, strokeWidth: '1.2' },
        ];
  }

  const nodes: SvgNode[] = [
    {
      tag: 'path',
      d: d.isFemale
        ? 'M43 68 C40 34, 110 34, 107 68 C110 92, 106 116, 97 120 L95 70 C87 51, 63 51, 55 70 L53 120 C44 116, 40 92, 43 68 Z'
        : 'M46 66 C42 40, 108 40, 104 66 C97 53, 53 53, 46 66 Z',
      fill: ink,
      stroke: ink,
      strokeWidth: '1.4',
    },
  ];
  if (d.hairStyleRoll % 2 === 0) {
    nodes.push({
      tag: 'path',
      d: 'M47 46 Q56 35 66 39 M84 39 Q94 35 103 46',
      fill: 'none',
      stroke: paper,
      strokeWidth: '1.7',
      strokeLinecap: 'round',
    });
  }
  return nodes;
}

function getCollarPath(d: WoodcutDetails): string {
  if (d.isModern) {
    if (d.attireRoll === 0) {
      return 'M53 128 L67 162 L75 148 L83 162 L97 128 M75 148 L75 198';
    }
    if (d.attireRoll === 1) {
      return 'M54 128 L75 154 L96 128 M66 139 L84 146 L84 139 L66 146 Z';
    }
    return 'M57 126 L57 142 L93 142 L93 126 M75 142 L75 198';
  }
  if (d.cultureGroup === 'east-asia') {
    return 'M52 128 L75 164 L98 128 M57 137 L86 180';
  }
  if (d.cultureGroup === 'middle-east') {
    return 'M46 130 Q75 162 104 130 M50 140 Q75 170 100 140';
  }
  if (d.cultureGroup === 'south-asia') {
    return 'M50 128 L88 186 M56 128 Q75 150 94 128';
  }
  return 'M48 130 Q75 154 102 130 M52 134 L44 196 M98 134 L106 196';
}

function collectMarksAndAccessoriesNodes(d: WoodcutDetails, ink: string): SvgNode[] {
  const nodes: SvgNode[] = [];
  if (d.markRoll === 0) {
    nodes.push(
      { tag: 'circle', cx: '59', cy: '86', r: '0.9', fill: ink },
      { tag: 'circle', cx: '63', cy: '88', r: '0.9', fill: ink },
      { tag: 'circle', cx: '87', cy: '88', r: '0.9', fill: ink },
      { tag: 'circle', cx: '91', cy: '86', r: '0.9', fill: ink },
    );
  } else if (d.markRoll === 1) {
    nodes.push({
      tag: 'line',
      x1: '86',
      y1: '80',
      x2: '93',
      y2: '91',
      stroke: ink,
      strokeWidth: '1.2',
      strokeLinecap: 'round',
    });
  } else if (d.markRoll === 2) {
    nodes.push({ tag: 'circle', cx: '89', cy: '83', r: '1.4', fill: ink });
  } else if (d.markRoll === 3) {
    nodes.push({
      tag: 'circle',
      cx: '48',
      cy: '88',
      r: '2.6',
      fill: 'none',
      stroke: ink,
      strokeWidth: '1.4',
    });
  } else if (d.markRoll === 4) {
    nodes.push({
      tag: 'path',
      d: 'M64 59 Q75 57 86 59',
      fill: 'none',
      stroke: ink,
      strokeWidth: '1.1',
    });
  } else if (d.markRoll === 5) {
    nodes.push(
      { tag: 'circle', cx: '48', cy: '88', r: '2.5', fill: 'none', stroke: ink, strokeWidth: '1.4' },
      { tag: 'circle', cx: '102', cy: '88', r: '2.5', fill: 'none', stroke: ink, strokeWidth: '1.4' },
    );
  }
  if (d.hasModernGlasses) {
    nodes.push({
      tag: 'path',
      d: d.glassesRound
        ? 'M64 76 m-8 0 a8 6 0 1 0 16 0 a8 6 0 1 0 -16 0 M86 76 m-8 0 a8 6 0 1 0 16 0 a8 6 0 1 0 -16 0 M72 76 L78 76'
        : 'M56 71 H71 V81 H56 Z M79 71 H94 V81 H79 Z M71 76 H79',
      fill: 'none',
      stroke: ink,
      strokeWidth: '1.35',
    });
  }
  return nodes;
}

function buildWoodcutSvgNodes(
  d: WoodcutDetails,
  ink: string,
  paper: string,
  mid: string,
  hatchBgId: string,
): SvgNode[] {
  const nodes: SvgNode[] = [
    { tag: 'rect', x: '0', y: '0', width: '150', height: '200', fill: mid },
    { tag: 'rect', x: '0', y: '0', width: '150', height: '200', fill: `url(#${hatchBgId})` },
    { tag: 'path', d: 'M0 0 L88 0 L52 140 L0 165 Z', fill: paper, fillOpacity: '0.1' },
    {
      tag: 'path',
      d: 'M14 200 C18 152, 42 132, 62 128 L88 128 C108 132, 132 152, 136 200 Z',
      fill: ink,
      stroke: paper,
      strokeWidth: '1.5',
    },
    {
      tag: 'path',
      d: getCollarPath(d),
      fill: 'none',
      stroke: paper,
      strokeWidth: '1.8',
      strokeLinecap: 'round',
    },
    {
      tag: 'path',
      d: 'M62 108 L88 108 L89 132 L61 132 Z',
      fill: paper,
      stroke: ink,
      strokeWidth: '1.6',
    },
    {
      tag: 'path',
      d: d.faceShape.path,
      fill: paper,
      stroke: ink,
      strokeWidth: '2.1',
    },
    ...collectHairAndHeadwearNodes(d, ink, paper),
    {
      tag: 'path',
      d: `${d.browPath} ${d.eyePath}`,
      fill: 'none',
      stroke: ink,
      strokeWidth: '1.85',
      strokeLinecap: 'round',
    },
    {
      tag: 'path',
      d: d.nosePath,
      fill: 'none',
      stroke: ink,
      strokeWidth: '1.65',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    {
      tag: 'path',
      d: d.mouthPath,
      fill: 'none',
      stroke: ink,
      strokeWidth: '1.8',
      strokeLinecap: 'round',
    },
  ];

  if (d.mustachePath) {
    nodes.push({
      tag: 'path',
      d: d.mustachePath,
      fill: 'none',
      stroke: ink,
      strokeWidth: '2.1',
      strokeLinecap: 'round',
    });
  }

  nodes.push(...collectMarksAndAccessoriesNodes(d, ink));
  return nodes;
}

function renderSvgNode(node: SvgNode, idx: number) {
  if (node.tag === 'rect') {
    return <rect key={idx} x={node.x} y={node.y} width={node.width} height={node.height} fill={node.fill} />;
  }
  if (node.tag === 'circle') {
    return (
      <circle
        key={idx}
        cx={node.cx}
        cy={node.cy}
        r={node.r}
        fill={node.fill}
        stroke={node.stroke}
        strokeWidth={node.strokeWidth}
      />
    );
  }
  if (node.tag === 'line') {
    return (
      <line
        key={idx}
        x1={node.x1}
        y1={node.y1}
        x2={node.x2}
        y2={node.y2}
        stroke={node.stroke}
        strokeWidth={node.strokeWidth}
        strokeLinecap={node.strokeLinecap}
      />
    );
  }
  return (
    <path
      key={idx}
      d={node.d}
      fill={node.fill}
      stroke={node.stroke}
      strokeWidth={node.strokeWidth}
      strokeLinecap={node.strokeLinecap}
      strokeLinejoin={node.strokeLinejoin}
      fillOpacity={node.fillOpacity}
    />
  );
}

function serializeSvgAttr(name: string, value?: string): string {
  return value === undefined ? '' : ` ${name}="${value}"`;
}

function serializeSvgNode(node: SvgNode): string {
  if (node.tag === 'rect') {
    return `<rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" fill="${node.fill}"/>`;
  }
  if (node.tag === 'circle') {
    return `<circle cx="${node.cx}" cy="${node.cy}" r="${node.r}"${serializeSvgAttr('fill', node.fill)}${serializeSvgAttr('stroke', node.stroke)}${serializeSvgAttr('stroke-width', node.strokeWidth)}/>`;
  }
  if (node.tag === 'line') {
    return `<line x1="${node.x1}" y1="${node.y1}" x2="${node.x2}" y2="${node.y2}"${serializeSvgAttr('stroke', node.stroke)}${serializeSvgAttr('stroke-width', node.strokeWidth)}${serializeSvgAttr('stroke-linecap', node.strokeLinecap)}/>`;
  }
  return `<path d="${node.d}"${serializeSvgAttr('fill', node.fill)}${serializeSvgAttr('stroke', node.stroke)}${serializeSvgAttr('stroke-width', node.strokeWidth)}${serializeSvgAttr('stroke-linecap', node.strokeLinecap)}${serializeSvgAttr('stroke-linejoin', node.strokeLinejoin)}${serializeSvgAttr('fill-opacity', node.fillOpacity)}/>`;
}

const WOODCUT_DATA_URL_CACHE_LIMIT = 400;
const woodcutDataUrlCache = new Map<string, string>();

/**
 * 为缩略图生成可缓存的 data:image/svg+xml 位图 URL，避免虚拟网格滚动时高频重建内联 SVG DOM。
 */
export function getWoodcutPortraitDataUrl(params: WoodcutPortraitParams): string {
  const key = `${params.seed}|${params.gender}|${params.era}|${params.civilization ?? ''}|${params.cultureGroup ?? ''}|${params.portraitStyle ?? ''}|${params.inverted ? 1 : 0}`;
  const cached = woodcutDataUrlCache.get(key);
  if (cached) {
    woodcutDataUrlCache.delete(key);
    woodcutDataUrlCache.set(key, cached);
    return cached;
  }

  const d = computeWoodcutDetails(
    params.seed,
    params.gender,
    params.era,
    params.civilization,
    params.cultureGroup,
    params.portraitStyle,
  );
  const ink = params.inverted ? '#f4f4f5' : '#18181b';
  const paper = params.inverted ? '#111116' : '#f7f7f5';
  const mid = params.inverted ? '#27272a' : '#262629';
  const hatchBgId = 'wc-bg';
  const nodes = buildWoodcutSvgNodes(d, ink, paper, mid, hatchBgId);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 200">` +
    `<defs><pattern id="${hatchBgId}" width="6" height="6" patternTransform="rotate(35)" patternUnits="userSpaceOnUse">` +
    `<line x1="0" y1="0" x2="0" y2="6" stroke="${ink}" stroke-width="1.1" stroke-opacity="0.32"/>` +
    `</pattern></defs>` +
    nodes.map(serializeSvgNode).join('') +
    `</svg>`;

  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  if (woodcutDataUrlCache.size >= WOODCUT_DATA_URL_CACHE_LIMIT) {
    const oldestKey = woodcutDataUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      woodcutDataUrlCache.delete(oldestKey);
    }
  }
  woodcutDataUrlCache.set(key, url);
  return url;
}

/**
 * 文化圈增强版极简木刻/铜版画风 SVG 人物头像（严禁按稀有度区分风格/复杂度，保持纯轻量高性能）
 */
export const WoodcutPortrait = memo(function WoodcutPortrait({
  seed,
  gender,
  era,
  civilization,
  cultureGroup,
  portraitStyle,
  inverted = false,
  className = '',
}: WoodcutPortraitProps) {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, '');
  const hatchBgId = `wc-bg-${safeId}`;

  const d = computeWoodcutDetails(seed, gender, era, civilization, cultureGroup, portraitStyle);
  const ink = inverted ? '#f4f4f5' : '#18181b';
  const paper = inverted ? '#111116' : '#f7f7f5';
  const mid = inverted ? '#27272a' : '#262629';
  const nodes = buildWoodcutSvgNodes(d, ink, paper, mid, hatchBgId);

  return (
    <svg
      viewBox="0 0 150 200"
      className={`block h-full w-full ${className}`}
      role="img"
      aria-label="版画风人物肖像"
      data-testid="woodcut-portrait"
      data-culture-group={d.cultureGroup}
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

      {nodes.map(renderSvgNode)}
    </svg>
  );
});
