import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ACHIEVEMENTS } from '../../data/achievements';
import { useGameStore } from '../../store/useGameStore';

interface TopStatusBarProps {
  onOpenAccount: () => void;
}

export function TopStatusBar({ onOpenAccount }: TopStatusBarProps) {
  const {
    level,
    currentXp,
    xpToNextLevel,
    gold,
    packInventory,
    authSession,
    setActiveTab,
    allAchievementsClaimed,
  } = useGameStore(
    useShallow((s) => ({
      level: s.level,
      currentXp: s.currentXp,
      xpToNextLevel: s.xpToNextLevel,
      gold: s.gold,
      packInventory: s.packInventory,
      authSession: s.authSession,
      setActiveTab: s.setActiveTab,
      allAchievementsClaimed:
        ACHIEVEMENTS.length > 0 &&
        s.achievementMeta.claimedIds.length === ACHIEVEMENTS.length,
    })),
  );

  const totalPacks = useMemo(
    () => Object.values(packInventory).reduce((sum, n) => sum + n, 0),
    [packInventory],
  );
  const xpRatio = xpToNextLevel > 0 ? Math.min(100, Math.max(0, (currentXp / xpToNextLevel) * 100)) : 0;
  const displayName = authSession.mode === 'user' && authSession.username
    ? authSession.username
    : '未登录';

  return (
    <header
      data-testid="top-status-bar"
      className="font-sans-ui relative z-30 flex w-full shrink-0 items-center justify-between border-b border-white/10 bg-[#1a1a1a]/95 px-5 py-4 text-white sm:px-8"
    >
      {/* 左侧：大号宋体昵称（中号 14px 的 ~1.8 倍 = 25px，左移 2px）+ 浅灰小号 lv.X 与更细的 1/10 屏宽经验条 */}
      <div className="flex min-w-0 flex-col items-start">
        <button
          type="button"
          onClick={onOpenAccount}
          data-testid="status-account-btn"
          className="-ml-[2px] cursor-pointer truncate rounded-[7px] text-left hover:opacity-80"
          title={authSession.mode === 'user' ? '点击查看个人信息' : '点击登录或注册账号'}
        >
          <span
            data-testid="status-player-name"
            data-all-achievements={allAchievementsClaimed ? 'true' : 'false'}
            className={`font-songti-name block max-w-[46vw] truncate text-[25px] font-bold leading-tight sm:text-[26px] ${
              allAchievementsClaimed ? 'player-name-prism' : 'text-white'
            }`}
          >
            {displayName}
          </span>
        </button>

        <div
          className="mt-1.5 flex items-center gap-2"
          title={`经验 ${currentXp} / ${xpToNextLevel}`}
          data-testid="status-level-xp"
        >
          <span className="text-xs font-medium leading-none text-neutral-400 tabular-nums">
            lv.{level}
          </span>
          <div className="h-[3px] w-[10vw] min-w-[38px] overflow-hidden rounded-[7px] bg-white/15">
            <div
              className="h-full bg-white transition-[width] duration-300"
              style={{ width: `${xpRatio}%` }}
            />
          </div>
        </div>
      </div>

      {/* 右侧：中号纯白，上下居中，与左侧等距贴边 */}
      <div className="flex shrink-0 items-center gap-2.5 text-sm font-medium leading-none text-white tabular-nums">
        <button
          type="button"
          onClick={() => setActiveTab('pack')}
          data-testid="status-packs-btn"
          className="cursor-pointer rounded-[7px] py-1 text-sm font-medium text-white hover:opacity-80"
        >
          剩余卡包 {totalPacks}
        </button>
        <span aria-hidden="true" className="text-white/35">|</span>
        <span data-testid="status-gold" className="text-sm font-medium text-white">
          {gold.toLocaleString()}G
        </span>
      </div>
    </header>
  );
}
