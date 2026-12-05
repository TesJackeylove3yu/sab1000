import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Save,
  UploadCloud,
} from 'lucide-react';
import { FullscreenCardView } from '../components/card/FullscreenCardView';
import { RadarZoomModal } from '../components/card/RadarZoomModal';
import { LegendaryRevealOverlay } from '../components/pack/LegendaryRevealOverlay';
import {
  resolvePublicUrl,
  templateToHumanCard,
} from '../services/celebrityLoader';
import {
  createEmptyCelebrityTemplate,
  normalizeCelebrityTemplate,
  SchemaValidationIssue,
  slugifyCelebrityId,
  validateCelebrityLibrary,
} from '../services/celebritySchema';
import { LegendaryRevealItem } from '../store/useGameStore';
import { CelebrityTemplate, HumanCard } from '../types/card';
import { CardPreviewPane } from './CardPreviewPane';
import { CelebrityForm } from './CelebrityForm';
import { CelebrityListSidebar } from './CelebrityListSidebar';
import {
  extractImageFileFromClipboardData,
  readImageFileFromNavigatorClipboard,
} from './clipboardImage';
import {
  EditorApiError,
  fetchEditorState,
  saveCelebritiesToDisk,
  uploadPortraitWebp,
} from './editorApi';
import { EditorCardEntry } from './editorTypes';
import { GitPublishModal } from './GitPublishModal';
import { PortraitCropperModal } from './PortraitCropperModal';

function makeLocalKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function serializeTemplates(templates: readonly CelebrityTemplate[]): string {
  return JSON.stringify(templates.map((t) => normalizeCelebrityTemplate(t)));
}

export function EditorApp() {
  const [entries, setEntries] = useState<EditorCardEntry[]>([]);
  const [baselineSnapshot, setBaselineSnapshot] = useState<string>('[]');
  const [baselineByOriginalId, setBaselineByOriginalId] = useState<Map<string, string>>(new Map());
  const [diskPortraitIds, setDiskPortraitIds] = useState<Set<string>>(new Set());
  const [pendingDeletePortraitIds, setPendingDeletePortraitIds] = useState<string[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [portraitBustRevision, setPortraitBustRevision] = useState<number>(() => Date.now());

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const [cropperOpen, setCropperOpen] = useState(false);
  const [pastedPortraitFile, setPastedPortraitFile] = useState<File | null>(null);
  const [gitPublishOpen, setGitPublishOpen] = useState(false);
  const [openGameConfirmOpen, setOpenGameConfirmOpen] = useState(false);
  const [zoomedCard, setZoomedCard] = useState<HumanCard | null>(null);
  const [fullscreenCard, setFullscreenCard] = useState<HumanCard | null>(null);
  const [revealItem, setRevealItem] = useState<LegendaryRevealItem | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ kind, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const applyServerSnapshot = useCallback(
    (
      templates: CelebrityTemplate[],
      portraitIds: string[],
      preferredId?: string,
    ) => {
      const nextEntries: EditorCardEntry[] = templates.map((tpl) => ({
        localKey: makeLocalKey(),
        originalId: tpl.id,
        template: structuredClone(tpl),
        stagedPortraitDataUrl: null,
        markDeleteDiskPortrait: false,
      }));
      const baseMap = new Map<string, string>();
      for (const tpl of templates) {
        baseMap.set(tpl.id, JSON.stringify(normalizeCelebrityTemplate(tpl)));
      }
      setEntries(nextEntries);
      setBaselineSnapshot(serializeTemplates(templates));
      setBaselineByOriginalId(baseMap);
      setDiskPortraitIds(new Set(portraitIds));
      setPendingDeletePortraitIds([]);
      setPortraitBustRevision(Date.now());

      const targetEntry = preferredId
        ? nextEntries.find((e) => e.template.id === preferredId)
        : nextEntries[0];
      setSelectedKey(targetEntry?.localKey ?? null);
    },
    [],
  );

  const loadFromServer = useCallback(
    async (preferredId?: string) => {
      setLoading(true);
      setLoadError(null);
      try {
        const data = await fetchEditorState();
        applyServerSnapshot(
          data.templates,
          data.portraits.map((p) => p.id),
          preferredId,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : '无法连接本地编辑器文件服务';
        setLoadError(msg);
      } finally {
        setLoading(false);
      }
    },
    [applyServerSnapshot],
  );

  useEffect(() => {
    void loadFromServer();
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [loadFromServer]);

  const templatesForValidation = useMemo(
    () => entries.map((e) => normalizeCelebrityTemplate(e.template)),
    [entries],
  );

  const validation = useMemo(
    () => validateCelebrityLibrary(templatesForValidation),
    [templatesForValidation],
  );

  const issuesByIndex = useMemo(() => {
    const map = new Map<number, SchemaValidationIssue[]>();
    for (const issue of validation.issues) {
      const list = map.get(issue.index);
      if (list) {
        list.push(issue);
      } else {
        map.set(issue.index, [issue]);
      }
    }
    return map;
  }, [validation.issues]);

  const dirtyKeys = useMemo(() => {
    const set = new Set<string>();
    for (const entry of entries) {
      if (entry.stagedPortraitDataUrl || entry.markDeleteDiskPortrait) {
        set.add(entry.localKey);
        continue;
      }
      if (!entry.originalId) {
        set.add(entry.localKey);
        continue;
      }
      const prevJson = baselineByOriginalId.get(entry.originalId);
      const currentJson = JSON.stringify(normalizeCelebrityTemplate(entry.template));
      if (prevJson !== currentJson) {
        set.add(entry.localKey);
      }
    }
    return set;
  }, [entries, baselineByOriginalId]);

  const hasUnsavedChanges = useMemo(() => {
    if (pendingDeletePortraitIds.length > 0 || dirtyKeys.size > 0) {
      return true;
    }
    return serializeTemplates(entries.map((e) => e.template)) !== baselineSnapshot;
  }, [entries, baselineSnapshot, pendingDeletePortraitIds.length, dirtyKeys.size]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges]);

  const selectedIndex = useMemo(
    () => entries.findIndex((e) => e.localKey === selectedKey),
    [entries, selectedKey],
  );

  const selectedEntry = selectedIndex >= 0 ? entries[selectedIndex] ?? null : entries[0] ?? null;
  const selectedIssues = selectedIndex >= 0 ? (issuesByIndex.get(selectedIndex) ?? []) : [];

  useEffect(() => {
    const handleWindowPaste = (e: ClipboardEvent) => {
      if (!selectedEntry) return;
      const imageFile = extractImageFileFromClipboardData(e.clipboardData);
      if (!imageFile) return;
      e.preventDefault();
      setPastedPortraitFile(imageFile);
      setCropperOpen(true);
      showToast('success', '已从剪贴板读取图片，请裁切为 3:4 后应用');
    };
    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [selectedEntry, showToast]);

  const handlePasteFromClipboardButton = async () => {
    const res = await readImageFileFromNavigatorClipboard();
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    setPastedPortraitFile(res.file);
    setCropperOpen(true);
    showToast('success', '已从剪贴板读取图片，请裁切为 3:4 后应用');
  };

  const resolvePreviewPortraitForCard = useCallback(
    (card: HumanCard): HumanCard => {
      const matched = entries.find((e) => e.template.id === card.templateId);
      if (!matched) return card;

      if (matched.stagedPortraitDataUrl) {
        return {
          ...card,
          portraitPath: matched.stagedPortraitDataUrl,
        };
      }
      if (matched.markDeleteDiskPortrait && !matched.template.portraitPath) {
        return {
          ...card,
          portraitPath: undefined,
          templateId: undefined, // 避免触发旧缓存加载，强制展示 SVG 底图
        };
      }
      if (matched.template.portraitPath?.trim()) {
        return {
          ...card,
          portraitPath: matched.template.portraitPath.trim(),
        };
      }
      const diskId = diskPortraitIds.has(matched.template.id)
        ? matched.template.id
        : matched.originalId && diskPortraitIds.has(matched.originalId)
          ? matched.originalId
          : null;
      if (diskId) {
        return {
          ...card,
          portraitPath: `${resolvePublicUrl(`assets/celebrities/${diskId}.webp`)}?v=${portraitBustRevision}`,
        };
      }
      // 本地尚无对应 .webp 时传空串阻止无意义 404 请求，同时保留 templateId 供 SVG 历史底图匹配
      return {
        ...card,
        portraitPath: '',
      };
    },
    [entries, diskPortraitIds, portraitBustRevision],
  );

  const previewCard = useMemo(() => {
    if (!selectedEntry) return null;
    const base = templateToHumanCard(
      selectedEntry.template,
      selectedEntry.template.rarity === 'S' ? '000000000001' : '100000000000',
      `editor-preview-${selectedEntry.localKey}`,
    );
    return resolvePreviewPortraitForCard(base);
  }, [selectedEntry, resolvePreviewPortraitForCard]);

  const handleUpdateSelectedTemplate = (
    updater: (prev: CelebrityTemplate) => CelebrityTemplate,
  ) => {
    if (!selectedEntry) return;
    setEntries((prev) =>
      prev.map((item) =>
        item.localKey === selectedEntry.localKey
          ? { ...item, template: updater(item.template) }
          : item,
      ),
    );
  };

  const handleCreateCard = (rarity: 'S' | 'F') => {
    const existingIds = new Set(entries.map((e) => e.template.id));
    const newTpl = createEmptyCelebrityTemplate(rarity, existingIds);
    const newEntry: EditorCardEntry = {
      localKey: makeLocalKey(),
      originalId: null,
      template: newTpl,
      stagedPortraitDataUrl: null,
      markDeleteDiskPortrait: false,
    };
    setEntries((prev) => [...prev, newEntry]);
    setSelectedKey(newEntry.localKey);
    showToast('success', `已创建新 ${rarity} 卡草稿，完善后记得点击「保存并更新卡池」`);
  };

  const handleDuplicateCard = (localKey: string) => {
    const target = entries.find((e) => e.localKey === localKey);
    if (!target) return;
    const existingIds = new Set(entries.map((e) => e.template.id));
    const baseSlug = slugifyCelebrityId(`${target.template.id}-copy`);
    let nextId = baseSlug;
    let counter = 2;
    while (existingIds.has(nextId)) {
      nextId = `${baseSlug}-${counter}`;
      counter += 1;
    }
    const copyTpl: CelebrityTemplate = {
      ...structuredClone(target.template),
      id: nextId,
      name: `${target.template.name} (副本)`,
    };
    delete copyTpl.portraitVersion;
    delete copyTpl.legacyIds;
    const newEntry: EditorCardEntry = {
      localKey: makeLocalKey(),
      originalId: null,
      template: copyTpl,
      stagedPortraitDataUrl: target.stagedPortraitDataUrl,
      markDeleteDiskPortrait: false,
    };
    setEntries((prev) => [...prev, newEntry]);
    setSelectedKey(newEntry.localKey);
  };

  const handleDeleteCard = (localKey: string, alsoDeleteDiskPortrait: boolean) => {
    if (entries.length <= 1) {
      showToast('error', 'Schema 要求至少保留 1 张卡牌');
      return;
    }
    const targetIdx = entries.findIndex((e) => e.localKey === localKey);
    if (targetIdx < 0) return;
    const target = entries[targetIdx]!;
    const remaining = entries.filter((e) => e.localKey !== localKey);

    if (alsoDeleteDiskPortrait) {
      const idsToDelete = new Set<string>(pendingDeletePortraitIds);
      if (target.originalId && diskPortraitIds.has(target.originalId)) {
        idsToDelete.add(target.originalId);
      }
      if (diskPortraitIds.has(target.template.id)) {
        idsToDelete.add(target.template.id);
      }
      setPendingDeletePortraitIds(Array.from(idsToDelete));
    }

    setEntries(remaining);
    if (selectedKey === localKey) {
      const fallback = remaining[Math.max(0, targetIdx - 1)] ?? remaining[0] ?? null;
      setSelectedKey(fallback?.localKey ?? null);
    }
    showToast('success', `已移出「${target.template.name}」，点击保存后正式写入磁盘`);
  };

  const handleSaveAll = async (): Promise<boolean> => {
    if (!validation.valid) {
      const firstIssue = validation.issues[0];
      if (firstIssue && firstIssue.index >= 0) {
        const target = entries[firstIssue.index];
        if (target) setSelectedKey(target.localKey);
      }
      showToast('error', `校验未通过：${firstIssue?.message ?? '请检查标红字段'}`);
      return false;
    }

    setSaving(true);
    try {
      const renamePortraits: Array<{ fromId: string; toId: string }> = [];
      const deleteIds = new Set<string>(pendingDeletePortraitIds);

      for (const entry of entries) {
        if (entry.markDeleteDiskPortrait) {
          if (entry.originalId && diskPortraitIds.has(entry.originalId)) {
            deleteIds.add(entry.originalId);
          }
          if (diskPortraitIds.has(entry.template.id)) {
            deleteIds.add(entry.template.id);
          }
          continue;
        }
        if (
          entry.originalId &&
          entry.originalId !== entry.template.id &&
          diskPortraitIds.has(entry.originalId)
        ) {
          renamePortraits.push({
            fromId: entry.originalId,
            toId: entry.template.id,
          });
        }
      }

      const templatesToSave = entries.map((entry, idx) => {
        const base = templatesForValidation[idx]!;
        if (entry.originalId && entry.originalId !== base.id) {
          return normalizeCelebrityTemplate({
            ...base,
            legacyIds: [...(base.legacyIds ?? []), entry.originalId],
          });
        }
        return base;
      });

      const saveRes = await saveCelebritiesToDisk({
        templates: templatesToSave,
        renamePortraits,
        deletePortraitIds: Array.from(deleteIds),
      });

      const savedTemplatesById = new Map(saveRes.templates.map((t) => [t.id, t]));
      const uploadedIds = new Set<string>(saveRes.portraits.map((p) => p.id));
      for (const entry of entries) {
        if (entry.stagedPortraitDataUrl) {
          const uploadRes = await uploadPortraitWebp(
            entry.template.id,
            entry.stagedPortraitDataUrl,
          );
          uploadedIds.add(uploadRes.id);
          if (uploadRes.portraitVersion) {
            const existing = savedTemplatesById.get(uploadRes.id);
            if (existing) {
              savedTemplatesById.set(uploadRes.id, {
                ...existing,
                portraitVersion: uploadRes.portraitVersion,
              });
            }
          }
        }
      }

      const finalTemplates = saveRes.templates.map(
        (t) => savedTemplatesById.get(t.id) ?? t,
      );
      const activeId = selectedEntry?.template.id.trim();
      applyServerSnapshot(finalTemplates, Array.from(uploadedIds), activeId);
      showToast('success', `保存成功：已更新 ${finalTemplates.length} 张名人卡到游戏卡池`);
      return true;
    } catch (err) {
      if (err instanceof EditorApiError && err.issues.length > 0) {
        const first = err.issues[0]!;
        if (first.index >= 0 && entries[first.index]) {
          setSelectedKey(entries[first.index]!.localKey);
        }
        showToast('error', `${err.message}：${first.message}`);
      } else {
        showToast('error', err instanceof Error ? err.message : '保存失败');
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openMainGameTab = () => {
    const gameUrl = new URL('./', window.location.href).href;
    window.open(gameUrl, '_blank', 'noopener');
  };

  const handleOpenGameClick = () => {
    if (hasUnsavedChanges) {
      setOpenGameConfirmOpen(true);
      return;
    }
    openMainGameTab();
  };

  const handleSaveAndPublishGitHub = async () => {
    const ok = await handleSaveAll();
    if (!ok) return;
    setGitPublishOpen(true);
  };

  const cropperInitialUrl = useMemo(() => {
    if (!selectedEntry) return null;
    if (selectedEntry.stagedPortraitDataUrl) {
      return selectedEntry.stagedPortraitDataUrl;
    }
    if (!selectedEntry.markDeleteDiskPortrait && diskPortraitIds.has(selectedEntry.template.id)) {
      return `${resolvePublicUrl(`assets/celebrities/${selectedEntry.template.id}.webp`)}?v=${portraitBustRevision}`;
    }
    return null;
  }, [selectedEntry, diskPortraitIds, portraitBustRevision]);

  const handlePlayReveal = (card: HumanCard) => {
    setRevealItem({
      id: `editor-reveal-${card.templateId ?? card.uid}-${Date.now()}`,
      card,
      source: 'pack',
    });
  };

  return (
    <div className="font-sans-ui flex h-dvh w-full flex-col overflow-hidden bg-[#121317] text-white">
      {/* 顶部工具栏 */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#18191e] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <h1 className="text-base font-bold leading-tight tracking-wide text-white">
            卡牌编辑器
          </h1>

          {validation.valid ? (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300"
              data-testid="validation-status-pill"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Schema 校验通过 ({entries.length} 张)</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                const first = validation.issues[0];
                if (first && first.index >= 0 && entries[first.index]) {
                  setSelectedKey(entries[first.index]!.localKey);
                }
              }}
              data-testid="validation-status-pill"
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-rose-500/45 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/25"
            >
              <AlertCircle className="h-3.5 w-3.5" />
              <span>{validation.issues.length} 处校验待修正</span>
            </button>
          )}

          {hasUnsavedChanges && (
            <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
              有未保存改动
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadFromServer(selectedEntry?.template.id)}
            disabled={loading || saving}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-white/15 bg-white/6 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/12 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>重载磁盘</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveAll()}
            disabled={loading || saving || !validation.valid}
            data-testid="save-library-btn"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? '保存中...' : '保存并更新卡池'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSaveAndPublishGitHub()}
            disabled={loading || saving || !validation.valid}
            data-testid="publish-github-btn"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <UploadCloud className="h-3.5 w-3.5" />
            <span>一键保存并推到 GitHub</span>
          </button>

          <button
            type="button"
            onClick={handleOpenGameClick}
            data-testid="open-game-test-btn"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>一键打开游戏测试抽卡</span>
          </button>
        </div>
      </header>

      {/* 状态 Toast */}
      {toast && (
        <div
          role="status"
          data-testid="editor-toast"
          className={`fixed top-16 right-4 z-40 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${
            toast.kind === 'success'
              ? 'border-emerald-400/50 bg-emerald-950/90 text-emerald-100'
              : 'border-rose-400/50 bg-rose-950/90 text-rose-100'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* 主体三栏布局 */}
      {loading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-zinc-400">
          正在读取本地卡池与立绘目录...
        </div>
      ) : loadError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-rose-300">读取编辑器数据失败：{loadError}</p>
          <p className="text-xs text-zinc-400">
            请确认你是通过 <code className="text-zinc-200">npm run editor</code> 启动的本地服务。
          </p>
          <button
            type="button"
            onClick={() => void loadFromServer()}
            className="cursor-pointer rounded-[7px] bg-sky-500 px-4 py-2 text-xs font-semibold text-white"
          >
            重试连接
          </button>
        </div>
      ) : (
        <main className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[260px_minmax(0,1fr)_390px] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
          <CelebrityListSidebar
            entries={entries}
            selectedKey={selectedEntry?.localKey ?? null}
            diskPortraitIds={diskPortraitIds}
            issuesByIndex={issuesByIndex}
            dirtyKeys={dirtyKeys}
            onSelect={(key) => setSelectedKey(key)}
            onCreate={handleCreateCard}
            onDuplicate={handleDuplicateCard}
            onDelete={handleDeleteCard}
          />

          {selectedEntry ? (
            <CelebrityForm
              entry={selectedEntry}
              issues={selectedIssues}
              diskPortraitIds={diskPortraitIds}
              portraitBustRevision={portraitBustRevision}
              onUpdateTemplate={handleUpdateSelectedTemplate}
              onOpenCropper={() => {
                setPastedPortraitFile(null);
                setCropperOpen(true);
              }}
              onPastePortraitFromClipboard={() => void handlePasteFromClipboardButton()}
              onClearPortrait={() => {
                setEntries((prev) =>
                  prev.map((item) =>
                    item.localKey === selectedEntry.localKey
                      ? {
                          ...item,
                          stagedPortraitDataUrl: null,
                          markDeleteDiskPortrait: true,
                        }
                      : item,
                  ),
                );
              }}
            />
          ) : (
            <div className="flex items-center justify-center text-xs text-zinc-500">
              请在左侧选择或新建一张名人卡
            </div>
          )}

          {selectedEntry && previewCard && (
            <CardPreviewPane
              previewCard={previewCard}
              onZoomRadar={setZoomedCard}
              onOpenFullscreen={setFullscreenCard}
              onPlayReveal={handlePlayReveal}
            />
          )}
        </main>
      )}

      {/* 3:4 图片裁切与木刻/反色滤镜弹窗 */}
      {selectedEntry && (
        <PortraitCropperModal
          open={cropperOpen}
          cardName={selectedEntry.template.name}
          cardId={selectedEntry.template.id}
          rarity={selectedEntry.template.rarity}
          initialImageUrl={cropperInitialUrl}
          externalImageFile={pastedPortraitFile}
          onClose={() => {
            setCropperOpen(false);
            setPastedPortraitFile(null);
          }}
          onConfirm={(webpDataUrl) => {
            setEntries((prev) =>
              prev.map((item) =>
                item.localKey === selectedEntry.localKey
                  ? {
                      ...item,
                      stagedPortraitDataUrl: webpDataUrl,
                      markDeleteDiskPortrait: false,
                    }
                  : item,
              ),
            );
            setCropperOpen(false);
            setPastedPortraitFile(null);
            showToast('success', '已应用 3:4 立绘裁切，点击「保存并更新卡池」写入 .webp');
          }}
        />
      )}

      {/* 打开游戏测试前未保存提醒 */}
      {openGameConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[400px] rounded-xl border border-white/15 bg-[#1b1c20] p-5 text-white shadow-2xl">
            <h3 className="text-sm font-semibold">检测到尚有未保存修改</h3>
            <p className="mt-1.5 text-xs text-zinc-400">
              游戏页面从磁盘读取 <code>public/data/celebrities.json</code>。建议先保存卡池后再打开游戏测试抽卡。
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpenGameConfirmOpen(false)}
                className="cursor-pointer rounded-[7px] border border-white/15 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenGameConfirmOpen(false);
                  openMainGameTab();
                }}
                className="cursor-pointer rounded-[7px] border border-white/15 bg-white/8 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/15"
              >
                直接打开游戏
              </button>
              <button
                type="button"
                disabled={!validation.valid || saving}
                onClick={async () => {
                  const ok = await handleSaveAll();
                  if (ok) {
                    setOpenGameConfirmOpen(false);
                    openMainGameTab();
                  }
                }}
                className="cursor-pointer rounded-[7px] bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-45"
              >
                保存并打开游戏
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 直接复用游戏组件：六维放大弹窗、全屏卡面、S/F 专属 6 步揭晓动画 */}
      <GitPublishModal
        open={gitPublishOpen}
        onClose={() => setGitPublishOpen(false)}
        onSuccessNotice={(msg) => showToast('success', msg)}
      />
      <FullscreenCardView
        card={fullscreenCard}
        onClose={() => setFullscreenCard(null)}
        onZoomRadar={setZoomedCard}
      />
      <RadarZoomModal card={zoomedCard} onClose={() => setZoomedCard(null)} />
      <LegendaryRevealOverlay
        item={revealItem}
        onComplete={() => setRevealItem(null)}
        onZoomRadar={setZoomedCard}
      />
    </div>
  );
}
