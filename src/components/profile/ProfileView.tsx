import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowDownUp } from 'lucide-react';
import { computeSpecialCollectionProgress } from '../../engine/collectionStats';
import { getSellableCardsTotalGold, isCardSellable } from '../../engine/pricing';
import { useGameStore } from '../../store/useGameStore';
import { CORE_STAT_AXES, CoreStats, HumanCard, RARITY_META, RARITY_ORDER, Rarity } from '../../types/card';
import { HumanCardView } from '../card/HumanCardView';
import {
  CardLockedOverlay,
  CardSelectCheckbox,
  SelectionActionBar,
  useCardSelection,
} from '../card/SelectionControls';

const INITIAL_VISIBLE_COUNT = 24;
const LOAD_MORE_BATCH_SIZE = 24;

type PressHandlerFactory = ReturnType<typeof useCardSelection>['getPressHandlers'];

interface InventoryCardItemProps {
  card: HumanCard;
  selectionMode: boolean;
  isSelected: boolean;
  onToggleSelect: (uid: string) => void;
  onInspectCard: (card: HumanCard) => void;
  getPressHandlers: PressHandlerFactory;
  consumeSuppressedClick: (uid: string) => boolean;
}

const InventoryCardItem = memo(function InventoryCardItem({
  card,
  selectionMode,
  isSelected,
  onToggleSelect,
  onInspectCard,
  getPressHandlers,
  consumeSuppressedClick,
}: InventoryCardItemProps) {
  const isLocked = Boolean(card.isLocked);
  const canSelectItem = !isLocked;

  const pressHandlers = useMemo(
    () => getPressHandlers(card.uid, true, canSelectItem),
    [getPressHandlers, card.uid, canSelectItem],
  );

  const handleClick = useCallback(
    (clickedCard: HumanCard) => {
      if (consumeSuppressedClick(clickedCard.uid)) return;
      if (selectionMode) {
        if (!isLocked) {
          onToggleSelect(clickedCard.uid);
        }
        return;
      }
      onInspectCard(clickedCard);
    },
    [consumeSuppressedClick, selectionMode, isLocked, onToggleSelect, onInspectCard],
  );

  return (
    <div
      className="profile-card-item relative w-full select-none"
      data-testid={`collection-card-${card.uid}`}
      data-locked={isLocked ? 'true' : 'false'}
      {...pressHandlers}
    >
      {selectionMode && canSelectItem && (
        <CardSelectCheckbox
          uid={card.uid}
          cardName={card.name}
          selected={isSelected}
          onToggle={onToggleSelect}
        />
      )}

      {selectionMode && isLocked && <CardLockedOverlay />}

      <HumanCardView
        card={card}
        variant="grid"
        showLockedBadge={true}
        onZoomRadar={undefined}
        onClick={handleClick}
        enableTilt={false}
      />
    </div>
  );
});

interface ProfileViewProps {
  onZoomRadar: (card: HumanCard) => void;
  onInspectCard: (card: HumanCard) => void;
  externalNotice?: string | null;
}

type SubCategoryFilter = 'all' | 'S' | 'F' | 'ordinary' | 'A' | 'B' | 'C' | 'D';
type SortKey =
  | 'obtainedAt'
  | 'rarity'
  | 'totalScore'
  | 'domainRank'
  | 'goldValue'
  | keyof CoreStats;

const RARITY_DISPLAY_ORDER: readonly Rarity[] = [...RARITY_ORDER].reverse();

export function ProfileView({
  onZoomRadar: _onZoomRadar,
  onInspectCard,
  externalNotice,
}: ProfileViewProps) {
  const activeTab = useGameStore((s) => s.activeTab);
  const collectionIndex = useGameStore((s) => s.collectionIndex);
  const celebrities = useGameStore((s) => s.celebrities);
  const specialCards = useGameStore((s) => s.specialCards);
  const specialManifest = useGameStore((s) => s.specialManifest);
  const discoveredSpecialIds = useGameStore((s) => s.discoveredSpecialIds);
  const sellCollectionCards = useGameStore((s) => s.sellCollectionCards);
  const lockCards = useGameStore((s) => s.lockCards);
  const setActiveTab = useGameStore((s) => s.setActiveTab);

  // 第 1 排“特殊”“已锁定”可与第 2/3 排组合（状态存入 Store 内存以便切页卸载后恢复）
  const profilePrefs = useGameStore((s) => s.profilePrefs);
  const setProfilePrefs = useGameStore((s) => s.setProfilePrefs);
  const { specialOnly, lockedOnly, subFilter, sortKey, sortAsc } = profilePrefs;

  const setSpecialOnly = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      setProfilePrefs((prev) => ({
        ...prev,
        specialOnly: typeof value === 'function' ? value(prev.specialOnly) : value,
      }));
    },
    [setProfilePrefs],
  );
  const setLockedOnly = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      setProfilePrefs((prev) => ({
        ...prev,
        lockedOnly: typeof value === 'function' ? value(prev.lockedOnly) : value,
      }));
    },
    [setProfilePrefs],
  );
  const setSubFilter = useCallback(
    (value: SubCategoryFilter | ((prev: SubCategoryFilter) => SubCategoryFilter)) => {
      setProfilePrefs((prev) => ({
        ...prev,
        subFilter: typeof value === 'function' ? value(prev.subFilter) : value,
      }));
    },
    [setProfilePrefs],
  );
  const setSortKey = useCallback(
    (value: SortKey) => {
      setProfilePrefs({ sortKey: value });
    },
    [setProfilePrefs],
  );
  const setSortAsc = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      setProfilePrefs((prev) => ({
        ...prev,
        sortAsc: typeof value === 'function' ? value(prev.sortAsc) : value,
      }));
    },
    [setProfilePrefs],
  );

  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [sAlertOpen, setSAlertOpen] = useState(false);
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_COUNT);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const {
    selectionMode,
    selectedUids,
    exitSelection,
    toggleSelect,
    clearSelection,
    selectAll,
    enterAndSelectAll,
    pruneSelection,
    getPressHandlers,
    consumeSuppressedClick,
  } = useCardSelection();

  useEffect(() => {
    if (activeTab !== 'profile') {
      exitSelection();
      setBatchConfirmOpen(false);
    }
  }, [activeTab, exitSelection]);

  useEffect(() => {
    pruneSelection(
      new Set(
        collectionIndex.orderedUids.filter((uid) => !collectionIndex.byUid[uid]?.isLocked),
      ),
    );
  }, [collectionIndex, pruneSelection]);

  const rarityCounts = collectionIndex.rarityCounts;

  const specialProgress = useMemo(
    () =>
      computeSpecialCollectionProgress(
        specialCards.length > 0 ? specialCards : celebrities,
        discoveredSpecialIds,
        specialManifest,
      ),
    [specialCards, celebrities, discoveredSpecialIds, specialManifest],
  );

  const filteredAndSorted = useMemo(() => {
    // 优先从已经预先分桶的 UID 列表切入，避免每次筛选全量扫描整份库存
    let sourceUids: readonly string[];
    if (
      subFilter === 'S' ||
      subFilter === 'F' ||
      subFilter === 'A' ||
      subFilter === 'B' ||
      subFilter === 'C' ||
      subFilter === 'D'
    ) {
      sourceUids = collectionIndex.byRarity[subFilter];
    } else if (subFilter === 'ordinary') {
      sourceUids = collectionIndex.ordinaryUids;
    } else if (specialOnly) {
      sourceUids = collectionIndex.specialUids;
    } else {
      sourceUids = collectionIndex.orderedUids;
    }

    const filtered: HumanCard[] = [];
    for (const uid of sourceUids) {
      const card = collectionIndex.byUid[uid];
      if (!card) continue;
      if (specialOnly && !card.isCelebrity) continue;
      if (lockedOnly && !card.isLocked) continue;
      filtered.push(card);
    }

    return filtered.sort((a, b) => {
      let diff = 0;
      switch (sortKey) {
        case 'obtainedAt':
          diff = a.obtainedAt - b.obtainedAt;
          break;
        case 'rarity':
          diff = RARITY_META[a.rarity].rankOrder - RARITY_META[b.rarity].rankOrder;
          break;
        case 'totalScore':
          diff = a.totalScore - b.totalScore;
          break;
        case 'domainRank': {
          const rankA = a.domainRank ?? Number.MAX_SAFE_INTEGER;
          const rankB = b.domainRank ?? Number.MAX_SAFE_INTEGER;
          diff = rankB - rankA;
          break;
        }
        case 'goldValue':
          diff = a.goldValue - b.goldValue;
          break;
        default:
          diff = a.stats[sortKey] - b.stats[sortKey];
          break;
      }

      if (diff === 0) {
        diff = a.obtainedAt - b.obtainedAt;
      }
      return sortAsc ? diff : -diff;
    });
  }, [collectionIndex, specialOnly, lockedOnly, subFilter, sortKey, sortAsc]);

  const visibleCards = useMemo(
    () => filteredAndSorted.slice(0, visibleCount),
    [filteredAndSorted, visibleCount],
  );
  const hasMoreCards = visibleCount < filteredAndSorted.length;

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_COUNT);
  }, [specialOnly, lockedOnly, subFilter, sortKey, sortAsc]);

  useEffect(() => {
    if (!hasMoreCards || activeTab !== 'profile') {
      return;
    }
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const scrollRoot = sentinel.closest('[data-testid="page-profile"]');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) =>
            Math.min(filteredAndSorted.length, prev + LOAD_MORE_BATCH_SIZE),
          );
        }
      },
      {
        root: scrollRoot,
        rootMargin: '300px 0px',
      },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreCards, activeTab, filteredAndSorted.length]);

  const selectableFilteredUids = useMemo(
    () => filteredAndSorted.filter((c) => !c.isLocked).map((c) => c.uid),
    [filteredAndSorted],
  );
  const allFilteredSelected =
    selectableFilteredUids.length > 0 &&
    selectableFilteredUids.every((uid) => selectedUids.has(uid));

  const selectedCards: HumanCard[] = [];
  for (const uid of selectedUids) {
    const card = collectionIndex.byUid[uid];
    if (card && !card.isLocked) selectedCards.push(card);
  }
  const selectedSellableCards = selectedCards.filter((c) => isCardSellable(c));
  const selectedSCount = selectedSellableCards.filter((c) => c.rarity === 'S').length;
  const selectedFCount = selectedSellableCards.filter((c) => c.rarity === 'F').length;
  const selectedHasSF = selectedSCount > 0 || selectedFCount > 0;
  const selectedHasSAF = selectedCards.some(
    (c) => c.rarity === 'S' || c.rarity === 'A' || c.rarity === 'F',
  );
  const selectedSellableGold = getSellableCardsTotalGold(selectedSellableCards);

  const executeBatchSell = () => {
    const targetUids = selectedCards.map((c) => c.uid);
    const res = sellCollectionCards(targetUids);
    setBatchConfirmOpen(false);
    exitSelection();
    if (res.soldCount > 0) {
      setNotice({
        kind: 'ok',
        text: `已售出 ${res.soldCount} 张人物卡，获得 ${res.goldEarned}G`,
      });
    }
    if (res.skippedSCount > 0) {
      setSAlertOpen(true);
    }
  };

  const handleBatchSellClick = () => {
    if (selectedCards.length === 0) return;
    if (selectedHasSAF) {
      setBatchConfirmOpen(true);
      return;
    }
    executeBatchSell();
  };

  const handleBatchLockClick = () => {
    if (selectedUids.size === 0) return;
    const lockedCount = lockCards(Array.from(selectedUids));
    clearSelection();
    if (lockedCount > 0) {
      setNotice({
        kind: 'ok',
        text: `已锁定 ${lockedCount} 张人物卡`,
      });
    }
  };

  const handleToggleSelectAll = () => {
    if (!selectionMode) {
      enterAndSelectAll(selectableFilteredUids);
      return;
    }
    if (allFilteredSelected) {
      clearSelection();
    } else {
      selectAll(selectableFilteredUids);
    }
  };

  const isAllFilterActive = !specialOnly && !lockedOnly && subFilter === 'all';
  const toggleSubFilter = (target: Exclude<SubCategoryFilter, 'all'>) => {
    setSubFilter((prev) => (prev === target ? 'all' : target));
  };

  const portalToBody = (node: ReactNode) =>
    typeof document !== 'undefined' ? createPortal(node, document.body) : node;

  return (
    <div
      className="font-sans-ui space-y-5 pb-28 text-white"
      data-testid="profile-view"
      data-no-swipe={selectionMode ? 'true' : undefined}
    >
      {/* 顶部标题、纯汉字稀有度统计与左对齐纯文本特殊卡收集进度 */}
      <div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-lg font-bold text-white sm:text-xl">人物库存</h1>

          <div className="flex flex-wrap items-center gap-1.5" data-testid="collection-rarity-stats">
            {RARITY_DISPLAY_ORDER.map((r) => (
              <span
                key={r}
                className="rounded-[7px] border border-white/12 bg-white/[0.04] px-2.5 py-1 text-xs text-neutral-200 tabular-nums"
              >
                {RARITY_META[r].label} {rarityCounts[r]}
              </span>
            ))}
          </div>
        </div>

        <p
          data-testid="collection-special-progress"
          className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-300 tabular-nums"
        >
          <span>{`特殊 ${specialProgress.unlockedSpecial}/${specialProgress.totalSpecial}`}</span>
          <span aria-hidden="true" className="text-white/25">|</span>
          <span>{`神 ${specialProgress.unlockedS}/${specialProgress.totalS}`}</span>
          <span aria-hidden="true" className="text-white/25">|</span>
          <span>{`区 ${specialProgress.unlockedF}/${specialProgress.totalF}`}</span>
        </p>
      </div>

      {(notice || externalNotice) && (
        <div
          data-testid="profile-notice"
          className={`rounded-[7px] border px-3.5 py-2 text-xs ${
            notice?.kind === 'err'
              ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
              : 'border-white/20 bg-white/8 text-white'
          }`}
        >
          {notice ? notice.text : externalNotice}
        </div>
      )}

      {/* 精确 5 排筛选与排序卡片 */}
      <div
        data-testid="profile-filter-card"
        className="space-y-2.5 rounded-[7px] border border-white/12 bg-white/[0.03] p-3.5"
      >
        {/* 第 1 排：全部 | 特殊 | 已锁定 */}
        <div className="flex flex-wrap items-center gap-1.5" data-testid="filter-row-1">
          <button
            type="button"
            onClick={() => {
              setSpecialOnly(false);
              setLockedOnly(false);
              setSubFilter('all');
            }}
            data-testid="filter-all"
            aria-pressed={isAllFilterActive}
            className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium ${
              isAllFilterActive
                ? 'border-white bg-white text-[#1a1a1a]'
                : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
            }`}
          >
            全部
          </button>

          <button
            type="button"
            onClick={() => setSpecialOnly((prev) => !prev)}
            data-testid="filter-special"
            aria-pressed={specialOnly}
            className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium ${
              specialOnly
                ? 'border-white bg-white text-[#1a1a1a]'
                : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
            }`}
          >
            特殊
          </button>

          <button
            type="button"
            onClick={() => setLockedOnly((prev) => !prev)}
            data-testid="filter-locked"
            aria-pressed={lockedOnly}
            className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium ${
              lockedOnly
                ? 'border-white bg-white text-[#1a1a1a]'
                : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
            }`}
          >
            已锁定
          </button>
        </div>

        {/* 第 2 排：只看神 | 只看区 | 只看普通人 */}
        <div className="flex flex-wrap items-center gap-1.5" data-testid="filter-row-2">
          {(
            [
              ['S', '只看神', 'filter-source-god'],
              ['F', '只看区', 'filter-source-qu'],
              ['ordinary', '只看普通人', 'filter-source-ordinary'],
            ] as const
          ).map(([key, label, testId]) => (
            <button
              key={key}
              type="button"
              onClick={() => toggleSubFilter(key)}
              data-testid={testId}
              aria-pressed={subFilter === key}
              className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium ${
                subFilter === key
                  ? 'border-white bg-white text-[#1a1a1a]'
                  : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 第 3 排：超人 | 顶级 | 人上人 | NPC */}
        <div className="flex flex-wrap items-center gap-1.5" data-testid="filter-row-3">
          {(['A', 'B', 'C', 'D'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => toggleSubFilter(r)}
              data-testid={`filter-rarity-${r}`}
              aria-pressed={subFilter === r}
              className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium ${
                subFilter === r
                  ? 'border-white bg-white text-[#1a1a1a]'
                  : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
              }`}
            >
              {RARITY_META[r].label}
            </button>
          ))}
        </div>

        {/* 第 4 排：排序选项（无时代筛选） */}
        <div className="flex flex-wrap items-center gap-1.5" data-testid="filter-row-4">
          <select
            aria-label="排序方式"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            data-testid="sort-key-select"
            className="rounded-[7px] border border-white/18 bg-[#121212] px-2.5 py-1 text-xs text-white focus:outline-none"
          >
            <option value="obtainedAt">最新获得</option>
            <option value="rarity">稀有度</option>
            <option value="totalScore">综合评分</option>
            <option value="domainRank">领域排名</option>
            <option value="goldValue">售卖价值</option>
            {CORE_STAT_AXES.map((axis) => (
              <option key={axis.key} value={axis.key}>
                单项：{axis.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSortAsc((prev) => !prev)}
            data-testid="sort-dir-btn"
            className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-white/18 bg-white/8 px-2.5 py-1 text-xs text-white hover:bg-white/16"
          >
            <ArrowDownUp className="h-3.5 w-3.5" />
            <span>{sortAsc ? '升序' : '降序'}</span>
          </button>
        </div>

        {/* 第 5 排：靠右放置全选按钮（未进入时直接进入选择模式并全选未锁定卡，已进入时与底栏全选双向同步） */}
        <div className="flex items-center justify-end" data-testid="filter-row-5">
          <button
            type="button"
            onClick={handleToggleSelectAll}
            disabled={selectableFilteredUids.length === 0 && !selectionMode}
            data-testid="profile-select-all-btn"
            aria-pressed={selectionMode && allFilteredSelected}
            className={`cursor-pointer rounded-[7px] border px-3.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45 ${
              selectionMode && allFilteredSelected
                ? 'border-white bg-white text-[#1a1a1a]'
                : 'border-white/20 bg-white/8 text-white hover:bg-white/16'
            }`}
          >
            全选
          </button>
        </div>
      </div>

      {/* 卡册展示网格（右上角无锁定键，禁用列表直接点击六维图，长按进入多选） */}
      {collectionIndex.orderedUids.length === 0 ? (
        <div
          data-testid="collection-empty-state"
          className="flex flex-col items-center justify-center rounded-[7px] border border-white/12 bg-white/[0.02] px-4 py-12 text-center"
        >
          <p className="text-sm text-neutral-300">库存中还没有任何人物卡</p>
          <p className="mt-1 text-xs text-neutral-500">
            前往开包页拆封卡包即可收集人物卡
          </p>
          <button
            type="button"
            onClick={() => setActiveTab('pack')}
            className="mt-4 cursor-pointer rounded-[7px] bg-white px-5 py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-white/90"
          >
            前往开包
          </button>
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="rounded-[7px] border border-white/12 bg-white/[0.02] px-4 py-10 text-center text-sm text-neutral-400">
          当前筛选条件下暂无符合条件的人物卡
        </div>
      ) : (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
          data-testid="collection-grid"
        >
          {visibleCards.map((card) => (
            <InventoryCardItem
              key={card.uid}
              card={card}
              selectionMode={selectionMode}
              isSelected={selectedUids.has(card.uid)}
              onToggleSelect={toggleSelect}
              onInspectCard={onInspectCard}
              getPressHandlers={getPressHandlers}
              consumeSuppressedClick={consumeSuppressedClick}
            />
          ))}
        </div>
      )}

      {hasMoreCards && (
        <div
          ref={sentinelRef}
          data-testid="collection-load-more-sentinel"
          aria-hidden="true"
          className="h-4 w-full"
        />
      )}

      <SelectionActionBar
        open={activeTab === 'profile' && selectionMode}
        selectedCount={selectedUids.size}
        selectedGoldTotal={selectedSellableGold}
        allSelected={allFilteredSelected}
        hasSelectable={selectableFilteredUids.length > 0}
        onToggleSelectAll={handleToggleSelectAll}
        onSell={handleBatchSellClick}
        onLock={handleBatchLockClick}
        onCancel={exitSelection}
      />

      {sAlertOpen &&
        portalToBody(
          <div
            onClick={() => setSAlertOpen(false)}
            data-testid="s-unsellable-alert"
            role="alertdialog"
            aria-modal="true"
            className="font-sans-ui fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 text-white"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-[7px] border border-white/25 bg-[#1a1a1a] p-5 text-center shadow-2xl"
            >
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-[7px] bg-white/10 text-white">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h4 className="text-sm font-bold text-white">神级卡不可售卖</h4>
              <p className="mt-2 text-xs leading-relaxed text-neutral-300">
                「神」级名人卡仅可保留收藏，无法直接售卖换取金币。
              </p>
              <button
                type="button"
                onClick={() => setSAlertOpen(false)}
                data-testid="s-unsellable-close-btn"
                className="mt-4 w-full cursor-pointer rounded-[7px] bg-white py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-white/90"
              >
                知道了
              </button>
            </div>
          </div>,
        )}

      {batchConfirmOpen &&
        portalToBody(
          <div
            onClick={() => setBatchConfirmOpen(false)}
            data-testid="sell-confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            className="font-sans-ui fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 text-white"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-[7px] border border-amber-300/45 bg-[#1a1a1a] p-5 text-center shadow-2xl"
            >
              <h4 className="text-sm font-bold text-white">确认批量售出所选人物卡？</h4>
              <p className="mt-2 text-xs leading-relaxed text-neutral-300">
                {selectedHasSF
                  ? `本次出售包含 ${[
                      selectedSCount > 0 ? `${selectedSCount} 张神卡` : null,
                      selectedFCount > 0 ? `${selectedFCount} 张区卡` : null,
                    ]
                      .filter(Boolean)
                      .join(' / ')}，共可获得 ${selectedSellableGold}G，确认出售吗？`
                  : `将销毁 ${selectedSellableCards.length} 张可售人物卡并获得 ${selectedSellableGold}G，操作不可撤销。`}
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={executeBatchSell}
                  data-testid="confirm-sell-btn"
                  className="flex-1 cursor-pointer rounded-[7px] bg-amber-400 py-2 text-sm font-semibold text-[#1a1a1a] hover:bg-amber-300"
                >
                  确认售出
                </button>
                <button
                  type="button"
                  onClick={() => setBatchConfirmOpen(false)}
                  data-testid="cancel-sell-btn"
                  className="flex-1 cursor-pointer rounded-[7px] border border-white/20 bg-white/10 py-2 text-sm text-white hover:bg-white/20"
                >
                  取消
                </button>
              </div>
            </div>
          </div>,
        )}
    </div>
  );
}
