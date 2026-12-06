import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lock } from 'lucide-react';

const LONG_PRESS_MS = 450;
const MOVE_CANCEL_PX = 12;

function portalToBody(node: ReactNode): ReactNode {
  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}

export function useCardSelection() {
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(() => new Set());

  const timerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressedClickUidRef = useRef<string | null>(null);
  const suppressResetTimerRef = useRef<number | null>(null);

  const clearLongPressTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pressOriginRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      if (suppressResetTimerRef.current !== null) {
        window.clearTimeout(suppressResetTimerRef.current);
      }
    };
  }, [clearLongPressTimer]);

  const exitSelection = useCallback(() => {
    clearLongPressTimer();
    suppressedClickUidRef.current = null;
    setSelectionMode(false);
    setSelectedUids(new Set());
  }, [clearLongPressTimer]);

  const toggleSelect = useCallback((uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedUids(new Set());
  }, []);

  const selectAll = useCallback((uids: readonly string[]) => {
    setSelectedUids(new Set(uids));
  }, []);

  const enterAndSelectAll = useCallback(
    (uids: readonly string[]) => {
      clearLongPressTimer();
      setSelectionMode(true);
      setSelectedUids(new Set(uids));
    },
    [clearLongPressTimer],
  );

  const pruneSelection = useCallback((validUids: Set<string>) => {
    setSelectedUids((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const uid of prev) {
        if (validUids.has(uid)) {
          next.add(uid);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const getPressHandlers = useCallback(
    (uid: string, canEnterSelection: boolean, canSelectItem: boolean = canEnterSelection) => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (!canEnterSelection || selectionMode) return;
        if (typeof e.button === 'number' && e.button !== 0) return;
        clearLongPressTimer();
        const x = Number.isFinite(e.clientX) ? e.clientX : 0;
        const y = Number.isFinite(e.clientY) ? e.clientY : 0;
        pressOriginRef.current = { x, y };
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          pressOriginRef.current = null;
          suppressedClickUidRef.current = uid;
          setSelectionMode(true);
          if (canSelectItem) {
            setSelectedUids((prev) => {
              const next = new Set(prev);
              next.add(uid);
              return next;
            });
          }
        }, LONG_PRESS_MS);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (timerRef.current === null || !pressOriginRef.current) return;
        if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
        const dx = Math.abs(e.clientX - pressOriginRef.current.x);
        const dy = Math.abs(e.clientY - pressOriginRef.current.y);
        if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
          clearLongPressTimer();
        }
      },
      onPointerUp: () => {
        clearLongPressTimer();
        if (suppressedClickUidRef.current === uid) {
          if (suppressResetTimerRef.current !== null) {
            window.clearTimeout(suppressResetTimerRef.current);
          }
          suppressResetTimerRef.current = window.setTimeout(() => {
            suppressedClickUidRef.current = null;
            suppressResetTimerRef.current = null;
          }, 80);
        }
      },
      onPointerCancel: () => {
        clearLongPressTimer();
      },
      onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
        if (selectionMode || timerRef.current !== null) {
          e.preventDefault();
        }
      },
    }),
    [clearLongPressTimer, selectionMode],
  );

  const consumeSuppressedClick = useCallback((uid: string) => {
    if (suppressedClickUidRef.current === uid) {
      suppressedClickUidRef.current = null;
      return true;
    }
    return false;
  }, []);

  return {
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
  };
}

export function CardLockedOverlay() {
  return (
    <div
      aria-label="已锁定，不可选中"
      data-testid="card-locked-mask"
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-[7px] bg-[rgba(180,180,180,0.35)]"
    >
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-[7px] border border-white/60 bg-black/75 text-amber-300 shadow-md">
        <Lock className="h-4 w-4" />
      </span>
    </div>
  );
}

interface CardSelectCheckboxProps {
  uid: string;
  cardName: string;
  selected: boolean;
  onToggle: (uid: string) => void;
}

export function CardSelectCheckbox({
  uid,
  cardName,
  selected,
  onToggle,
}: CardSelectCheckboxProps) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle(uid);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      data-testid={`selection-checkbox-${uid}`}
      aria-label={selected ? `取消选择 ${cardName}` : `选择 ${cardName}`}
      aria-pressed={selected}
      className={`absolute top-2 left-2 z-30 flex h-6 w-6 cursor-pointer items-center justify-center rounded-[7px] border transition ${
        selected
          ? 'border-white bg-white text-[#1a1a1a] shadow-md'
          : 'border-white/75 bg-black/60 text-transparent hover:border-white'
      }`}
    >
      {selected && <Check className="h-4 w-4 stroke-[2.5]" />}
    </button>
  );
}

interface SelectionActionBarProps {
  open: boolean;
  selectedCount: number;
  selectedGoldTotal: number;
  allSelected: boolean;
  hasSelectable: boolean;
  onToggleSelectAll: () => void;
  onSell: () => void;
  onLock: () => void;
  onCancel: () => void;
}

export function SelectionActionBar({
  open,
  selectedCount,
  selectedGoldTotal,
  allSelected,
  hasSelectable,
  onToggleSelectAll,
  onSell,
  onLock,
  onCancel,
}: SelectionActionBarProps) {
  if (!open) return null;

  return portalToBody(
    <div
      data-testid="selection-action-bar"
      className="font-sans-ui fixed inset-x-0 bottom-0 z-50 border-t border-white/15 bg-[#1a1a1a]/96 px-3 pt-2.5 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-md sm:px-6"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-[10px] sm:flex-row sm:items-center sm:justify-center sm:gap-3">
        {/* 第 1 行（移动端 42% / 58%）：全选 + 出售(XXG) */}
        <div className="flex w-full gap-[10px] sm:contents">
          <button
            type="button"
            disabled={!hasSelectable && !allSelected}
            onClick={onToggleSelectAll}
            data-testid="selection-select-all-btn"
            aria-pressed={allSelected}
            className={`flex h-[54px] basis-[42%] shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[7px] border px-3 text-[15px] font-semibold leading-none transition disabled:cursor-not-allowed disabled:opacity-45 sm:w-[136px] sm:basis-auto sm:text-base ${
              allSelected
                ? 'border-white bg-white text-[#1a1a1a]'
                : 'border-white/25 bg-white/10 text-white hover:bg-white/18'
            }`}
          >
            全选
          </button>

          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={onSell}
            data-testid="selection-sell-btn"
            className="flex h-[54px] flex-1 cursor-pointer items-center justify-center whitespace-nowrap rounded-[7px] border border-amber-300/70 bg-amber-400 px-3 text-[15px] font-semibold leading-none text-[#1a1a1a] shadow-lg transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-45 sm:w-[160px] sm:flex-none sm:text-base"
          >
            {`出售(${selectedGoldTotal}G)`}
          </button>
        </div>

        {/* 第 2 行（移动端 50% / 50%）：锁定 + 取消 */}
        <div className="flex w-full gap-[10px] sm:contents">
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={onLock}
            data-testid="selection-lock-btn"
            className="flex h-[54px] flex-1 cursor-pointer items-center justify-center whitespace-nowrap rounded-[7px] border border-white/25 bg-white/12 px-3 text-[15px] font-semibold leading-none text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-45 sm:w-[136px] sm:flex-none sm:text-base"
          >
            锁定
          </button>

          <button
            type="button"
            onClick={onCancel}
            data-testid="selection-cancel-btn"
            className="flex h-[54px] flex-1 cursor-pointer items-center justify-center whitespace-nowrap rounded-[7px] border border-white/25 bg-white/8 px-3 text-[15px] font-medium leading-none text-white transition hover:bg-white/16 sm:w-[136px] sm:flex-none sm:text-base"
          >
            取消
          </button>
        </div>
      </div>
    </div>,
  );
}
