import { useMemo, useState } from 'react';
import { Dices, Gift, Lock, RefreshCw, Sparkles, TrendingUp, Unlock } from 'lucide-react';
import { createInitialPackInventory, INITIAL_GOLD, PACK_CONFIG_MAP, PACK_CONFIGS } from '../../data/packs';
import { OrdinaryRarity } from '../../data/ordinaryPools';
import { computePullProbabilities, openPackTenPull } from '../../engine/gacha';
import { decodeGiftCard, encodeGiftCard, GiftCodeError } from '../../engine/giftCodec';
import { applyXpGain, getXpForNextLevel } from '../../engine/leveling';
import { generateOrdinaryCard } from '../../engine/ordinaryGenerator';
import {
  buyShopSlot,
  createInitialShopState,
  getNextRefreshCost,
  getShopSlotCount,
  refreshShop,
  SHOP_FREE_REFRESH_COOLDOWN_MS,
  syncShopFreeRefreshes,
  toggleShopSlotLock,
} from '../../engine/shop';
import { CelebrityTemplate, HumanCard, PackTier, RARITY_META } from '../../types/card';
import { PackInventory, ShopState } from '../../types/shop';
import { HumanCardView } from '../card/HumanCardView';

interface Phase1EngineConsoleProps {
  celebrities: readonly CelebrityTemplate[];
  onZoomRadar: (card: HumanCard) => void;
  onInspectCard: (card: HumanCard) => void;
}

export function Phase1EngineConsole({
  celebrities,
  onZoomRadar,
  onInspectCard,
}: Phase1EngineConsoleProps) {
  const [level, setLevel] = useState<number>(1);
  const [currentXp, setCurrentXp] = useState<number>(0);
  const [gold, setGold] = useState<number>(INITIAL_GOLD);
  const [pityCounter, setPityCounter] = useState<number>(0);
  const [selectedPackTier, setSelectedPackTier] = useState<PackTier>('green');
  const [inventory, setInventory] = useState<PackInventory>(() => createInitialPackInventory());
  const [simTime, setSimTime] = useState<number>(() => Date.now());
  const [shop, setShop] = useState<ShopState>(() => createInitialShopState(1, Date.now()));

  const [cards, setCards] = useState<HumanCard[]>(() => [
    generateOrdinaryCard('D'),
    generateOrdinaryCard('C'),
    generateOrdinaryCard('B'),
    generateOrdinaryCard('A'),
  ]);
  const [statusNote, setStatusNote] = useState<string>('已按 Phase 1 引擎生成 4 张 D/C/B/A 示范普通人卡');

  const [giftCodeInput, setGiftCodeInput] = useState<string>(() => encodeGiftCard(cards[3]!));
  const [decodedCard, setDecodedCard] = useState<HumanCard | null>(null);
  const [giftError, setGiftError] = useState<string | null>(null);

  const probs = useMemo(
    () => computePullProbabilities(selectedPackTier, level),
    [selectedPackTier, level],
  );
  const xpNeeded = getXpForNextLevel(level);
  const refreshCost = getNextRefreshCost(shop, simTime);
  const totalPacks = Object.values(inventory).reduce((sum, count) => sum + count, 0);

  const handleGenerateSingle = (rarity: OrdinaryRarity) => {
    const nextCard = generateOrdinaryCard(rarity);
    setCards((prev) => [nextCard, ...prev.slice(0, 9)]);
    setGiftCodeInput(encodeGiftCard(nextCard));
    setStatusNote(
      `已生成 ${RARITY_META[rarity].label} 普通人「${nextCard.name}」（编号 ${nextCard.serialNumber}）`,
    );
  };

  const handleGrantXp = (amount: number, sourceLabel: string) => {
    const res = applyXpGain({ level, currentXp }, amount, { celebrities });
    setLevel(res.level);
    setCurrentXp(res.currentXp);

    if (res.rewardedPacks.length > 0) {
      setInventory((prev) => {
        const next = { ...prev };
        for (const tier of res.rewardedPacks) {
          next[tier] += 1;
        }
        return next;
      });
    }

    if (res.milestoneCards.length > 0) {
      setCards((prev) => [...res.milestoneCards, ...prev].slice(0, 10));
      setGiftCodeInput(encodeGiftCard(res.milestoneCards[0]!));
    }

    if (res.levelsGained > 0 && getShopSlotCount(res.level) !== shop.slots.length) {
      setShop(createInitialShopState(res.level, simTime));
    }

    setStatusNote(
      `${sourceLabel} +${amount} XP${
        res.levelsGained > 0
          ? ` → 升至 Lv.${res.level}（赠 ${res.rewardedPacks.length} 包${
              res.milestoneCards.length > 0 ? ` + ${res.milestoneCards.length} 张保底 S 名人` : ''
            }）`
          : ''
      }`,
    );
  };

  const handleSimulateTenPull = () => {
    const pull = openPackTenPull({
      packTier: selectedPackTier,
      level,
      pityCounter,
      celebrities,
    });
    setPityCounter(pull.nextPityCounter);
    setGold((prev) => prev + pull.totalGold);
    setCards(pull.cards);
    if (pull.cards[0]) {
      setGiftCodeInput(encodeGiftCard(pull.cards[0]));
    }

    const levelRes = applyXpGain({ level, currentXp }, pull.totalXp, { celebrities });
    setLevel(levelRes.level);
    setCurrentXp(levelRes.currentXp);

    if (levelRes.rewardedPacks.length > 0) {
      setInventory((prev) => {
        const next = { ...prev };
        for (const tier of levelRes.rewardedPacks) {
          next[tier] += 1;
        }
        return next;
      });
    }

    if (levelRes.milestoneCards.length > 0) {
      setCards([...levelRes.milestoneCards, ...pull.cards].slice(0, 12));
    }

    if (getShopSlotCount(levelRes.level) !== shop.slots.length) {
      setShop(createInitialShopState(levelRes.level, simTime));
    }

    const sfCount = pull.cards.filter((c) => c.rarity === 'S' || c.rarity === 'F').length;
    setStatusNote(
      `开启 ${PACK_CONFIG_MAP[selectedPackTier].label} 十连：+${pull.totalXp} XP，卡池估值 ${pull.totalGold} G，S/F ${sfCount} 张${
        pull.pityTriggeredCount > 0 ? '（触发千抽硬保底）' : ''
      }，当前保底 ${pull.nextPityCounter}/1000`,
    );
  };

  const handleShopRefresh = () => {
    const res = refreshShop(shop, level, gold, simTime);
    setShop(res.shop);
    setGold(res.gold);
    setStatusNote(
      res.success
        ? res.usedFreeRefresh
          ? `免费刷新商店成功，剩余免费 ${res.shop.freeRefreshesLeft} 次`
          : `付费刷新商店成功，消耗 ${res.goldSpent} G`
        : '金币不足，无法进行付费刷新',
    );
  };

  const handleAdvanceFiveMinutes = () => {
    const nextNow = simTime + SHOP_FREE_REFRESH_COOLDOWN_MS;
    setSimTime(nextNow);
    setShop((prev) => syncShopFreeRefreshes(prev, nextNow));
    setStatusNote('模拟快进 5 分钟：免费刷新次数已回满至 5 次');
  };

  const handleBuySlot = (slotIndex: number) => {
    const res = buyShopSlot(shop, slotIndex, gold);
    setShop(res.shop);
    setGold(res.gold);
    if (res.success && res.purchasedTier) {
      const purchasedTier = res.purchasedTier;
      setInventory((prev) => ({
        ...prev,
        [purchasedTier]: prev[purchasedTier] + 1,
      }));
      setStatusNote(`已购买 ${PACK_CONFIG_MAP[purchasedTier].label}，库存 +1`);
    } else {
      setStatusNote('金币不足或该槽位已售罄');
    }
  };

  const handleDecodeGift = () => {
    try {
      const card = decodeGiftCard(giftCodeInput);
      setDecodedCard(card);
      setGiftError(null);
    } catch (error) {
      setDecodedCard(null);
      setGiftError(error instanceof GiftCodeError ? error.message : '赠卡码解析异常');
    }
  };

  return (
    <div className="space-y-6" data-testid="phase1-console">
      {/* 引擎实时状态条 + 核心操作 */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 1. 等级曲线 & 抽卡配置 */}
        <div className="rounded-xl border border-white/12 bg-white/[0.04] p-4 backdrop-blur-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <TrendingUp className="h-4 w-4 text-sky-400" />
              <span>等级曲线 & 十连引擎</span>
            </h2>
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-sky-200 tabular-nums">
              Lv.{level} · 保底 {pityCounter}/1000
            </span>
          </div>

          <div className="mb-3 space-y-1.5 text-xs text-blue-100/80">
            <div className="flex justify-between tabular-nums">
              <span>当前经验</span>
              <span>
                {currentXp} / {xpNeeded} XP
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300 transition-all"
                style={{ width: `${Math.min(100, (currentXp / xpNeeded) * 100)}%` }}
              />
            </div>
            <div className="flex justify-between pt-1 text-[11px] text-blue-100/65 tabular-nums">
              <span>金币余额：{gold.toLocaleString()} G</span>
              <span>卡包库存：{totalPacks} 包</span>
            </div>
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => handleGrantXp(10, '注入经验')}
              className="cursor-pointer rounded-md border border-white/15 bg-white/8 px-2.5 py-1 text-xs text-white transition hover:bg-white/16"
            >
              +10 XP
            </button>
            <button
              type="button"
              onClick={() => handleGrantXp(500, '注入经验')}
              className="cursor-pointer rounded-md border border-white/15 bg-white/8 px-2.5 py-1 text-xs text-white transition hover:bg-white/16"
            >
              +500 XP
            </button>
            <button
              type="button"
              onClick={() => setPityCounter(995)}
              className="cursor-pointer rounded-md border border-amber-400/30 bg-amber-400/12 px-2.5 py-1 text-xs text-amber-200 transition hover:bg-amber-400/22"
            >
              设保底 995
            </button>
            <button
              type="button"
              onClick={() => setGold((g) => g + 1000)}
              className="cursor-pointer rounded-md border border-emerald-400/30 bg-emerald-400/12 px-2.5 py-1 text-xs text-emerald-200 transition hover:bg-emerald-400/22"
            >
              +1,000 G
            </button>
          </div>

          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex flex-wrap gap-1.5">
              {PACK_CONFIGS.map((cfg) => (
                <button
                  key={cfg.tier}
                  type="button"
                  onClick={() => setSelectedPackTier(cfg.tier)}
                  className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    selectedPackTier === cfg.tier
                      ? 'border-white bg-white text-[#0d1d44]'
                      : 'border-white/15 bg-white/6 text-white/80 hover:bg-white/14'
                  }`}
                >
                  {cfg.label.replace('卡包', '')}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-black/20 p-2 text-[11px] text-blue-100/80 tabular-nums">
              <span>S {(probs.S * 100).toFixed(2)}%</span>
              <span>F {(probs.F * 100).toFixed(2)}%</span>
              <span>A {(probs.A * 100).toFixed(2)}%</span>
              <span>B {(probs.B * 100).toFixed(1)}%</span>
              <span>C {(probs.C * 100).toFixed(1)}%</span>
              <span>D {(probs.D * 100).toFixed(1)}%</span>
            </div>

            <button
              type="button"
              onClick={handleSimulateTenPull}
              data-testid="phase1-ten-pull-btn"
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-400"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>模拟 {PACK_CONFIG_MAP[selectedPackTier].label} 十连抽</span>
            </button>
          </div>
        </div>

        {/* 2. 商店槽位、锁定与递增刷新 */}
        <div className="rounded-xl border border-white/12 bg-white/[0.04] p-4 backdrop-blur-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <RefreshCw className="h-4 w-4 text-emerald-400" />
              <span>商店槽位 ({shop.slots.length} 槽)</span>
            </h2>
            <span className="text-xs text-blue-100/75 tabular-nums">
              免费 {shop.freeRefreshesLeft}/{shop.maxFreeRefreshes}
            </span>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-2">
            {shop.slots.map((slot) => {
              const cfg = PACK_CONFIG_MAP[slot.tier];
              return (
                <div
                  key={slot.slotIndex}
                  className={`flex flex-col justify-between rounded-lg border p-2.5 ${
                    slot.soldOut
                      ? 'border-white/10 bg-white/[0.02] opacity-55'
                      : 'border-white/15 bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold" style={{ color: cfg.accentColor }}>
                      {cfg.label}
                    </span>
                    <button
                      type="button"
                      disabled={slot.soldOut}
                      onClick={() => setShop((prev) => toggleShopSlotLock(prev, slot.slotIndex))}
                      aria-label={slot.locked ? '解锁槽位' : '锁定槽位'}
                      className="cursor-pointer rounded p-1 text-white/75 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {slot.locked ? <Lock className="h-3.5 w-3.5 text-amber-300" /> : <Unlock className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={slot.soldOut}
                    onClick={() => handleBuySlot(slot.slotIndex)}
                    className="mt-2 w-full cursor-pointer rounded border border-white/15 bg-white/10 py-1 text-[11px] font-medium text-white transition hover:bg-white/20 disabled:cursor-not-allowed"
                  >
                    {slot.soldOut ? '已售罄' : `购买 (${slot.priceGold} G)`}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleShopRefresh}
              data-testid="phase1-shop-refresh-btn"
              className="flex-1 cursor-pointer rounded-lg border border-white/18 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/18"
            >
              {refreshCost === 0 ? `免费刷新 (剩 ${shop.freeRefreshesLeft})` : `付费刷新 (${refreshCost} G)`}
            </button>
            <button
              type="button"
              onClick={handleAdvanceFiveMinutes}
              className="cursor-pointer rounded-lg border border-white/15 bg-white/6 px-2.5 py-1.5 text-xs text-blue-100/80 transition hover:bg-white/15"
            >
              +5 分钟
            </button>
          </div>
        </div>

        {/* 3. 普通人单卡生成 & 赠卡码验真 */}
        <div className="rounded-xl border border-white/12 bg-white/[0.04] p-4 backdrop-blur-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Dices className="h-4 w-4 text-violet-400" />
              <span>普通人生成器 & 赠卡码</span>
            </h2>
          </div>

          <div className="mb-3 grid grid-cols-4 gap-1.5">
            {(['D', 'C', 'B', 'A'] as const).map((rarity) => (
              <button
                key={rarity}
                type="button"
                onClick={() => handleGenerateSingle(rarity)}
                data-testid={`gen-ordinary-${rarity}`}
                className="cursor-pointer rounded-md border border-white/15 bg-white/8 py-1.5 text-xs font-semibold text-white transition hover:bg-white/18"
              >
                + {rarity} ({RARITY_META[rarity].label})
              </button>
            ))}
          </div>

          <div className="space-y-2 border-t border-white/10 pt-3">
            <label className="flex items-center gap-1.5 text-xs font-medium text-blue-100/80">
              <Gift className="h-3.5 w-3.5 text-pink-300" />
              <span>紧凑型赠卡码 (HC1)</span>
            </label>
            <textarea
              rows={2}
              value={giftCodeInput}
              onChange={(e) => setGiftCodeInput(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-black/30 p-2 font-mono text-[11px] text-slate-200 focus:border-sky-400 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleDecodeGift}
                className="cursor-pointer rounded-md border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white transition hover:bg-white/20"
              >
                解码验真
              </button>
              {giftError && <span className="truncate text-xs text-rose-300">{giftError}</span>}
              {decodedCard && (
                <span className="truncate text-xs text-emerald-300">
                  解码成功：{decodedCard.name} ({RARITY_META[decodedCard.rarity].label})
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="rounded-lg border border-sky-400/25 bg-sky-500/10 px-3.5 py-2 text-xs text-sky-100">
        {statusNote}
      </div>

      {decodedCard && (
        <section className="rounded-xl border border-emerald-400/25 bg-emerald-500/5 p-4">
          <p className="mb-3 text-xs font-medium text-emerald-200">赠卡码解码还原预览（点击卡面全屏，点击六维图放大）</p>
          <div className="w-full max-w-[300px]">
            <HumanCardView
              card={decodedCard}
              onZoomRadar={onZoomRadar}
              onClick={onInspectCard}
            />
          </div>
        </section>
      )}

      {/* 引擎产出卡牌实时渲染列表 */}
      <section>
        <div className="grid grid-cols-1 place-items-center gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {cards.map((card) => (
            <div key={card.uid} className="w-full max-w-[330px] space-y-2">
              <HumanCardView
                card={card}
                onZoomRadar={onZoomRadar}
                onClick={onInspectCard}
              />
              <button
                type="button"
                onClick={() => {
                  setGiftCodeInput(encodeGiftCard(card));
                  setDecodedCard(null);
                  setGiftError(null);
                }}
                className="w-full cursor-pointer rounded-md border border-white/12 bg-white/6 py-1 text-[11px] text-blue-100/80 transition hover:bg-white/14"
              >
                复制此卡赠卡码至检验框
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
