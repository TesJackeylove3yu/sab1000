import { memo, useId } from 'react';
import { HumanCard } from '../../types/card';

interface CelebrityPortraitProps {
  card: HumanCard;
  className?: string;
}

interface CelebrityVisualSpec {
  bgTop: string;
  bgBottom: string;
  skin: string;
  coat: string;
  collar: string;
  hair: string;
  accent: string;
  hairStyle: 'newton-curls' | 'einstein-wild' | 'davinci-beard' | 'curie-updo' | 'tang-scholar' | 'turing-part' | 'mesopotamian' | 'warring-states' | 'gatsby-suit' | 'roman-laurel';
  hasBeard?: boolean;
  hasMustache?: boolean;
}

const CELEBRITY_SPECS: Readonly<Record<string, CelebrityVisualSpec>> = {
  'isaac-newton': {
    // 参考 Kneller 1689/1702 牛顿经典油画：栗棕波浪披肩卷发 + 绛红丝绒披风 + 洁白蕾丝领巾
    bgTop: '#1f2b38',
    bgBottom: '#111820',
    skin: '#f3d6c1',
    coat: '#7c242b',
    collar: '#f8fafc',
    hair: '#6b4732',
    accent: '#c9a46c',
    hairStyle: 'newton-curls',
  },
  'albert-einstein': {
    // 蓬松银白卷发 + 浓密白胡 + 深棕毛呢西装
    bgTop: '#2a3342',
    bgBottom: '#161b24',
    skin: '#f1d4be',
    coat: '#4a433d',
    collar: '#e5e7eb',
    hair: '#e5e7eb',
    accent: '#94a3b8',
    hairStyle: 'einstein-wild',
    hasMustache: true,
  },
  'leonardo-da-vinci': {
    // 红色文艺复兴帽 + 银白长须长发 + 深褐袍服
    bgTop: '#3a2c24',
    bgBottom: '#1f1612',
    skin: '#f0cfb6',
    coat: '#422922',
    collar: '#d6c3a5',
    hair: '#e2e8f0',
    accent: '#a82d2d',
    hairStyle: 'davinci-beard',
    hasBeard: true,
  },
  'marie-curie': {
    // 深色实验长裙 + 盘发 + 微泛淡青镭光
    bgTop: '#1d2d35',
    bgBottom: '#111a20',
    skin: '#f5dbd0',
    coat: '#262b34',
    collar: '#f1f5f9',
    hair: '#5c4033',
    accent: '#5eead4',
    hairStyle: 'curie-updo',
  },
  'li-bai': {
    // 唐代青白圆领/交领长袍 + 儒冠发髻 + 月白山水底色
    bgTop: '#233b42',
    bgBottom: '#152329',
    skin: '#f2d3ba',
    coat: '#dbe6e4',
    collar: '#294852',
    hair: '#1f2937',
    accent: '#cbd5e1',
    hairStyle: 'tang-scholar',
    hasMustache: true,
  },
  'alan-turing': {
    // 1940s 深藏青西装领带 + 整洁偏分深发
    bgTop: '#243045',
    bgBottom: '#151c29',
    skin: '#f4d9c6',
    coat: '#1e293b',
    collar: '#f8fafc',
    hair: '#3b2f2f',
    accent: '#60a5fa',
    hairStyle: 'turing-part',
  },
  'ea-nasir': {
    // 美索不达米亚赤铜陶土背景 + 古苏美尔卷须与赭红织袍
    bgTop: '#4a2e20',
    bgBottom: '#261710',
    skin: '#dfb38e',
    coat: '#8b4528',
    collar: '#d99b52',
    hair: '#221814',
    accent: '#c87533',
    hairStyle: 'mesopotamian',
    hasBeard: true,
  },
  'zhao-kuo': {
    // 战国束发冠 + 暗红战袍玄铁甲领
    bgTop: '#362326',
    bgBottom: '#1b1113',
    skin: '#eecbaf',
    coat: '#6b2226',
    collar: '#4b5563',
    hair: '#18181b',
    accent: '#b45309',
    hairStyle: 'warring-states',
  },
  'charles-ponzi': {
    // 1920s 油头西装领结 + 暖金金融证券色调
    bgTop: '#2b2d36',
    bgBottom: '#15161b',
    skin: '#f0d0b8',
    coat: '#27272a',
    collar: '#fafafa',
    hair: '#201b18',
    accent: '#d97706',
    hairStyle: 'gatsby-suit',
  },
  'nero-claudius': {
    // 罗马皇室紫袍 + 金色月桂冠 + 卷发
    bgTop: '#3f2035',
    bgBottom: '#1e0e19',
    skin: '#f1cfb8',
    coat: '#f5f0e6',
    collar: '#6d214f',
    hair: '#5c3a21',
    accent: '#eab308',
    hairStyle: 'roman-laurel',
  },
};

function getDefaultSpec(card: HumanCard): CelebrityVisualSpec {
  switch (card.rarity) {
    case 'F':
      return {
        bgTop: '#2c252b',
        bgBottom: '#141116',
        skin: '#e8c4a8',
        coat: '#3f3f46',
        collar: '#e4e4e7',
        hair: '#27272a',
        accent: '#a1a1aa',
        hairStyle: 'turing-part',
      };
    case 'A':
      return {
        bgTop: '#3c2b16',
        bgBottom: '#1c1409',
        skin: '#f3d6c1',
        coat: '#78350f',
        collar: '#fef3c7',
        hair: '#451a03',
        accent: '#f59e0b',
        hairStyle: 'turing-part',
      };
    case 'B':
      return {
        bgTop: '#2e1d44',
        bgBottom: '#160d24',
        skin: '#f3d6c1',
        coat: '#4c1d95',
        collar: '#ede9fe',
        hair: '#2e1065',
        accent: '#a78bfa',
        hairStyle: 'turing-part',
      };
    case 'C':
      return {
        bgTop: '#1d324d',
        bgBottom: '#0f1b2b',
        skin: '#f3d6c1',
        coat: '#1e3a8a',
        collar: '#e0f2fe',
        hair: '#1e293b',
        accent: '#60a5fa',
        hairStyle: 'turing-part',
      };
    case 'D':
      return {
        bgTop: '#2b333d',
        bgBottom: '#14181f',
        skin: '#f1d4be',
        coat: '#334155',
        collar: '#e2e8f0',
        hair: '#1e293b',
        accent: '#94a3b8',
        hairStyle: 'turing-part',
      };
    default:
      return {
        bgTop: '#1f324d',
        bgBottom: '#101929',
        skin: '#f3d6c1',
        coat: '#334155',
        collar: '#f8fafc',
        hair: '#4a3728',
        accent: '#38bdf8',
        hairStyle: 'turing-part',
      };
  }
}

/**
 * S/F 级历史名人彩色肖像（参考真实历史人物特征，无脸部脏阴影）
 */
export const CelebrityPortrait = memo(function CelebrityPortrait({ card, className = '' }: CelebrityPortraitProps) {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, '');
  const gradId = `celeb-bg-${safeId}`;
  const spec = (card.templateId && CELEBRITY_SPECS[card.templateId]) || getDefaultSpec(card);
  const ink = '#1e1b18';

  return (
    <svg
      viewBox="0 0 150 200"
      className={`block h-full w-full ${className}`}
      role="img"
      aria-label={`${card.name}肖像`}
      data-testid="celebrity-portrait-svg"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={spec.bgTop} />
          <stop offset="100%" stopColor={spec.bgBottom} />
        </linearGradient>
      </defs>

      {/* 彩色肖像画底色 */}
      <rect x="0" y="0" width="150" height="200" fill={`url(#${gradId})`} />
      <circle cx="75" cy="82" r="56" fill={spec.accent} fillOpacity="0.14" />

      {/* 后层长发（如牛顿披肩卷发、达芬奇长发） */}
      {spec.hairStyle === 'newton-curls' && (
        <path
          d="M36 68 C30 96, 33 132, 46 144 L104 144 C117 132, 120 96, 114 68 C108 38, 42 38, 36 68 Z"
          fill={spec.hair}
          stroke={ink}
          strokeWidth="1.5"
        />
      )}
      {spec.hairStyle === 'einstein-wild' && (
        <path
          d="M36 68 C26 52, 34 32, 52 28 C62 18, 88 18, 98 28 C116 32, 124 52, 114 68 C116 80, 108 92, 101 92 L49 92 C42 92, 34 80, 36 68 Z"
          fill={spec.hair}
          stroke="#9ca3af"
          strokeWidth="1.4"
        />
      )}
      {spec.hairStyle === 'davinci-beard' && (
        <path
          d="M42 66 C37 98, 40 128, 49 138 L101 138 C110 128, 113 98, 108 66 Z"
          fill={spec.hair}
          stroke="#94a3b8"
          strokeWidth="1.3"
        />
      )}

      {/* 人物服饰肩部与领口 */}
      <path
        d="M12 200 C18 150, 42 132, 62 128 L88 128 C108 132, 132 150, 138 200 Z"
        fill={spec.coat}
        stroke={ink}
        strokeWidth="1.5"
      />
      <path
        d="M57 128 L75 162 L93 128 L85 128 L75 147 L65 128 Z"
        fill={spec.collar}
        stroke={ink}
        strokeWidth="1.2"
      />
      {spec.hairStyle === 'newton-curls' && (
        <path d="M67 133 L75 174 L83 133 Z" fill={spec.collar} stroke="#cbd5e1" strokeWidth="1" />
      )}
      {spec.hairStyle === 'gatsby-suit' && (
        <path d="M65 135 L75 141 L85 135 L85 145 L75 139 L65 145 Z" fill={spec.accent} />
      )}
      {spec.hairStyle === 'roman-laurel' && (
        <path d="M52 132 Q75 152 104 134 L126 168 L112 200 L64 166 Z" fill={spec.collar} fillOpacity="0.9" />
      )}

      {/* 颈部与干净无阴影面部 */}
      <path d="M63 108 L87 108 L88 131 L62 131 Z" fill={spec.skin} stroke={ink} strokeWidth="1.4" />
      <path
        d="M50 63 C50 38, 100 38, 100 63 C101 89, 93 114, 75 118 C57 114, 49 89, 50 63 Z"
        fill={spec.skin}
        stroke={ink}
        strokeWidth="1.7"
      />

      {/* 前额头发与历史特征帽冠 */}
      {spec.hairStyle === 'newton-curls' && (
        <path
          d="M47 68 C45 36, 105 36, 103 68 C97 50, 82 47, 75 51 C68 47, 53 50, 47 68 Z"
          fill={spec.hair}
          stroke={ink}
          strokeWidth="1.3"
        />
      )}
      {spec.hairStyle === 'davinci-beard' && (
        <>
          <path d="M44 55 C44 27, 106 27, 106 55 C94 46, 56 46, 44 55 Z" fill={spec.accent} stroke={ink} strokeWidth="1.4" />
          <path d="M51 94 C53 128, 65 148, 75 150 C85 148, 97 128, 99 94 C91 106, 59 106, 51 94 Z" fill={spec.hair} stroke="#94a3b8" strokeWidth="1.2" />
        </>
      )}
      {spec.hairStyle === 'curie-updo' && (
        <path
          d="M46 66 C45 35, 105 35, 104 66 C94 50, 56 50, 46 66 Z M60 36 C65 21, 85 21, 90 36 Z"
          fill={spec.hair}
          stroke={ink}
          strokeWidth="1.3"
        />
      )}
      {spec.hairStyle === 'tang-scholar' && (
        <path
          d="M47 63 C48 38, 102 38, 103 63 C92 50, 58 50, 47 63 Z M58 39 L62 21 L88 21 L92 39 Z"
          fill={spec.hair}
          stroke={ink}
          strokeWidth="1.4"
        />
      )}
      {(spec.hairStyle === 'turing-part' || spec.hairStyle === 'gatsby-suit') && (
        <path
          d="M48 66 C46 34, 104 34, 102 66 C94 50, 74 47, 64 53 C57 50, 51 56, 48 66 Z"
          fill={spec.hair}
          stroke={ink}
          strokeWidth="1.3"
        />
      )}
      {spec.hairStyle === 'mesopotamian' && (
        <>
          <path d="M47 63 C47 36, 103 36, 103 63 C93 50, 57 50, 47 63 Z" fill={spec.hair} />
          <rect x="48" y="45" width="54" height="7" rx="2" fill={spec.accent} stroke={ink} strokeWidth="1.2" />
          <path d="M51 92 C52 122, 62 138, 75 140 C88 138, 98 122, 99 92 C88 103, 62 103, 51 92 Z" fill={spec.hair} stroke={ink} strokeWidth="1.2" />
        </>
      )}
      {spec.hairStyle === 'warring-states' && (
        <path
          d="M48 64 C49 38, 101 38, 102 64 C92 52, 58 52, 48 64 Z M64 38 L66 23 L84 23 L86 38 Z"
          fill={spec.hair}
          stroke={spec.accent}
          strokeWidth="1.6"
        />
      )}
      {spec.hairStyle === 'roman-laurel' && (
        <>
          <path
            d="M47 65 C46 37, 104 37, 103 65 C94 53, 56 53, 47 65 Z"
            fill={spec.hair}
            stroke={ink}
            strokeWidth="1.3"
          />
          <path
            d="M47 50 Q60 40 75 43 Q90 40 103 50"
            fill="none"
            stroke={spec.accent}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </>
      )}

      {/* 五官线条（清朗无暗块阴影） */}
      <path
        d="M57 69 Q64 66 70 69 M80 69 Q86 66 93 69 M60 76 Q64 74 68 76 M82 76 Q86 74 90 76"
        fill="none"
        stroke={ink}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="64" cy="76" r="1.4" fill={ink} />
      <circle cx="86" cy="76" r="1.4" fill={ink} />
      <path d="M75 74 L73 89 L78 90" fill="none" stroke={ink} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M66 99 Q75 103 84 99" fill="none" stroke="#8c4a46" strokeWidth="1.7" strokeLinecap="round" />

      {spec.hasMustache && (
        <path
          d="M61 95 Q69 90 75 94 Q81 90 89 95"
          fill="none"
          stroke={spec.hair}
          strokeWidth="3"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
});
