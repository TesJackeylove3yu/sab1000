import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Gift } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { PACK_CONFIG_MAP } from '../../data/packs';
import { evaluateAchievements } from '../../engine/achievements';
import { useGameStore } from '../../store/useGameStore';
import { HumanCard } from '../../types/card';
import { CardSpotlight } from '../card/CardSpotlight';

interface AchievementsViewProps {
  onBack: () => void;
}

export function AchievementsView({ onBack }: AchievementsViewProps) {
  const {
    achievementMeta,
    level,
    discoveredSpecialIds,
    claimAchievementAction,
  } = useGameStore(
    useShallow((s) => ({
      achievementMeta: s.achievementMeta,
      level: s.level,
      discoveredSpecialIds: s.discoveredSpecialIds,
      claimAchievementAction: s.claimAchievementAction,
    })),
  );

  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [rewardedCard, setRewardedCard] = useState<{
    title: string;
    card: HumanCard;
  } | null>(null);

  const evaluation = useMemo(
    () => evaluateAchievements(achievementMeta, level, discoveredSpecialIds),
    [achievementMeta, level, discoveredSpecialIds],
  );

  const handleClaim = (achievementId: string) => {
    const res = claimAchievementAction(achievementId);
    if (!res.ok) {
      setNotice({ kind: 'err', text: res.error });
      return;
    }

    if (res.grantedCard) {
      setNotice(null);
      setRewardedCard({
        title: res.achievement.title,
        card: res.grantedCard,
      });
      return;
    }

    if (res.grantedPack) {
      const label = PACK_CONFIG_MAP[res.grantedPack.tier].label;
      setNotice({
        kind: 'ok',
        text: `已领取「${res.achievement.title}」：${label} ×${res.grantedPack.count}`,
      });
      return;
    }

    if (res.grantedGold > 0) {
      setNotice({
        kind: 'ok',
        text: `已领取「${res.achievement.title}」：${res.grantedGold.toLocaleString()} G`,
      });
    }
  };

  const progressPct =
    evaluation.totalCount > 0
      ? Math.round((evaluation.claimedCount / evaluation.totalCount) * 100)
      : 0;

  return (
    <div data-testid="achievements-view" className="mt-3 flex flex-col">
      {/* 顶部返回与总进度 */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          data-testid="achievements-back-btn"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回</span>
        </button>

        <div className="flex items-center gap-2 text-xs text-neutral-300 tabular-nums">
          <span>已领取</span>
          <span data-testid="achievements-progress-summary" className="font-semibold text-white">
            {evaluation.claimedCount}/{evaluation.totalCount}
          </span>
        </div>
      </div>

      <div className="mb-3 h-1.5 w-full overflow-hidden rounded-[7px] bg-white/10">
        <div
          className="h-full bg-white transition-[width] duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {notice && (
        <p
          data-testid="achievement-notice"
          className={`mb-3 rounded-[7px] border px-3 py-2 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
              : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
          }`}
        >
          {notice.text}
        </p>
      )}

      {/* 成就列表（仅逐条手动领取，严禁一键全部领取） */}
      <div
        data-testid="achievements-list"
        className="mobile-scroll-smooth max-h-[56vh] space-y-2.5 overflow-y-auto pr-1"
      >
        {evaluation.entries.map((entry) => {
          const { definition, progress, claimable, claimed, rewardLabel } = entry;
          return (
            <div
              key={definition.id}
              data-testid={`achievement-item-${definition.id}`}
              data-status={claimed ? 'claimed' : claimable ? 'claimable' : 'locked'}
              className={`flex items-center justify-between gap-3 rounded-[7px] border px-3.5 py-3 ${
                claimable
                  ? 'border-amber-300/60 bg-amber-400/10'
                  : claimed
                    ? 'border-white/10 bg-white/[0.02] opacity-70'
                    : 'border-white/12 bg-white/[0.03]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold text-white">
                    {definition.title}
                  </span>
                  {!claimed && !claimable && definition.target > 1 && (
                    <span className="shrink-0 text-[11px] text-neutral-400 tabular-nums">
                      {progress}/{definition.target}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-neutral-400">
                  {definition.description}
                </p>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                {claimable ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleClaim(definition.id)}
                      data-testid={`achievement-claim-btn-${definition.id}`}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-amber-300 bg-amber-400 px-3 py-1.5 text-xs font-semibold text-[#1a1a1a] hover:bg-amber-300"
                    >
                      <Gift className="h-3.5 w-3.5" />
                      <span>领取奖励</span>
                    </button>
                    <span className="text-[11px] text-amber-200/90">
                      奖励：{rewardLabel}
                    </span>
                  </>
                ) : claimed ? (
                  <>
                    <span
                      data-testid={`achievement-claimed-badge-${definition.id}`}
                      className="inline-flex items-center gap-1 rounded-[7px] border border-white/15 bg-white/8 px-2.5 py-1 text-xs font-medium text-neutral-300"
                    >
                      <Check className="h-3 w-3" />
                      <span>已领取</span>
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      {rewardLabel}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center rounded-[7px] border border-white/12 bg-white/5 px-2.5 py-1 text-xs text-neutral-500 tabular-nums">
                      {definition.target > 1 ? `${progress}/${definition.target}` : '未达成'}
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      奖励：{rewardLabel}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 领取人物卡展示反馈弹窗 */}
      {rewardedCard && (
        <div
          onClick={() => setRewardedCard(null)}
          data-testid="achievement-reward-modal"
          role="dialog"
          aria-modal="true"
          className="modal-backdrop-enter fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/85 p-4 text-white"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="modal-panel-enter flex w-full max-w-[340px] flex-col items-center"
          >
            <div className="mb-3 text-center">
              <p className="text-xs text-amber-300">成就奖励「{rewardedCard.title}」</p>
              <h3 className="mt-0.5 text-base font-bold text-white">
                获得人物：{rewardedCard.card.name}
              </h3>
            </div>

            <div className="w-[min(78vw,300px)]">
              <CardSpotlight card={rewardedCard.card} enableTilt={false} showNewBadge={true} />
            </div>

            <button
              type="button"
              onClick={() => setRewardedCard(null)}
              data-testid="achievement-reward-close-btn"
              className="mt-4 w-[min(78vw,300px)] cursor-pointer rounded-[7px] bg-white py-2.5 text-sm font-semibold text-[#1a1a1a] hover:bg-white/90"
            >
              收下
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
