import { resolveCanonicalCelebrityId } from '../services/celebrityLoader';
import { CelebrityTemplate } from '../types/card';
import { SpecialCardRuntime, SpecialCardsManifest } from '../types/specialCard';

export interface SpecialCollectionProgress {
  unlockedSpecial: number;
  totalSpecial: number;
  unlockedS: number;
  totalS: number;
  unlockedF: number;
  totalF: number;
}

function isDrawableCard(tpl: CelebrityTemplate | SpecialCardRuntime): boolean {
  return 'drawable' in tpl ? tpl.drawable !== false : true;
}

/**
 * 动态统计当前卡池中可抽取特殊卡（S/A/B/C/D/F）的总数与玩家永久去重解锁进度：
 * - 分母优先使用 manifest.json 的 drawableCounts（停抽卡 drawable === false 不计入分母）；
 * - 分子取 discoveredSpecialIds 经旧 ID 归并后与当前可抽取集合的交集并去重，确保分子永不超出分母。
 */
export function computeSpecialCollectionProgress(
  specials: readonly (CelebrityTemplate | SpecialCardRuntime)[],
  discoveredSpecialIds: readonly string[],
  manifest?: SpecialCardsManifest | null,
): SpecialCollectionProgress {
  const drawableRarityById = new Map<string, 'S' | 'A' | 'B' | 'C' | 'D' | 'F'>();
  let countedS = 0;
  let countedF = 0;
  let countedTotal = 0;

  for (const tpl of specials) {
    if (!isDrawableCard(tpl)) {
      continue;
    }
    drawableRarityById.set(tpl.id, tpl.rarity);
    countedTotal += 1;
    if (tpl.rarity === 'S') countedS += 1;
    else if (tpl.rarity === 'F') countedF += 1;
  }

  const totalSpecial = manifest ? manifest.drawableCounts.total : countedTotal;
  const totalS = manifest ? manifest.drawableCounts.S : countedS;
  const totalF = manifest ? manifest.drawableCounts.F : countedF;

  const unlockedSet = new Set<string>();
  let unlockedS = 0;
  let unlockedF = 0;
  let unlockedSpecial = 0;

  for (const rawId of discoveredSpecialIds) {
    if (typeof rawId !== 'string' || rawId.trim().length === 0) continue;
    const canonicalId = resolveCanonicalCelebrityId(rawId, specials);
    const rarity = drawableRarityById.get(canonicalId);
    if (!rarity || unlockedSet.has(canonicalId)) {
      continue;
    }
    unlockedSet.add(canonicalId);
    unlockedSpecial += 1;
    if (rarity === 'S') {
      unlockedS += 1;
    } else if (rarity === 'F') {
      unlockedF += 1;
    }
  }

  return {
    unlockedSpecial: Math.min(unlockedSpecial, totalSpecial),
    totalSpecial,
    unlockedS: Math.min(unlockedS, totalS),
    totalS,
    unlockedF: Math.min(unlockedF, totalF),
    totalF,
  };
}
