import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';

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
    (uid: string, canSelect: boolean) => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (!canSelect || selectionMode) return;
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
          setSelectedUids((prev) => {
            const next = new Set(prev);
            next.add(uid);
            return next;
          });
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
    pruneSelection,
    getPressHandlers,
    consumeSuppressedClick,
  };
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
  onSell: () => void;
  onCancel: () => void;
}

export function SelectionActionBar({
  open,
  selectedCount,
  onSell,
  onCancel,
}: SelectionActionBarProps) {
  if (!open) return null;

  return portalToBody(
    <div
      data-testid="selection-action-bar"
      className="font-sans-ui fixed bottom-16 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5"
    >
      <button
        type="button"
        disabled={selectedCount === 0}
        onClick={onSell}
        data-testid="selection-sell-btn"
        className="cursor-pointer rounded-[7px] border border-amber-300/70 bg-amber-400 px-4 py-1.5 text-xs font-semibold text-[#1a1a1a] shadow-lg transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-45"
      >
        出售
      </button>
      <button
        type="button"
        onClick={onCancel}
        data-testid="selection-cancel-btn"
        className="cursor-pointer rounded-[7px] border border-white/25 bg-[#1a1a1a]/95 px-4 py-1.5 text-xs font-medium text-white shadow-lg transition hover:bg-white/15"
      >
        取消
      </button>
    </div>,
  );
}
