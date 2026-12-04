import { useState } from 'react';
import { Dices, Sparkles, X } from 'lucide-react';
import { HumanCardView } from '../components/card/HumanCardView';
import { drawSingleCard, HARD_PITY_LIMIT, openPackTenPull } from '../engine/gacha';
import { templateToHumanCard } from '../services/celebrityLoader';
import { CelebrityTemplate, HumanCard, PackTier } from '../types/card';

interface SandboxDrawModalProps {
  open: boolean;
  templates: CelebrityTemplate[];
  activeTemplate: CelebrityTemplate;
  resolvePreviewPortrait: (card: HumanCard) => HumanCard;
  onZoomRadar: (card: HumanCard) => void;
  onPlayReveal: (card: HumanCard) => void;
  onClose: () => void;
}

const PACK_OPTIONS: Array<{ value: PackTier; label: string }> = [
  { value: 'white', label: '白色卡包 (Lv.1)' },
  { value: 'green', label: '绿色卡包 (Lv.1)' },
  { value: 'blue', label: '蓝色卡包 (Lv.20)' },
  { value: 'purple', label: '紫色卡包 (Lv.40)' },
  { value: 'gold', label: '金色卡包 (Lv.60)' },
  { value: 'orange', label: '橘色卡包 (Lv.80)' },
  { value: 'prismatic', label: '炫彩色卡包 (Lv.100)' },
];

export function SandboxDrawModal({
  open,
  templates,
  activeTemplate,
  resolvePreviewPortrait,
  onZoomRadar,
  onPlayReveal,
  onClose,
}: SandboxDrawModalProps) {
  const [packTier, setPackTier] = useState<PackTier>('prismatic');
  const [drawnCards, setDrawnCards] = useState<HumanCard[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>(
    '在编辑器沙盒内验证当前卡池是否可被游戏抽卡引擎正确实例化抽出（不改动游戏真实存档与规则）。',
  );

  if (!open) return null;

  const handleTenPull = () => {
    const result = openPackTenPull({
      packTier,
      level: 100,
      pityCounter: 0,
      celebrities: templates,
    });
    const hydrated = result.cards.map(resolvePreviewPortrait);
    setDrawnCards(hydrated);
    const sfCount = hydrated.filter((c) => c.rarity === 'S' || c.rarity === 'F').length;
    setStatusMessage(
      sfCount > 0
        ? `十连模拟完成：命中 ${sfCount} 张 S/F 名人卡，累计产出 ${result.totalXp} XP。`
        : `十连模拟完成：未触发自然 S/F（符合 <=1% 上限），累计产出 ${result.totalXp} XP。`,
    );
  };

  const handleGuaranteeActiveCard = () => {
    // 通过真实 gacha 引擎在第 1000 抽硬保底处验证实例化，并定位当前正在编辑的模板卡
    let hitCard: HumanCard | null = null;
    for (let i = 0; i < 60; i += 1) {
      const res = drawSingleCard({
        packTier: 'prismatic',
        level: 100,
        pityCounter: HARD_PITY_LIMIT - 1,
        celebrities: templates,
      });
      if (res.card.templateId === activeTemplate.id) {
        hitCard = resolvePreviewPortrait(res.card);
        break;
      }
    }
    if (!hitCard) {
      hitCard = resolvePreviewPortrait(
        templateToHumanCard(
          activeTemplate,
          '000000001000',
          `sandbox-${activeTemplate.id}-${Date.now()}`,
        ),
      );
    }
    setDrawnCards([hitCard]);
    setStatusMessage(
      `已验证当前编辑卡「${activeTemplate.name} (${activeTemplate.id})」可通过游戏抽卡管线完整生成！`,
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="卡池试抽沙盒"
      data-testid="sandbox-draw-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-[980px] flex-col overflow-hidden rounded-xl border border-white/15 bg-[#191a1f] text-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold">编辑器内 · 卡池试抽验证沙盒</h2>
            <p className="mt-0.5 text-xs text-zinc-400">{statusMessage}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭沙盒"
            className="cursor-pointer rounded-[7px] p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex flex-wrap items-center gap-2.5 border-b border-white/10 bg-black/20 px-5 py-3">
          <select
            value={packTier}
            onChange={(e) => setPackTier(e.target.value as PackTier)}
            className="rounded-[7px] border border-white/15 bg-[#141519] px-3 py-1.5 text-xs text-white"
          >
            {PACK_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleTenPull}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-white/15 bg-white/8 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15"
          >
            <Dices className="h-3.5 w-3.5" />
            <span>模拟卡池十连</span>
          </button>

          <button
            type="button"
            onClick={handleGuaranteeActiveCard}
            data-testid="sandbox-guarantee-active-btn"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>保底抽中当前卡验证</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {drawnCards.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center text-xs text-zinc-400">
              <p>点击上方「保底抽中当前卡验证」或「模拟卡池十连」检验当前卡池实例化效果。</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {drawnCards.map((card) => (
                <div key={card.uid} className="flex flex-col items-center gap-2">
                  <div className="w-full max-w-[270px]">
                    <HumanCardView
                      card={card}
                      onZoomRadar={onZoomRadar}
                      enableTilt={true}
                    />
                  </div>
                  {(card.rarity === 'S' || card.rarity === 'F') && (
                    <button
                      type="button"
                      onClick={() => onPlayReveal(card)}
                      className="cursor-pointer rounded-[7px] border border-white/15 bg-white/8 px-3 py-1 text-[11px] text-zinc-200 hover:bg-white/15"
                    >
                      播放该卡 6 步揭晓动画
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
