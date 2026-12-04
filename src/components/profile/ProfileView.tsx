import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowDownUp, Gift } from 'lucide-react';
import { getSellableCardsTotalGold, isCardSellable } from '../../engine/pricing';
import { useGameStore } from '../../store/useGameStore';
import { CORE_STAT_AXES, CoreStats, HumanCard, RARITY_META, RARITY_ORDER, Rarity } from '../../types/card';
import { HumanCardView } from '../card/HumanCardView';
import {
  CardSelectCheckbox,
  SelectionActionBar,
  useCardSelection,
} from '../card/SelectionControls';

interface ProfileViewProps {
  onZoomRadar: (card: HumanCard) => void;
  onInspectCard: (card: HumanCard) => void;
  externalNotice?: string | null;
}

type RarityFilter = 'all' | Rarity;
type SourceFilter = 'all' | 'god' | 'qu' | 'ordinary';
type SortKey =
  | 'obtainedAt'
  | 'rarity'
  | 'totalScore'
  | 'domainRank'
  | 'goldValue'
  | keyof CoreStats;

const RARITY_DISPLAY_ORDER: readonly Rarity[] = [...RARITY_ORDER].reverse();

export function ProfileView({
  onZoomRadar,
  onInspectCard,
  externalNotice,
}: ProfileViewProps) {
  const activeTab = useGameStore((s) => s.activeTab);
  const collection = useGameStore((s) => s.collection);
  const redeemGiftCode = useGameStore((s) => s.redeemGiftCode);
  const sellCollectionCards = useGameStore((s) => s.sellCollectionCards);
  const setActiveTab = useGameStore((s) => s.setActiveTab);

  const [rarityFilter, setRarityFilter] = useState<RarityFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [eraFilter, setEraFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('obtainedAt');
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  const [giftInput, setGiftInput] = useState<string>('');
  const [giftNotice, setGiftNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [sAlertOpen, setSAlertOpen] = useState(false);
  const [batchConfirmOpen, setBatchConfirmOpen] = useState(false);

  const {
    selectionMode,
    selectedUids,
    exitSelection,
    toggleSelect,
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
    pruneSelection(new Set(collection.map((c) => c.uid)));
  }, [collection, pruneSelection]);

  const availableEras = useMemo(() => {
    const set = new Set<string>();
    for (const c of collection) {
      if (c.era) set.add(c.era);
    }
    return Array.from(set);
  }, [collection]);

  const rarityCounts = useMemo(() => {
    const counts: Record<Rarity, number> = { F: 0, D: 0, C: 0, B: 0, A: 0, S: 0 };
    for (const c of collection) {
      counts[c.rarity] += 1;
    }
    return counts;
  }, [collection]);

  const filteredAndSorted = useMemo(() => {
    const filtered = collection.filter((card) => {
      if (rarityFilter !== 'all' && card.rarity !== rarityFilter) return false;
      if (sourceFilter === 'god' && card.rarity !== 'S') return false;
      if (sourceFilter === 'qu' && card.rarity !== 'F') return false;
      if (sourceFilter === 'ordinary' && card.isCelebrity) return false;
      if (eraFilter !== 'all' && card.era !== eraFilter) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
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
  }, [collection, rarityFilter, sourceFilter, eraFilter, sortKey, sortAsc]);

  const selectedCards = collection.filter((c) => selectedUids.has(c.uid));
  const selectedSellableCards = selectedCards.filter((c) => isCardSellable(c));
  const selectedHasS = selectedCards.some((c) => !isCardSellable(c));
  const selectedHasAF = selectedCards.some((c) => c.rarity === 'A' || c.rarity === 'F');
  const selectedSellableGold = getSellableCardsTotalGold(selectedSellableCards);

  const executeBatchSell = () => {
    const targetUids = selectedCards.map((c) => c.uid);
    const res = sellCollectionCards(targetUids);
    setBatchConfirmOpen(false);
    exitSelection();
    if (res.soldCount > 0) {
      setGiftNotice({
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
    if (selectedSellableCards.length === 0 && selectedHasS) {
      setSAlertOpen(true);
      return;
    }
    if (selectedHasAF) {
      setBatchConfirmOpen(true);
      return;
    }
    executeBatchSell();
  };

  const handleRedeemSubmit = (e: FormEvent) => {
    e.preventDefault();
    const res = redeemGiftCode(giftInput);
    if (!res.ok) {
      setGiftNotice({ kind: 'err', text: res.error });
      return;
    }
    const label = RARITY_META[res.card.rarity].label;
    setGiftInput('');
    setGiftNotice({
      kind: 'ok',
      text: `成功接收「${label}」人物卡「${res.card.name}」`,
    });
  };

  const portalToBody = (node: ReactNode) =>
    typeof document !== 'undefined' ? createPortal(node, document.body) : node;

  return (
    <div className="font-sans-ui space-y-5 pb-14 text-white" data-testid="profile-view">
      {/* 顶部标题与纯汉字稀有度统计（无副标题小字） */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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

      {/* 顶部赠卡码接收入口 */}
      <form
        onSubmit={handleRedeemSubmit}
        className="flex flex-col gap-2 rounded-[7px] border border-white/12 bg-white/[0.03] p-3 sm:flex-row"
      >
        <input
          type="text"
          value={giftInput}
          onChange={(e) => setGiftInput(e.target.value)}
          placeholder="在此粘贴好友分享的赠卡码..."
          data-testid="gift-redeem-input"
          className="min-w-0 flex-1 rounded-[7px] border border-white/18 bg-[#121212] px-3 py-2 text-sm text-white placeholder:text-neutral-500 focus:border-white/50 focus:outline-none"
        />
        <button
          type="submit"
          data-testid="gift-redeem-btn"
          className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] bg-white px-4 py-2 text-sm font-semibold text-[#1a1a1a] transition hover:bg-white/90"
        >
          <Gift className="h-4 w-4" />
          <span>接收赠卡</span>
        </button>
      </form>

      {(giftNotice || externalNotice) && (
        <div
          data-testid="profile-notice"
          className={`rounded-[7px] border px-3.5 py-2 text-xs ${
            giftNotice?.kind === 'err'
              ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
              : 'border-white/20 bg-white/8 text-white'
          }`}
        >
          {giftNotice ? giftNotice.text : externalNotice}
        </div>
      )}

      {/* 筛选与排序栏 */}
      <div className="space-y-2.5 rounded-[7px] border border-white/12 bg-white/[0.03] p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRarityFilter('all')}
            data-testid="filter-rarity-all"
            className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium transition ${
              rarityFilter === 'all'
                ? 'border-white bg-white text-[#1a1a1a]'
                : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
            }`}
          >
            全部
          </button>
          {RARITY_DISPLAY_ORDER.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRarityFilter(r)}
              data-testid={`filter-rarity-${r}`}
              className={`cursor-pointer rounded-[7px] border px-3 py-1 text-xs font-medium transition ${
                rarityFilter === r
                  ? 'border-white bg-white text-[#1a1a1a]'
                  : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
              }`}
            >
              {RARITY_META[r].label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', '全部来源'],
                ['god', '仅看神'],
                ['qu', '仅看区'],
                ['ordinary', '仅看普通人'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSourceFilter(key)}
                data-testid={`filter-source-${key}`}
                className={`cursor-pointer rounded-[7px] border px-2.5 py-1 text-xs transition ${
                  sourceFilter === key
                    ? 'border-white bg-white text-[#1a1a1a] font-medium'
                    : 'border-white/15 bg-white/5 text-neutral-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}

            <select
              aria-label="按时代筛选"
              value={eraFilter}
              onChange={(e) => setEraFilter(e.target.value)}
              data-testid="filter-era-select"
              className="rounded-[7px] border border-white/18 bg-[#121212] px-2.5 py-1 text-xs text-white focus:outline-none"
            >
              <option value="all">全部时代</option>
              {availableEras.map((era) => (
                <option key={era} value={era}>
                  {era}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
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
              className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-white/18 bg-white/8 px-2.5 py-1 text-xs text-white transition hover:bg-white/16"
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              <span>{sortAsc ? '升序' : '降序'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 卡册展示网格（长按触发多选，无说明小字） */}
      {collection.length === 0 ? (
        <div
          data-testid="collection-empty-state"
          className="flex flex-col items-center justify-center rounded-[7px] border border-white/12 bg-white/[0.02] px-4 py-12 text-center"
        >
          <p className="text-sm text-neutral-300">库存中还没有任何人物卡</p>
          <p className="mt-1 text-xs text-neutral-500">
            前往开包页拆封卡包，或在上方输入赠卡码接收人物卡
          </p>
          <button
            type="button"
            onClick={() => setActiveTab('pack')}
            className="mt-4 cursor-pointer rounded-[7px] bg-white px-5 py-2 text-sm font-semibold text-[#1a1a1a] transition hover:bg-white/90"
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
          {filteredAndSorted.map((card) => {
            const pressHandlers = getPressHandlers(card.uid, true);
            const isSelected = selectedUids.has(card.uid);

            return (
              <div
                key={card.uid}
                className="relative w-full select-none"
                data-testid={`collection-card-${card.uid}`}
                {...pressHandlers}
              >
                {selectionMode && (
                  <CardSelectCheckbox
                    uid={card.uid}
                    cardName={card.name}
                    selected={isSelected}
                    onToggle={toggleSelect}
                  />
                )}

                <HumanCardView
                  card={card}
                  onZoomRadar={selectionMode ? undefined : onZoomRadar}
                  onClick={(clickedCard) => {
                    if (consumeSuppressedClick(clickedCard.uid)) return;
                    if (selectionMode) {
                      toggleSelect(clickedCard.uid);
                      return;
                    }
                    onInspectCard(clickedCard);
                  }}
                  enableTilt={!selectionMode}
                />
              </div>
            );
          })}
        </div>
      )}

      <SelectionActionBar
        open={activeTab === 'profile' && selectionMode}
        selectedCount={selectedUids.size}
        onSell={handleBatchSellClick}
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
                「神」级名人卡仅可保留收藏或通过赠卡码转赠他人，无法直接售卖换取金币。
              </p>
              <button
                type="button"
                onClick={() => setSAlertOpen(false)}
                data-testid="s-unsellable-close-btn"
                className="mt-4 w-full cursor-pointer rounded-[7px] bg-white py-2 text-sm font-semibold text-[#1a1a1a] transition hover:bg-white/90"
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
                将销毁 {selectedSellableCards.length} 张可售人物卡并获得 {selectedSellableGold}G
                {selectedHasS ? '（「神」级卡将自动保留）' : ''}，操作不可撤销。
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={executeBatchSell}
                  data-testid="confirm-sell-btn"
                  className="flex-1 cursor-pointer rounded-[7px] bg-amber-400 py-2 text-sm font-semibold text-[#1a1a1a] transition hover:bg-amber-300"
                >
                  确认售出
                </button>
                <button
                  type="button"
                  onClick={() => setBatchConfirmOpen(false)}
                  data-testid="cancel-sell-btn"
                  className="flex-1 cursor-pointer rounded-[7px] border border-white/20 bg-white/10 py-2 text-sm text-white transition hover:bg-white/20"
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
