import { resolveCanonicalCelebrityId } from '../services/celebrityLoader';
import { CelebrityTemplate } from '../types/card';

export interface SpecialCollectionProgress {
  unlockedSpecial: number;
  totalSpecial: number;
  unlockedS: number;
  totalS: number;
  unlockedF: number;
  totalF: number;
}

/**
 * 动态统计当前卡池中特殊卡（S/F）的总数与玩家永久去重解锁进度：
 * - 分母动态读取 celebrities，绝不硬编码；
 * - 分子取 discoveredSpecialIds 与当前有效特殊卡池的交集并去重；
 * - 旧 ID 会通过 legacyIds / 内置映射表自动归并，避免分子大于分母或漏计。
 */
export function computeSpecialCollectionProgress(
  celebrities: readonly CelebrityTemplate[],
  discoveredSpecialIds: readonly string[],
): SpecialCollectionProgress {
  const validRarityById = new Map<string, 'S' | 'F'>();
  let totalS = 0;
  let totalF = 0;

  for (const tpl of celebrities) {
    if (tpl.rarity === 'S') {
      totalS += 1;
      validRarityById.set(tpl.id, 'S');
    } else if (tpl.rarity === 'F') {
      totalF += 1;
      validRarityById.set(tpl.id, 'F');
    }
  }

  const unlockedSet = new Set<string>();
  let unlockedS = 0;
  let unlockedF = 0;

  for (const rawId of discoveredSpecialIds) {
    if (typeof rawId !== 'string' || rawId.trim().length === 0) continue;
    const canonicalId = resolveCanonicalCelebrityId(rawId, celebrities);
    const rarity = validRarityById.get(canonicalId);
    if (!rarity || unlockedSet.has(canonicalId)) {
      continue;
    }
    unlockedSet.add(canonicalId);
    if (rarity === 'S') {
      unlockedS += 1;
    } else {
      unlockedF += 1;
    }
  }

  return {
    unlockedSpecial: unlockedS + unlockedF,
    totalSpecial: totalS + totalF,
    unlockedS,
    totalS,
    unlockedF,
    totalF,
  };
}
