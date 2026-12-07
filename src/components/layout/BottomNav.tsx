import { useGameStore } from '../../store/useGameStore';
import { NavTab } from '../../types/account';

const NAV_ITEMS: readonly { tab: NavTab; label: string }[] = [
  { tab: 'shop', label: '商店' },
  { tab: 'pack', label: '开包' },
  { tab: 'profile', label: '库存' },
  { tab: 'synthesis', label: '合成' },
] as const;

export function BottomNav() {
  const activeTab = useGameStore((s) => s.activeTab);
  const setActiveTab = useGameStore((s) => s.setActiveTab);
  const activePull = useGameStore((s) => s.activePull);
  const legendaryQueueLength = useGameStore((s) => s.legendaryQueue.length);

  const locked = legendaryQueueLength > 0 || (activePull !== null && !activePull.inSummary);

  return (
    <nav
      aria-label="主功能导航"
      data-testid="bottom-nav"
      className="font-sans-ui relative z-30 flex w-full shrink-0 items-center justify-center border-t border-white/10 bg-[#1a1a1a]/95 px-5 py-3 text-white sm:px-8"
    >
      <div className="flex items-center justify-center gap-3 text-sm sm:gap-5">
        {NAV_ITEMS.map((item, idx) => {
          const isActive = activeTab === item.tab;
          return (
            <div key={item.tab} className="flex items-center gap-3 sm:gap-5">
              <button
                type="button"
                disabled={locked}
                onClick={() => setActiveTab(item.tab)}
                data-testid={`nav-tab-${item.tab}`}
                aria-current={isActive ? 'page' : undefined}
                className={`cursor-pointer rounded-[7px] px-3 py-1.5 text-sm leading-none disabled:cursor-not-allowed disabled:opacity-40 ${
                  isActive
                    ? 'font-semibold text-white'
                    : 'font-normal text-white/45 hover:text-white/80'
                }`}
              >
                {item.label}
              </button>
              {idx < NAV_ITEMS.length - 1 && (
                <span aria-hidden="true" className="text-sm text-white/25 select-none">
                  |
                </span>
              )}
            </div>
          );
        })}
      </div>
    </nav>
  );
}
