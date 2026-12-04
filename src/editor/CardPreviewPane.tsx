import { useState } from 'react';
import { Code2, Dices, Maximize2, Sparkles } from 'lucide-react';
import { HumanCardView } from '../components/card/HumanCardView';
import { normalizeCelebrityTemplate } from '../services/celebritySchema';
import { CelebrityTemplate, HumanCard } from '../types/card';

interface CardPreviewPaneProps {
  previewCard: HumanCard;
  template: CelebrityTemplate;
  onZoomRadar: (card: HumanCard) => void;
  onOpenFullscreen: (card: HumanCard) => void;
  onPlayReveal: (card: HumanCard) => void;
  onOpenSandbox: () => void;
}

export function CardPreviewPane({
  previewCard,
  template,
  onZoomRadar,
  onOpenFullscreen,
  onPlayReveal,
  onOpenSandbox,
}: CardPreviewPaneProps) {
  const [enableTilt, setEnableTilt] = useState(true);
  const [showJson, setShowJson] = useState(false);

  const normalizedJson = JSON.stringify(normalizeCelebrityTemplate(template), null, 2);

  return (
    <aside className="flex h-full flex-col overflow-y-auto border-t border-white/10 bg-[#121317] p-4 lg:border-t-0 lg:border-l">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold tracking-wide text-zinc-200">
            1:1 游戏卡面实时预览
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-400">
            直接复用游戏 <code className="text-zinc-300">HumanCardView</code> · 点击右下角六维图可放大
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
          <input
            type="checkbox"
            checked={enableTilt}
            onChange={(e) => setEnableTilt(e.target.checked)}
            className="h-3.5 w-3.5 accent-sky-400"
          />
          <span>3D 悬停</span>
        </label>
      </div>

      {/* 1:1 卡面舞台 */}
      <div className="my-4 flex flex-1 flex-col items-center justify-center">
        <div
          className="w-full max-w-[330px]"
          data-testid="editor-live-card-preview"
        >
          <HumanCardView
            card={previewCard}
            onZoomRadar={onZoomRadar}
            enableTilt={enableTilt}
          />
        </div>
      </div>

      {/* 单卡测试预览动作条 */}
      <div className="space-y-2 border-t border-white/10 pt-3">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onOpenFullscreen(previewCard)}
            data-testid="preview-fullscreen-btn"
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border border-white/15 bg-white/6 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/14"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>全屏卡面</span>
          </button>

          <button
            type="button"
            onClick={() => onPlayReveal(previewCard)}
            data-testid="preview-reveal-btn"
            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border px-3 py-2 text-xs font-semibold text-white transition ${
              previewCard.rarity === 'S'
                ? 'border-sky-400/50 bg-sky-500/20 hover:bg-sky-500/35'
                : 'border-white/30 bg-white/12 hover:bg-white/22'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>单卡揭晓演出</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenSandbox}
            data-testid="open-sandbox-btn"
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border border-white/12 bg-black/30 px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/10"
          >
            <Dices className="h-3.5 w-3.5" />
            <span>卡池试抽验证</span>
          </button>

          <button
            type="button"
            onClick={() => setShowJson((v) => !v)}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[7px] border border-white/12 bg-black/30 px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/10"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{showJson ? '隐藏 JSON' : '查看输出 JSON'}</span>
          </button>
        </div>

        {showJson && (
          <pre className="max-h-[200px] overflow-auto rounded-lg border border-white/10 bg-black/50 p-3 font-mono text-[10px] leading-relaxed text-zinc-300">
            {normalizedJson}
          </pre>
        )}
      </div>
    </aside>
  );
}
