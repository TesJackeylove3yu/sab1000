import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

export interface VirtualizedCardGridProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  gridTestId: string;
  scrollContainerSelector?: string;
  isActive?: boolean;
  resetScrollKey?: string | number;
  className?: string;
}

const GRID_GAP_PX = 16;

function resolveGridColumns(viewportOrContainerWidth: number): number {
  const w = typeof window !== 'undefined' ? window.innerWidth : viewportOrContainerWidth;
  if (w >= 1024) return 4;
  if (w >= 640) return 3;
  return 2;
}

/**
 * 基于 @tanstack/react-virtual 的响应式虚拟网格：
 * - 绑定实际外层滚动容器（page-profile / page-synthesis）并精确计算 scrollMargin
 * - 移动端设置 4 行 overscan（桌面 3 行），兼顾快滑不白屏与恒定 DOM 节点数
 * - 保持扁平 CSS Grid 直接子节点结构以兼容响应式间距与测试选择器
 */
export function VirtualizedCardGrid<T>({
  items,
  getKey,
  renderItem,
  gridTestId,
  scrollContainerSelector = '[data-testid="page-profile"], [data-testid="page-synthesis"], .mobile-scroll-smooth',
  isActive = true,
  resetScrollKey,
  className = '',
}: VirtualizedCardGridProps<T>) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const prevResetKeyRef = useRef(resetScrollKey);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(320, Math.min(1200, window.innerWidth - 40)) : 360,
  );
  const [columns, setColumns] = useState<number>(() =>
    resolveGridColumns(typeof window !== 'undefined' ? window.innerWidth : 390),
  );
  const [scrollMargin, setScrollMargin] = useState<number>(0);

  const syncMetrics = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const matchedScroll = el.closest(scrollContainerSelector) as HTMLElement | null;
    if (matchedScroll && matchedScroll !== scrollEl) {
      setScrollEl(matchedScroll);
    }

    const measuredW =
      el.clientWidth ||
      (typeof window !== 'undefined' ? Math.max(320, Math.min(1200, window.innerWidth - 40)) : 360);
    if (measuredW > 0) {
      setContainerWidth(measuredW);
    }
    setColumns(resolveGridColumns(measuredW));

    if (matchedScroll) {
      const elRect = el.getBoundingClientRect();
      const scrollRect = matchedScroll.getBoundingClientRect();
      const nextMargin = Math.max(0, Math.round(elRect.top - scrollRect.top + matchedScroll.scrollTop));
      setScrollMargin((prev) => (Math.abs(prev - nextMargin) > 2 ? nextMargin : prev));
    }
  }, [scrollContainerSelector, scrollEl]);

  useLayoutEffect(() => {
    syncMetrics();
  }, [syncMetrics, items.length, isActive]);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncMetrics();
          })
        : null;
    ro?.observe(el);
    window.addEventListener('resize', syncMetrics);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncMetrics);
    };
  }, [syncMetrics]);

  const rowCount = Math.ceil(items.length / columns);
  const cardWidth = Math.max(120, (containerWidth - GRID_GAP_PX * (columns - 1)) / columns);
  const estimatedRowHeight = Math.round(cardWidth * 1.5 + GRID_GAP_PX);
  const overscan = columns <= 2 ? 4 : 3;

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollEl,
    estimateSize: () => estimatedRowHeight,
    overscan,
    scrollMargin,
    initialRect: { width: 390, height: 844 },
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, estimatedRowHeight, columns, items.length]);

  useEffect(() => {
    if (prevResetKeyRef.current === resetScrollKey) {
      return;
    }
    prevResetKeyRef.current = resetScrollKey;
    if (scrollEl && scrollEl.scrollTop > 0) {
      scrollEl.scrollTop = 0;
    }
  }, [resetScrollKey, scrollEl]);

  const virtualRows = virtualizer.getVirtualItems();

  const { startIndex, endIndex, offsetTop } = useMemo(() => {
    if (items.length === 0) {
      return { startIndex: 0, endIndex: 0, offsetTop: 0 };
    }
    if (virtualRows.length === 0) {
      const fallbackRows = Math.min(rowCount, 4 + overscan);
      return {
        startIndex: 0,
        endIndex: Math.min(items.length, fallbackRows * columns),
        offsetTop: 0,
      };
    }
    const firstRow = virtualRows[0]!;
    const lastRow = virtualRows[virtualRows.length - 1]!;
    return {
      startIndex: firstRow.index * columns,
      endIndex: Math.min(items.length, (lastRow.index + 1) * columns),
      offsetTop: Math.max(0, firstRow.start - scrollMargin),
    };
  }, [items.length, virtualRows, rowCount, overscan, columns, scrollMargin]);

  const visibleSlice = useMemo(
    () => items.slice(startIndex, endIndex),
    [items, startIndex, endIndex],
  );

  const totalSize = virtualizer.getTotalSize();
  const minHeightPx = Math.max(totalSize, rowCount > 0 ? estimatedRowHeight : 0);

  return (
    <div
      ref={wrapperRef}
      data-testid={`${gridTestId}-virtual-outer`}
      data-virtual-total-count={items.length}
      data-virtual-columns={columns}
      style={{
        height: `${minHeightPx}px`,
        position: 'relative',
        width: '100%',
      }}
    >
      <div
        data-testid={gridTestId}
        className={`grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 ${className}`}
        style={{
          transform: `translate3d(0, ${offsetTop}px, 0)`,
        }}
      >
        {visibleSlice.map((item) => (
          <Fragment key={getKey(item)}>{renderItem(item)}</Fragment>
        ))}
      </div>
    </div>
  );
}
