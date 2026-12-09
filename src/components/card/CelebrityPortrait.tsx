import { memo, useId } from 'react';
import { getPortraitFallbackSpec } from '../../services/specialRegistry';
import { HumanCard } from '../../types/card';

interface CelebrityPortraitProps {
  card: HumanCard;
  className?: string;
}

/**
 * S/F 级历史名人彩色肖像兜底（外观参数由 specialRegistry 数据表驱动，组件零硬编码配置）
 */
export const CelebrityPortrait = memo(function CelebrityPortrait({ card, className = '' }: CelebrityPortraitProps) {
  const rawId = useId();
  const safeId = rawId.replace(/:/g, '');
  const gradId = `celeb-bg-${safeId}`;
  const spec = getPortraitFallbackSpec(card);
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
