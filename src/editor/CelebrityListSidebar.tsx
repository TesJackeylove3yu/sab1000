import { useState } from 'react';
import { AlertCircle, Copy, Image as ImageIcon, Plus, Search, Trash2 } from 'lucide-react';
import { SchemaValidationIssue } from '../services/celebritySchema';
import { EditorCardEntry } from './editorTypes';

interface CelebrityListSidebarProps {
  entries: EditorCardEntry[];
  selectedKey: string | null;
  diskPortraitIds: ReadonlySet<string>;
  issuesByIndex: ReadonlyMap<number, SchemaValidationIssue[]>;
  dirtyKeys: ReadonlySet<string>;
  onSelect: (localKey: string) => void;
  onCreate: (rarity: 'S' | 'F') => void;
  onDuplicate: (localKey: string) => void;
  onDelete: (localKey: string, alsoDeleteDiskPortrait: boolean) => void;
}

export function CelebrityListSidebar({
  entries,
  selectedKey,
  diskPortraitIds,
  issuesByIndex,
  dirtyKeys,
  onSelect,
  onCreate,
  onDuplicate,
  onDelete,
}: CelebrityListSidebarProps) {
  const [searchText, setSearchText] = useState('');
  const [rarityFilter, setRarityFilter] = useState<'ALL' | 'S' | 'F'>('ALL');
  const [pendingDeleteEntry, setPendingDeleteEntry] = useState<EditorCardEntry | null>(null);
  const [deleteDiskPortraitChecked, setDeleteDiskPortraitChecked] = useState(true);

  const sCount = entries.filter((e) => e.template.rarity === 'S').length;
  const fCount = entries.filter((e) => e.template.rarity === 'F').length;

  const query = searchText.trim().toLowerCase();
  const filtered = entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => {
      if (rarityFilter !== 'ALL' && entry.template.rarity !== rarityFilter) {
        return false;
      }
      if (!query) return true;
      return (
        entry.template.name.toLowerCase().includes(query) ||
        entry.template.originalName.toLowerCase().includes(query) ||
        entry.template.id.toLowerCase().includes(query)
      );
    });

  const openDeleteDialog = (entry: EditorCardEntry) => {
    setPendingDeleteEntry(entry);
    const lookupId = entry.originalId ?? entry.template.id;
    setDeleteDiskPortraitChecked(diskPortraitIds.has(lookupId) || diskPortraitIds.has(entry.template.id));
  };

  return (
    <aside className="flex h-full flex-col border-b border-white/10 bg-[#17181c] lg:border-r lg:border-b-0">
      <div className="border-b border-white/10 p-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wide text-zinc-200">
            名人卡池 ({entries.length})
          </h2>
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-300">
              神 {sCount}
            </span>
            <span className="rounded bg-zinc-700/80 px-1.5 py-0.5 font-semibold text-zinc-200">
              区 {fCount}
            </span>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onCreate('S')}
            data-testid="create-s-card-btn"
            className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-[7px] border border-sky-400/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建 S 卡</span>
          </button>
          <button
            type="button"
            onClick={() => onCreate('F')}
            data-testid="create-f-card-btn"
            className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-[7px] border border-white/20 bg-white/8 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-white/15"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建 F 卡</span>
          </button>
        </div>

        <div className="relative mt-2.5">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜索中文名 / 原名 / ID..."
            className="w-full rounded-[7px] border border-white/10 bg-black/30 py-1.5 pr-2.5 pl-8 text-xs text-white placeholder:text-zinc-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1 rounded-[7px] bg-black/30 p-1">
          {(['ALL', 'S', 'F'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setRarityFilter(tab)}
              className={`cursor-pointer rounded-[5px] py-1 text-[11px] font-medium transition ${
                rarityFilter === tab
                  ? 'bg-white/15 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab === 'ALL' ? '全部' : tab === 'S' ? '仅 S (神)' : '仅 F (区)'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {filtered.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-500">没有匹配的名人卡</p>
        ) : (
          filtered.map(({ entry, index }) => {
            const selected = entry.localKey === selectedKey;
            const issues = issuesByIndex.get(index) ?? [];
            const isDirty = dirtyKeys.has(entry.localKey);
            const hasStagedImg = Boolean(entry.stagedPortraitDataUrl);
            const hasDiskImg =
              !entry.markDeleteDiskPortrait &&
              (diskPortraitIds.has(entry.template.id) ||
                (entry.originalId !== null && diskPortraitIds.has(entry.originalId)));

            return (
              <div
                key={entry.localKey}
                className={`group rounded-lg border p-2.5 transition ${
                  selected
                    ? 'border-sky-400/70 bg-sky-500/12'
                    : 'border-white/8 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelect(entry.localKey)}
                    data-testid={`sidebar-card-${entry.template.id}`}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold ${
                          entry.template.rarity === 'S'
                            ? 'bg-gradient-to-br from-sky-400 via-fuchsia-400 to-amber-300 text-slate-950'
                            : 'border border-white/25 bg-zinc-900 text-white'
                        }`}
                      >
                        {entry.template.rarity === 'S' ? '神' : '区'}
                      </span>
                      <span className="font-songti-name truncate text-sm font-bold text-white">
                        {entry.template.name || '未命名'}
                      </span>
                      {isDirty && (
                        <span
                          title="有未保存改动"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                        />
                      )}
                      {issues.length > 0 && (
                        <span
                          title={`${issues.length} 项校验错误`}
                          className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-rose-400"
                        >
                          <AlertCircle className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-400">
                      <span className="truncate font-mono">{entry.template.id}</span>
                    </div>

                    <div className="mt-1.5 flex items-center gap-1.5">
                      {hasStagedImg ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          <ImageIcon className="h-2.5 w-2.5" />
                          新裁切图待保存
                        </span>
                      ) : hasDiskImg ? (
                        <span className="inline-flex items-center gap-1 rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-zinc-300">
                          <ImageIcon className="h-2.5 w-2.5" />
                          已绑定 .webp
                        </span>
                      ) : (
                        <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-500">
                          使用 SVG 底图
                        </span>
                      )}
                    </div>
                  </button>

                  <div className="flex shrink-0 flex-col gap-1 opacity-80 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => onDuplicate(entry.localKey)}
                      title="复制此卡"
                      aria-label={`复制 ${entry.template.name}`}
                      className="cursor-pointer rounded p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeleteDialog(entry)}
                      disabled={entries.length <= 1}
                      title={entries.length <= 1 ? '至少保留 1 张卡牌' : '删除此卡'}
                      aria-label={`删除 ${entry.template.name}`}
                      className="cursor-pointer rounded p-1 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 删除确认弹窗 */}
      {pendingDeleteEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-[380px] rounded-xl border border-white/15 bg-[#1b1c20] p-5 text-white shadow-2xl">
            <h3 className="text-sm font-semibold">
              确认删除「<span className="font-songti-name">{pendingDeleteEntry.template.name}</span>」？
            </h3>
            <p className="mt-1.5 text-xs text-zinc-400">
              ID: <code className="text-zinc-200">{pendingDeleteEntry.template.id}</code> · 保存卡池后将从 <code className="text-zinc-200">celebrities.json</code> 移除。
            </p>

            {(diskPortraitIds.has(pendingDeleteEntry.template.id) ||
              (pendingDeleteEntry.originalId !== null &&
                diskPortraitIds.has(pendingDeleteEntry.originalId))) && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-[7px] border border-white/10 bg-black/25 px-3 py-2 text-xs text-zinc-200">
                <input
                  type="checkbox"
                  checked={deleteDiskPortraitChecked}
                  onChange={(e) => setDeleteDiskPortraitChecked(e.target.checked)}
                  className="h-4 w-4 accent-rose-500"
                />
                <span>同时删除本地立绘文件 ({pendingDeleteEntry.originalId ?? pendingDeleteEntry.template.id}.webp)</span>
              </label>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteEntry(null)}
                className="cursor-pointer rounded-[7px] border border-white/15 px-3.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  onDelete(pendingDeleteEntry.localKey, deleteDiskPortraitChecked);
                  setPendingDeleteEntry(null);
                }}
                data-testid="confirm-delete-card-btn"
                className="cursor-pointer rounded-[7px] bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
