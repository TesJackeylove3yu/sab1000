import { FxPresetId } from '../engine/fxPresets';

export type Rarity = 'F' | 'D' | 'C' | 'B' | 'A' | 'S';
export type TalentGrade = 'F' | 'D' | 'C' | 'B' | 'A' | 'S';
export type PackTier = 'white' | 'green' | 'blue' | 'purple' | 'gold' | 'orange' | 'prismatic';

export interface CoreStats {
  physique: number;    // 体质 (0~100+)
  intellect: number;   // 智力
  appearance: number;  // 外貌
  wealth: number;      // 财富
  fame: number;        // 名望
  luck: number;        // 运气
}

export interface StatAxisMeta {
  key: keyof CoreStats;
  label: string;
}

export const CORE_STAT_AXES: readonly StatAxisMeta[] = [
  { key: 'physique', label: '体质' },
  { key: 'intellect', label: '智力' },
  { key: 'appearance', label: '外貌' },
  { key: 'wealth', label: '财富' },
  { key: 'fame', label: '名望' },
  { key: 'luck', label: '运气' },
] as const;

export interface TalentItem {
  name: string;        // 如 "军事奇才"、"天生神力"
  grade: TalentGrade;  // F / D / C / B / A / S
}

export interface CelebrityTemplate {
  id: string;                 // 唯一ID，同时对应外部照片文件名 /assets/celebrities/{id}.webp
  rarity: 'S' | 'F';          // 严格仅限 S (神) 或 F (区)
  name: string;               // 中文名字（宋体大字）
  originalName: string;       // 原语言名字
  gender: string;             // 性别，如 "男" / "女"
  era: string;                // 时代，如 "近代" / "唐代"
  civilization: string;       // 国家/文明，如 "中国" / "英国"
  occupation: string;         // 职业，如 "物理学家"
  shortBio: string;           // “一句话简介”
  domainName?: string;        // S卡专属：领域名称，如 "物理学"
  domainRank?: number;        // S卡专属：领域排名数字，如 1 (渲染为 #1)
  birthDate: string;          // 出生年月，如 "1643年1月" 或 "公元前259年"
  deathDate: string | null;   // 死亡年月，null 表示在世
  ageDisplay: string;         // 现年龄（卡面快照年龄），如 "44岁"
  remainingLifespan?: string; // 已故时：死亡时间减现年龄，如 "剩余40年"；在世时不显示
  stats: CoreStats;
  talents: TalentItem[];      // 1 ~ 6 条
  totalScore: number;         // 总评分数（非S卡右上角显示）
  customXp?: number;          // 可自定义 XP，缺省走默认值
  customGold?: number;        // 可自定义 G，缺省走默认值
  portraitPath?: string;      // 可选覆盖路径，默认自动查找 /assets/celebrities/{id}.webp
  portraitVersion?: string;   // 可选立绘内容版本戳，用于跨设备自动突破浏览器/CDN缓存
  legacyIds?: string[];       // 曾用旧 ID 列表（改名后用于兼容迁移手机/PC本地旧存档）
}

export interface HumanCard {
  uid: string;                // 抽卡实例唯一 ID
  serialNumber: string;       // 12 位编号，如 "000000000001" ~ "100000000000"
  templateId?: string;        // 特殊卡模板 ID（S/A/B/C/D/F 自定义特殊卡）
  isCelebrity: boolean;
  rarity: Rarity;
  name: string;
  originalName: string;
  gender: string;
  era: string;
  civilization: string;
  occupation: string;
  shortBio: string;
  domainName?: string;        // 仅 S 卡展示领域名
  domainRank?: number;        // 仅 S 卡展示 #N
  totalScore: number;         // 非 S 卡右上角展示此综合评分
  birthDate: string;
  deathDate: string | null;
  ageDisplay: string;
  remainingLifespan?: string;
  snapshotAge?: number;       // 特殊卡获得瞬间定格的 0 岁起随机年龄数值
  cultureGroup?: string;      // 普通卡所属文化圈（用于版画风格匹配）
  stats: CoreStats;
  talents: TalentItem[];      // 1 ~ 6 条
  xpValue: number;
  goldValue: number;
  portraitPath?: string;      // 特殊卡外部图片路径
  portraitVersion?: string;   // 立绘版本戳（用于防缓存）
  fxPreset?: FxPresetId;      // 数据驱动粒子/光效配方
  series?: string;            // 所属扩展系列标识
  themeVariant?: string;      // 主题变体名
  portraitMode?: 'webp' | 'svg-preset';
  assetKey?: string;          // 立绘资源键（缺省回退 templateId）
  woodcutSeed?: number;       // D/C/B/A 普通人轻量版画头像随机种子
  obtainedAt: number;
  isLocked?: boolean;         // 仓库与总览持久化锁定状态（缺省 false）
  isNew?: boolean;            // 瞬态展示标记：仅限本次抽卡/合成首次解锁的特殊卡
}

export interface RarityMeta {
  code: Rarity;
  label: string;
  verticalChars: readonly string[];
  rankOrder: number;
  defaultXp: number;
  defaultGold: number;
  isDark: boolean;
  accentColor: string;
  radarFill: string;
  radarStroke: string;
}

export const RARITY_ORDER: readonly Rarity[] = ['F', 'D', 'C', 'B', 'A', 'S'] as const;

export const RARITY_META: Readonly<Record<Rarity, RarityMeta>> = {
  F: {
    code: 'F',
    label: '区',
    verticalChars: ['区'],
    rankOrder: 0,
    defaultXp: 630,
    defaultGold: 0,
    isDark: true,
    accentColor: '#e4e4e7',
    radarFill: 'rgba(255, 255, 255, 0.22)',
    radarStroke: '#ffffff',
  },
  D: {
    code: 'D',
    label: 'NPC',
    verticalChars: ['N', 'P', 'C'],
    rankOrder: 1,
    defaultXp: 1,
    defaultGold: 1,
    isDark: false,
    accentColor: '#64748b',
    radarFill: 'rgba(100, 116, 139, 0.24)',
    radarStroke: '#475569',
  },
  C: {
    code: 'C',
    label: '人上人',
    verticalChars: ['人', '上', '人'],
    rankOrder: 2,
    defaultXp: 7,
    defaultGold: 2,
    isDark: false,
    accentColor: '#1d4ed8',
    radarFill: 'rgba(37, 99, 235, 0.24)',
    radarStroke: '#1d4ed8',
  },
  B: {
    code: 'B',
    label: '顶级',
    verticalChars: ['顶', '级'],
    rankOrder: 3,
    defaultXp: 30,
    defaultGold: 10,
    isDark: false,
    accentColor: '#6d28d9',
    radarFill: 'rgba(109, 40, 217, 0.24)',
    radarStroke: '#6d28d9',
  },
  A: {
    code: 'A',
    label: '超人',
    verticalChars: ['超', '人'],
    rankOrder: 4,
    defaultXp: 144,
    defaultGold: 24,
    isDark: false,
    accentColor: '#b45309',
    radarFill: 'rgba(217, 119, 6, 0.26)',
    radarStroke: '#b45309',
  },
  S: {
    code: 'S',
    label: '神',
    verticalChars: ['神'],
    rankOrder: 5,
    defaultXp: 1050,
    defaultGold: 114,
    isDark: false,
    accentColor: '#0284c7',
    radarFill: 'rgba(14, 165, 233, 0.24)',
    radarStroke: '#0f172a',
  },
};
