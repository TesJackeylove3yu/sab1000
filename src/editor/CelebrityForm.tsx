import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Globe,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { resolvePublicUrl } from '../services/celebrityLoader';
import { applyLookupSuggestionToTemplate } from '../services/celebrityLookup';
import {
  CELEBRITY_ID_PATTERN,
  estimateTotalScoreFromStats,
  SchemaValidationIssue,
  SHORT_BIO_MAX_LENGTH,
  slugifyCelebrityId,
  STAT_MAX_VALUE,
  STAT_MIN_VALUE,
  TALENTS_MAX_ITEMS,
  TALENTS_MIN_ITEMS,
} from '../services/celebritySchema';
import {
  CelebrityTemplate,
  CORE_STAT_AXES,
  CoreStats,
  TalentGrade,
  TalentItem,
} from '../types/card';
import { AiLookupConfig, lookupPersonFromWeb } from './editorApi';
import { EditorCardEntry } from './editorTypes';

const AI_CONFIG_STORAGE_KEY = 'hc_editor_ai_config';

function loadAiConfigFromStorage(): AiLookupConfig {
  try {
    const raw = window.localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiLookupConfig>;
      return {
        baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl ? parsed.baseUrl : 'https://api.deepseek.com/v1',
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
        model: typeof parsed.model === 'string' && parsed.model ? parsed.model : 'deepseek-chat',
      };
    }
  } catch {
    // 忽略本地存储读取异常
  }
  return {
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
  };
}

interface CelebrityFormProps {
  entry: EditorCardEntry;
  issues: SchemaValidationIssue[];
  diskPortraitIds: ReadonlySet<string>;
  portraitBustRevision: number;
  onUpdateTemplate: (updater: (prev: CelebrityTemplate) => CelebrityTemplate) => void;
  onOpenCropper: () => void;
  onPastePortraitFromClipboard: () => void;
  onClearPortrait: () => void;
}

const TALENT_GRADES: readonly TalentGrade[] = ['S', 'A', 'B', 'C', 'D', 'F'];

function groupIssuesByField(issues: SchemaValidationIssue[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const issue of issues) {
    const existing = map.get(issue.field);
    if (existing) {
      existing.push(issue.message);
    } else {
      map.set(issue.field, [issue.message]);
    }
  }
  return map;
}

function FieldError({ messages }: { messages?: string[] }) {
  if (!messages || messages.length === 0) return null;
  return (
    <p className="mt-1 text-[11px] font-medium text-rose-400" role="alert">
      {messages.join('；')}
    </p>
  );
}

export function CelebrityForm({
  entry,
  issues,
  diskPortraitIds,
  portraitBustRevision,
  onUpdateTemplate,
  onOpenCropper,
  onPastePortraitFromClipboard,
  onClearPortrait,
}: CelebrityFormProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [aiConfig, setAiConfig] = useState<AiLookupConfig>(loadAiConfigFromStorage);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupNotice, setLookupNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<CelebrityTemplate | null>(null);
  const [lastDeceasedDate, setLastDeceasedDate] = useState('1900年1月');

  const { template } = entry;

  useEffect(() => {
    setLookupNotice(null);
    setUndoSnapshot(null);
  }, [entry.localKey]);

  const updateAiConfig = (patch: Partial<AiLookupConfig>) => {
    setAiConfig((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // 忽略本地存储写入失败
      }
      return next;
    });
  };

  const handleLookupPerson = async () => {
    const query = template.name.trim();
    if (!query) {
      setLookupNotice({ kind: 'err', text: '请先在中文名字栏输入要搜索的人物名称' });
      return;
    }

    setLookupLoading(true);
    setLookupNotice(null);
    try {
      const res = await lookupPersonFromWeb({
        name: query,
        rarity: template.rarity,
        aiConfig: aiConfig.apiKey.trim() ? aiConfig : undefined,
      });
      setUndoSnapshot(structuredClone(template));
      const preserveId = entry.originalId !== null;
      onUpdateTemplate((prev) =>
        applyLookupSuggestionToTemplate(prev, res.suggestion, preserveId),
      );
      setLookupNotice({
        kind: 'ok',
        text: `${res.source === 'ai' ? 'AI 已生成' : '百科已填充'}：${res.summary}`,
      });
    } catch (err) {
      setLookupNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : '搜索填充失败',
      });
    } finally {
      setLookupLoading(false);
    }
  };
  const issueMap = useMemo(() => groupIssuesByField(issues), [issues]);
  const isLiving = template.deathDate === null;
  const isS = template.rarity === 'S';

  const hasDiskPortrait =
    !entry.markDeleteDiskPortrait &&
    (diskPortraitIds.has(template.id) ||
      (entry.originalId !== null && diskPortraitIds.has(entry.originalId)));

  const effectiveThumbSrc = useMemo(() => {
    if (entry.stagedPortraitDataUrl) {
      return entry.stagedPortraitDataUrl;
    }
    if (template.portraitPath?.trim()) {
      return resolvePublicUrl(template.portraitPath.trim());
    }
    if (hasDiskPortrait) {
      const fileId = diskPortraitIds.has(template.id)
        ? template.id
        : (entry.originalId ?? template.id);
      return `${resolvePublicUrl(`assets/celebrities/${fileId}.webp`)}?v=${portraitBustRevision}`;
    }
    return null;
  }, [
    entry.stagedPortraitDataUrl,
    entry.originalId,
    template.portraitPath,
    template.id,
    hasDiskPortrait,
    diskPortraitIds,
    portraitBustRevision,
  ]);

  const setField = <K extends keyof CelebrityTemplate>(
    key: K,
    value: CelebrityTemplate[K],
  ) => {
    onUpdateTemplate((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const setStat = (key: keyof CoreStats, raw: string) => {
    const num = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(num)) return;
    const clamped = Math.max(STAT_MIN_VALUE, Math.min(STAT_MAX_VALUE, Math.round(num)));
    onUpdateTemplate((prev) => ({
      ...prev,
      stats: {
        ...prev.stats,
        [key]: clamped,
      },
    }));
  };

  const updateTalent = (idx: number, patch: Partial<TalentItem>) => {
    onUpdateTemplate((prev) => ({
      ...prev,
      talents: prev.talents.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));
  };

  const moveTalent = (idx: number, delta: -1 | 1) => {
    onUpdateTemplate((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.talents.length) return prev;
      const next = [...prev.talents];
      const currentItem = next[idx];
      const targetItem = next[target];
      if (!currentItem || !targetItem) return prev;
      next[idx] = targetItem;
      next[target] = currentItem;
      return { ...prev, talents: next };
    });
  };

  const addTalent = () => {
    onUpdateTemplate((prev) => {
      if (prev.talents.length >= TALENTS_MAX_ITEMS) return prev;
      return {
        ...prev,
        talents: [...prev.talents, { name: '新天赋', grade: prev.rarity }],
      };
    });
  };

  const removeTalent = (idx: number) => {
    onUpdateTemplate((prev) => {
      if (prev.talents.length <= TALENTS_MIN_ITEMS) return prev;
      return {
        ...prev,
        talents: prev.talents.filter((_, i) => i !== idx),
      };
    });
  };

  const lifespanPreview = useMemo(() => {
    if (template.deathDate === null) {
      return `${template.birthDate || '出生'} | ${template.ageDisplay || '现年龄'}`;
    }
    const base = `${template.birthDate || '出生'} ~ ${template.deathDate || '死亡'} | ${template.ageDisplay || '现年龄'}`;
    return template.remainingLifespan?.trim()
      ? `${base} | ${template.remainingLifespan.trim()}`
      : base;
  }, [template.birthDate, template.deathDate, template.ageDisplay, template.remainingLifespan]);

  return (
    <section className="h-full min-h-0 overflow-y-auto bg-[#141519] p-4 sm:p-5">
      <div className="mx-auto max-w-[740px] space-y-5">
        {issues.length > 0 && (
          <div
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
            data-testid="form-issues-banner"
          >
            <div className="flex items-center gap-1.5 font-semibold text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>当前卡片有 {issues.length} 项不符合 Schema 规范：</span>
            </div>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[11px] text-rose-200/90">
              {issues.map((issue, i) => (
                <li key={`${issue.field}-${i}`}>{issue.message}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 1. 稀有度与唯一 ID */}
        <div className="rounded-xl border border-white/10 bg-[#1a1b20] p-4">
          <h3 className="text-xs font-semibold tracking-wide text-zinc-200">
            1. 稀有度与档案编号
          </h3>

          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-zinc-400">
                卡牌稀有度（仅限 S / F）
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTemplate((prev) => ({
                      ...prev,
                      rarity: 'S',
                      domainName: prev.domainName ?? '探索领域',
                      domainRank: prev.domainRank ?? 1,
                    }))
                  }
                  data-testid="rarity-toggle-S"
                  className={`cursor-pointer rounded-[7px] border py-2 text-xs font-semibold transition ${
                    isS
                      ? 'border-sky-400 bg-sky-500/20 text-white'
                      : 'border-white/10 bg-black/25 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  S · 神（炫彩卡面）
                </button>
                <button
                  type="button"
                  onClick={() => setField('rarity', 'F')}
                  data-testid="rarity-toggle-F"
                  className={`cursor-pointer rounded-[7px] border py-2 text-xs font-semibold transition ${
                    !isS
                      ? 'border-white/60 bg-zinc-900 text-white'
                      : 'border-white/10 bg-black/25 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  F · 区（暗黑反色）
                </button>
              </div>
              <FieldError messages={issueMap.get('rarity')} />
            </div>

            <div>
              <label htmlFor="field-id" className="block text-[11px] font-medium text-zinc-400">
                唯一 ID（对应 <code className="text-zinc-300">assets/celebrities/{'{id}'}.webp</code>）
              </label>
              <div className="mt-1.5 flex gap-1.5">
                <input
                  id="field-id"
                  type="text"
                  value={template.id}
                  onChange={(e) => setField('id', e.target.value)}
                  data-testid="input-id"
                  placeholder="例如：isaac-newton"
                  className={`min-w-0 flex-1 rounded-[7px] border bg-black/30 px-2.5 py-1.5 font-mono text-xs text-white focus:outline-none ${
                    issueMap.has('id') || !CELEBRITY_ID_PATTERN.test(template.id)
                      ? 'border-rose-500/70 focus:border-rose-400'
                      : 'border-white/12 focus:border-sky-400'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setField('id', slugifyCelebrityId(template.originalName || template.name))}
                  title="根据原语言名称生成合法 ID"
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[7px] border border-white/12 bg-white/8 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-white/15"
                >
                  <Wand2 className="h-3 w-3" />
                  <span>生成</span>
                </button>
              </div>
              {entry.originalId && entry.originalId !== template.id && (
                <p className="mt-1 text-[11px] text-amber-300">
                  已修改原 ID（{entry.originalId} → {template.id}），保存时将自动迁移本地 .webp 立绘。
                </p>
              )}
              <FieldError messages={issueMap.get('id')} />
            </div>
          </div>
        </div>

        {/* 2. 肖像立绘（3:4 裁切与黑白木刻/反色滤镜） */}
        <div className="rounded-xl border border-white/10 bg-[#1a1b20] p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold tracking-wide text-zinc-200">
                2. 人物立绘（3:4 WebP）
              </h3>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                支持本地上传、在编辑器内直接按 Ctrl+V 粘贴图片与 3:4 裁切，可选黑白木刻/高对比与反色滤镜。
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-4">
            <div className="aspect-[3/4] w-[84px] shrink-0 overflow-hidden rounded-lg border border-white/15 bg-black/40">
              {effectiveThumbSrc ? (
                <img
                  src={effectiveThumbSrc}
                  alt={template.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center px-2 text-center text-[10px] text-zinc-500">
                  暂用 SVG 底图
                </div>
              )}
            </div>

            <div className="flex flex-1 flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onOpenCropper}
                  data-testid="open-cropper-btn"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-400"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>上传并裁切 3:4 立绘</span>
                </button>
                <button
                  type="button"
                  onClick={onPastePortraitFromClipboard}
                  data-testid="form-clipboard-paste-btn"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-sky-400/35 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  <span>从剪贴板粘贴</span>
                </button>
                {(entry.stagedPortraitDataUrl || hasDiskPortrait) && (
                  <button
                    type="button"
                    onClick={onClearPortrait}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-white/15 bg-white/6 px-3 py-2 text-xs text-zinc-300 transition hover:border-rose-400/50 hover:bg-rose-500/15 hover:text-rose-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>移除立绘</span>
                  </button>
                )}
              </div>

              <div className="text-[11px] text-zinc-400">
                {entry.stagedPortraitDataUrl ? (
                  <span className="text-emerald-300">
                    已生成 600×800 WebP 裁切图，点击顶部「保存并更新卡池」后写入{' '}
                    <code>public/assets/celebrities/{template.id}.webp</code>
                  </span>
                ) : entry.markDeleteDiskPortrait ? (
                  <span className="text-amber-300">
                    已标记移除本地立绘文件，保存后将改用矢量底图
                  </span>
                ) : hasDiskPortrait ? (
                  <span>
                    当前绑定文件：<code>public/assets/celebrities/{template.id}.webp</code>
                  </span>
                ) : (
                  <span>未检测到本地 .webp 文件，当前预览与游戏将使用彩色参考 SVG 肖像底图</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 3. 基础身份与顶栏四项 */}
        <div className="rounded-xl border border-white/10 bg-[#1a1b20] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-zinc-200">
              3. 身份信息与卡面文本
            </h3>
            <button
              type="button"
              onClick={() => setAiSettingsOpen((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              {aiSettingsOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <span>AI 增强接口（选填{aiConfig.apiKey.trim() ? ' · 已配置' : ''}）</span>
            </button>
          </div>

          {aiSettingsOpen && (
            <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-lg border border-white/10 bg-black/25 p-3 sm:grid-cols-3">
              <div>
                <label className="block text-[10px] text-zinc-400">API Base URL</label>
                <input
                  type="text"
                  value={aiConfig.baseUrl}
                  onChange={(e) => updateAiConfig({ baseUrl: e.target.value })}
                  placeholder="https://api.deepseek.com/v1"
                  className="mt-1 w-full rounded border border-white/12 bg-black/40 px-2 py-1 font-mono text-[11px] text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] text-zinc-400">API Key（仅存本机浏览器）</label>
                <input
                  type="password"
                  value={aiConfig.apiKey}
                  onChange={(e) => updateAiConfig({ apiKey: e.target.value })}
                  placeholder="留空则免费走维基百科"
                  className="mt-1 w-full rounded border border-white/12 bg-black/40 px-2 py-1 font-mono text-[11px] text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] text-zinc-400">模型名称</label>
                <input
                  type="text"
                  value={aiConfig.model}
                  onChange={(e) => updateAiConfig({ model: e.target.value })}
                  placeholder="deepseek-chat"
                  className="mt-1 w-full rounded border border-white/12 bg-black/40 px-2 py-1 font-mono text-[11px] text-white"
                />
              </div>
            </div>
          )}

          {lookupNotice && (
            <div
              data-testid="lookup-notice-banner"
              className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                lookupNotice.kind === 'ok'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              <span className="min-w-0 flex-1">{lookupNotice.text}</span>
              {undoSnapshot && lookupNotice.kind === 'ok' && (
                <button
                  type="button"
                  onClick={() => {
                    const snapshot = undoSnapshot;
                    setUndoSnapshot(null);
                    setLookupNotice(null);
                    onUpdateTemplate(() => snapshot);
                  }}
                  data-testid="undo-lookup-btn"
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] text-white hover:bg-white/20"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>撤销填充</span>
                </button>
              )}
            </div>
          )}

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="field-name" className="block text-[11px] font-medium text-zinc-400">
                中文名字（全卡唯一宋体 · 回车或点右侧自动联网填充）
              </label>
              <div className="mt-1 flex gap-1.5">
                <input
                  id="field-name"
                  type="text"
                  value={template.name}
                  onChange={(e) => setField('name', e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleLookupPerson();
                    }
                  }}
                  data-testid="input-name"
                  className="font-songti-name min-w-0 flex-1 rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-sm font-bold text-white focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleLookupPerson()}
                  disabled={lookupLoading || !template.name.trim()}
                  data-testid="lookup-person-btn"
                  title="联网搜索该人物资料并自动生成生卒、六维、总分与天赋"
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[7px] border border-sky-400/40 bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/35 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {lookupLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Globe className="h-3.5 w-3.5" />
                  )}
                  <span>{lookupLoading ? '搜索中' : '联网搜索'}</span>
                </button>
              </div>
              <FieldError messages={issueMap.get('name')} />
            </div>

            <div>
              <label htmlFor="field-originalName" className="block text-[11px] font-medium text-zinc-400">
                原语言名字
              </label>
              <input
                id="field-originalName"
                type="text"
                value={template.originalName}
                onChange={(e) => setField('originalName', e.target.value)}
                data-testid="input-originalName"
                className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
              />
              <FieldError messages={issueMap.get('originalName')} />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="field-gender" className="block text-[11px] font-medium text-zinc-400">
                  性别
                </label>
                <input
                  id="field-gender"
                  type="text"
                  value={template.gender}
                  onChange={(e) => setField('gender', e.target.value)}
                  className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <FieldError messages={issueMap.get('gender')} />
              </div>
              <div>
                <label htmlFor="field-era" className="block text-[11px] font-medium text-zinc-400">
                  时代
                </label>
                <input
                  id="field-era"
                  type="text"
                  value={template.era}
                  onChange={(e) => setField('era', e.target.value)}
                  className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <FieldError messages={issueMap.get('era')} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="field-civilization" className="block text-[11px] font-medium text-zinc-400">
                  国家 / 文明
                </label>
                <input
                  id="field-civilization"
                  type="text"
                  value={template.civilization}
                  onChange={(e) => setField('civilization', e.target.value)}
                  className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <FieldError messages={issueMap.get('civilization')} />
              </div>
              <div>
                <label htmlFor="field-occupation" className="block text-[11px] font-medium text-zinc-400">
                  职业
                </label>
                <input
                  id="field-occupation"
                  type="text"
                  value={template.occupation}
                  onChange={(e) => setField('occupation', e.target.value)}
                  className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <FieldError messages={issueMap.get('occupation')} />
              </div>
            </div>
          </div>

          {/* 一句话简介 */}
          <div className="mt-3">
            <div className="flex items-center justify-between">
              <label htmlFor="field-shortBio" className="block text-[11px] font-medium text-zinc-400">
                一句话简介（卡面自动加引号“...”）
              </label>
              <span
                className={`text-[11px] tabular-nums ${
                  template.shortBio.length > SHORT_BIO_MAX_LENGTH || template.shortBio.length === 0
                    ? 'font-semibold text-rose-400'
                    : 'text-zinc-400'
                }`}
              >
                {template.shortBio.length} / {SHORT_BIO_MAX_LENGTH}
              </span>
            </div>
            <input
              id="field-shortBio"
              type="text"
              value={template.shortBio}
              onChange={(e) => setField('shortBio', e.target.value)}
              data-testid="input-shortBio"
              className={`mt-1 w-full rounded-[7px] border bg-black/30 px-2.5 py-1.5 text-xs text-white focus:outline-none ${
                issueMap.has('shortBio')
                  ? 'border-rose-500/70 focus:border-rose-400'
                  : 'border-white/12 focus:border-sky-400'
              }`}
            />
            <FieldError messages={issueMap.get('shortBio')} />
          </div>

          {/* S 卡领域排名 / F 卡总评分 */}
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {isS && (
              <>
                <div>
                  <label htmlFor="field-domainName" className="block text-[11px] font-medium text-zinc-400">
                    S 卡领域名称
                  </label>
                  <input
                    id="field-domainName"
                    type="text"
                    value={template.domainName ?? ''}
                    onChange={(e) =>
                      setField('domainName', e.target.value || undefined)
                    }
                    placeholder="例如：物理学"
                    className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                  <FieldError messages={issueMap.get('domainName')} />
                </div>
                <div>
                  <label htmlFor="field-domainRank" className="block text-[11px] font-medium text-zinc-400">
                    S 卡领域排名 (#N)
                  </label>
                  <input
                    id="field-domainRank"
                    type="number"
                    min={1}
                    step={1}
                    value={template.domainRank ?? 1}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setField('domainRank', Number.isFinite(val) ? Math.max(1, Math.trunc(val)) : 1);
                    }}
                    className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white tabular-nums focus:border-sky-400 focus:outline-none"
                  />
                  <FieldError messages={issueMap.get('domainRank')} />
                </div>
              </>
            )}

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="field-totalScore" className="block text-[11px] font-medium text-zinc-400">
                  {isS ? '内部总评分' : '总评分（F 卡右上角大字）'}
                </label>
                <button
                  type="button"
                  onClick={() => setField('totalScore', estimateTotalScoreFromStats(template.stats))}
                  className="inline-flex cursor-pointer items-center gap-0.5 text-[10px] text-sky-400 hover:text-sky-300"
                >
                  <Sparkles className="h-2.5 w-2.5" />
                  <span>六维估算</span>
                </button>
              </div>
              <input
                id="field-totalScore"
                type="number"
                min={0}
                value={template.totalScore}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setField('totalScore', Number.isFinite(val) ? Math.max(0, val) : 0);
                }}
                data-testid="input-totalScore"
                className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white tabular-nums focus:border-sky-400 focus:outline-none"
              />
              <FieldError messages={issueMap.get('totalScore')} />
            </div>
          </div>
        </div>

        {/* 4. 生卒与年龄快照 */}
        <div className="rounded-xl border border-white/10 bg-[#1a1b20] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-zinc-200">
              4. 生卒年与现年龄快照
            </h3>
            <div className="inline-flex rounded-[7px] border border-white/12 bg-black/30 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  if (typeof template.deathDate === 'string' && template.deathDate.trim()) {
                    setLastDeceasedDate(template.deathDate);
                  }
                  onUpdateTemplate((prev) => ({
                    ...prev,
                    deathDate: null,
                    remainingLifespan: undefined,
                  }));
                }}
                data-testid="lifespan-living-btn"
                className={`cursor-pointer rounded-[5px] px-2.5 py-1 font-medium transition ${
                  isLiving ? 'bg-emerald-500/25 text-emerald-200' : 'text-zinc-400 hover:text-white'
                }`}
              >
                在世（两段）
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateTemplate((prev) => ({
                    ...prev,
                    deathDate: prev.deathDate ?? lastDeceasedDate,
                  }))
                }
                data-testid="lifespan-deceased-btn"
                className={`cursor-pointer rounded-[5px] px-2.5 py-1 font-medium transition ${
                  !isLiving ? 'bg-sky-500/25 text-sky-200' : 'text-zinc-400 hover:text-white'
                }`}
              >
                已故（三段/可选剩余）
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="field-birthDate" className="block text-[11px] font-medium text-zinc-400">
                出生年月
              </label>
              <input
                id="field-birthDate"
                type="text"
                value={template.birthDate}
                onChange={(e) => setField('birthDate', e.target.value)}
                placeholder="例如：1643年1月 或 公元前259年"
                className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
              />
              <FieldError messages={issueMap.get('birthDate')} />
            </div>

            <div>
              <label htmlFor="field-ageDisplay" className="block text-[11px] font-medium text-zinc-400">
                现年龄（卡面快照年龄）
              </label>
              <input
                id="field-ageDisplay"
                type="text"
                value={template.ageDisplay}
                onChange={(e) => setField('ageDisplay', e.target.value)}
                placeholder="例如：44岁"
                className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
              />
              <FieldError messages={issueMap.get('ageDisplay')} />
            </div>

            {!isLiving && (
              <>
                <div>
                  <label htmlFor="field-deathDate" className="block text-[11px] font-medium text-zinc-400">
                    死亡年月（必填）
                  </label>
                  <input
                    id="field-deathDate"
                    type="text"
                    value={template.deathDate ?? ''}
                    onChange={(e) => setField('deathDate', e.target.value)}
                    placeholder="例如：1727年3月"
                    className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                  <FieldError messages={issueMap.get('deathDate')} />
                </div>

                <div>
                  <label htmlFor="field-remainingLifespan" className="block text-[11px] font-medium text-zinc-400">
                    剩余寿命（选填，留空则卡面仅显示两段）
                  </label>
                  <input
                    id="field-remainingLifespan"
                    type="text"
                    value={template.remainingLifespan ?? ''}
                    onChange={(e) =>
                      setField('remainingLifespan', e.target.value === '' ? undefined : e.target.value)
                    }
                    data-testid="input-remainingLifespan"
                    placeholder="选填，例如：剩余40年"
                    className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                  <FieldError messages={issueMap.get('remainingLifespan')} />
                </div>
              </>
            )}
          </div>

          <p className="mt-2.5 rounded bg-black/25 px-2.5 py-1.5 text-[11px] text-zinc-400">
            卡面渲染预览：<span className="font-medium text-zinc-200">{lifespanPreview}</span>
          </p>
        </div>

        {/* 5. 六维属性 */}
        <div className="rounded-xl border border-white/10 bg-[#1a1b20] p-4">
          <h3 className="text-xs font-semibold tracking-wide text-zinc-200">
            5. 固定六维属性（0 ~ 150）
          </h3>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {CORE_STAT_AXES.map((axis) => {
              const value = template.stats[axis.key];
              const fieldKey = `stats.${axis.key}`;
              return (
                <div key={axis.key} className="rounded-lg border border-white/8 bg-black/20 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-200">{axis.label}</span>
                    <input
                      type="number"
                      min={STAT_MIN_VALUE}
                      max={STAT_MAX_VALUE}
                      value={value}
                      onChange={(e) => setStat(axis.key, e.target.value)}
                      data-testid={`input-stat-${axis.key}`}
                      className="w-16 rounded border border-white/12 bg-black/40 px-2 py-0.5 text-right text-xs font-semibold text-white tabular-nums focus:border-sky-400 focus:outline-none"
                    />
                  </div>
                  <input
                    type="range"
                    min={STAT_MIN_VALUE}
                    max={STAT_MAX_VALUE}
                    value={Math.max(STAT_MIN_VALUE, Math.min(STAT_MAX_VALUE, value))}
                    onChange={(e) => setStat(axis.key, e.target.value)}
                    className="mt-2 w-full accent-sky-400"
                  />
                  <FieldError messages={issueMap.get(fieldKey)} />
                </div>
              );
            })}
          </div>
        </div>

        {/* 6. 天赋栏（1 ~ 6 条） */}
        <div className="rounded-xl border border-white/10 bg-[#1a1b20] p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wide text-zinc-200">
              6. 天赋栏（{template.talents.length} / {TALENTS_MAX_ITEMS} 条）
            </h3>
            <button
              type="button"
              onClick={addTalent}
              disabled={template.talents.length >= TALENTS_MAX_ITEMS}
              data-testid="add-talent-btn"
              className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-white/15 bg-white/8 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>添加天赋</span>
            </button>
          </div>

          <div className="mt-3 space-y-2">
            {template.talents.map((talent, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-black/25 p-2"
              >
                <span className="w-5 text-center text-[11px] font-semibold text-zinc-500">
                  {idx + 1}
                </span>
                <input
                  type="text"
                  value={talent.name}
                  onChange={(e) => updateTalent(idx, { name: e.target.value })}
                  placeholder="天赋名称"
                  className="min-w-[140px] flex-1 rounded-[6px] border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <select
                  value={talent.grade}
                  onChange={(e) => updateTalent(idx, { grade: e.target.value as TalentGrade })}
                  className="rounded-[6px] border border-white/12 bg-[#17181c] px-2.5 py-1.5 text-xs font-bold text-white focus:border-sky-400 focus:outline-none"
                >
                  {TALENT_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveTalent(idx, -1)}
                    disabled={idx === 0}
                    aria-label="上移天赋"
                    className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveTalent(idx, 1)}
                    disabled={idx === template.talents.length - 1}
                    aria-label="下移天赋"
                    className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeTalent(idx)}
                    disabled={template.talents.length <= TALENTS_MIN_ITEMS}
                    aria-label="删除天赋"
                    className="cursor-pointer rounded p-1 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="w-full pl-6">
                  <FieldError messages={issueMap.get(`talents[${idx}].name`)} />
                  <FieldError messages={issueMap.get(`talents[${idx}].grade`)} />
                </div>
              </div>
            ))}
          </div>
          <FieldError messages={issueMap.get('talents')} />
        </div>

        {/* 7. 高级数值与路径覆盖 */}
        <div className="rounded-xl border border-white/10 bg-[#1a1b20]">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-left text-xs font-semibold text-zinc-300 hover:text-white"
          >
            <span>7. 高级配置（自定义 XP / 金币 / 立绘路径覆盖）</span>
            {advancedOpen ? (
              <ChevronDown className="h-4 w-4 text-zinc-400" />
            ) : (
              <ChevronRight className="h-4 w-4 text-zinc-400" />
            )}
          </button>

          {advancedOpen && (
            <div className="grid grid-cols-1 gap-3 border-t border-white/10 p-4 sm:grid-cols-2">
              <div>
                <label htmlFor="field-customXp" className="block text-[11px] font-medium text-zinc-400">
                  自定义经验值 XP（留空默认 {isS ? '500' : '300'}）
                </label>
                <input
                  id="field-customXp"
                  type="number"
                  min={1}
                  step={1}
                  value={template.customXp ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      setField('customXp', undefined);
                    } else {
                      const val = Number(raw);
                      if (Number.isFinite(val)) setField('customXp', Math.trunc(val));
                    }
                  }}
                  className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white tabular-nums focus:border-sky-400 focus:outline-none"
                />
                <FieldError messages={issueMap.get('customXp')} />
              </div>

              <div>
                <label htmlFor="field-customGold" className="block text-[11px] font-medium text-zinc-400">
                  自定义价值 G（{isS ? 'S 卡游戏内不可售卖' : 'F 卡默认 0'}）
                </label>
                <input
                  id="field-customGold"
                  type="number"
                  min={0}
                  step={1}
                  value={template.customGold ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      setField('customGold', undefined);
                    } else {
                      const val = Number(raw);
                      if (Number.isFinite(val)) setField('customGold', Math.trunc(val));
                    }
                  }}
                  className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 text-xs text-white tabular-nums focus:border-sky-400 focus:outline-none"
                />
                <FieldError messages={issueMap.get('customGold')} />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="field-portraitPath" className="block text-[11px] font-medium text-zinc-400">
                  自定义 portraitPath 覆盖（留空自动使用 <code>assets/celebrities/{'{id}'}.webp</code>）
                </label>
                <input
                  id="field-portraitPath"
                  type="text"
                  value={template.portraitPath ?? ''}
                  onChange={(e) =>
                    setField('portraitPath', e.target.value === '' ? undefined : e.target.value)
                  }
                  placeholder={`默认留空（自动拼接 assets/celebrities/${template.id}.webp）`}
                  className="mt-1 w-full rounded-[7px] border border-white/12 bg-black/30 px-2.5 py-1.5 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
                />
                <p className="mt-1 text-[10px] text-zinc-500">
                  仅允许站内小写相对路径，禁止外链（http://）、前导斜杠（/）、空格与中文；修改卡牌 ID 保存时会自动保留旧 ID 兼容老玩家存档。
                </p>
                <FieldError messages={issueMap.get('portraitPath')} />
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
