import { HumanCard, Rarity } from '../types/card';

export interface CollectionIndex {
  byUid: Record<string, HumanCard>;
  orderedUids: string[];
  byRarity: Record<Rarity, string[]>;
  specialUids: string[];
  ordinaryUids: string[];
  sfUids: string[];
  rarityCounts: Record<Rarity, number>;
  usedSerials: Set<string>;
}

function createEmptyRarityUids(): Record<Rarity, string[]> {
  return { F: [], D: [], C: [], B: [], A: [], S: [] };
}

function createEmptyRarityCounts(): Record<Rarity, number> {
  return { F: 0, D: 0, C: 0, B: 0, A: 0, S: 0 };
}

export function createEmptyCollectionIndex(): CollectionIndex {
  return {
    byUid: {},
    orderedUids: [],
    byRarity: createEmptyRarityUids(),
    specialUids: [],
    ordinaryUids: [],
    sfUids: [],
    rarityCounts: createEmptyRarityCounts(),
    usedSerials: new Set<string>(),
  };
}

/**
 * 构建库存分桶索引：按 UID、稀有度、特殊/普通、S/F 可合成池与序列号分组，
 * 避免库存与合成页每次操作都全量扫描整个大数组。
 */
export function buildCollectionIndex(cards: readonly HumanCard[]): CollectionIndex {
  const byUid: Record<string, HumanCard> = {};
  const orderedUids: string[] = [];
  const byRarity = createEmptyRarityUids();
  const specialUids: string[] = [];
  const ordinaryUids: string[] = [];
  const sfUids: string[] = [];
  const rarityCounts = createEmptyRarityCounts();
  const usedSerials = new Set<string>();

  for (const card of cards) {
    byUid[card.uid] = card;
    orderedUids.push(card.uid);
    byRarity[card.rarity].push(card.uid);
    rarityCounts[card.rarity] += 1;
    if (card.isCelebrity) {
      specialUids.push(card.uid);
    } else {
      ordinaryUids.push(card.uid);
    }
    if (card.rarity === 'S' || card.rarity === 'F') {
      sfUids.push(card.uid);
    }
    if (card.serialNumber) {
      usedSerials.add(card.serialNumber);
    }
  }

  return {
    byUid,
    orderedUids,
    byRarity,
    specialUids,
    ordinaryUids,
    sfUids,
    rarityCounts,
    usedSerials,
  };
}

export function prependCardsWithIndex(
  prevCollection: readonly HumanCard[],
  prevIndex: CollectionIndex,
  newCards: readonly HumanCard[],
): { collection: HumanCard[]; collectionIndex: CollectionIndex } {
  if (newCards.length === 0) {
    return { collection: prevCollection as HumanCard[], collectionIndex: prevIndex };
  }

  const byUid: Record<string, HumanCard> = { ...prevIndex.byUid };
  const addedUids: string[] = [];
  const addedSpecial: string[] = [];
  const addedOrdinary: string[] = [];
  const addedSf: string[] = [];
  const addedByRarity = createEmptyRarityUids();
  const rarityCounts: Record<Rarity, number> = { ...prevIndex.rarityCounts };
  const usedSerials = new Set(prevIndex.usedSerials);

  for (const card of newCards) {
    byUid[card.uid] = card;
    addedUids.push(card.uid);
    addedByRarity[card.rarity].push(card.uid);
    rarityCounts[card.rarity] += 1;
    if (card.isCelebrity) {
      addedSpecial.push(card.uid);
    } else {
      addedOrdinary.push(card.uid);
    }
    if (card.rarity === 'S' || card.rarity === 'F') {
      addedSf.push(card.uid);
    }
    if (card.serialNumber) {
      usedSerials.add(card.serialNumber);
    }
  }

  const byRarity: Record<Rarity, string[]> = {
    F: addedByRarity.F.length > 0 ? [...addedByRarity.F, ...prevIndex.byRarity.F] : prevIndex.byRarity.F,
    D: addedByRarity.D.length > 0 ? [...addedByRarity.D, ...prevIndex.byRarity.D] : prevIndex.byRarity.D,
    C: addedByRarity.C.length > 0 ? [...addedByRarity.C, ...prevIndex.byRarity.C] : prevIndex.byRarity.C,
    B: addedByRarity.B.length > 0 ? [...addedByRarity.B, ...prevIndex.byRarity.B] : prevIndex.byRarity.B,
    A: addedByRarity.A.length > 0 ? [...addedByRarity.A, ...prevIndex.byRarity.A] : prevIndex.byRarity.A,
    S: addedByRarity.S.length > 0 ? [...addedByRarity.S, ...prevIndex.byRarity.S] : prevIndex.byRarity.S,
  };

  return {
    collection: [...newCards, ...prevCollection],
    collectionIndex: {
      byUid,
      orderedUids: [...addedUids, ...prevIndex.orderedUids],
      byRarity,
      specialUids:
        addedSpecial.length > 0 ? [...addedSpecial, ...prevIndex.specialUids] : prevIndex.specialUids,
      ordinaryUids:
        addedOrdinary.length > 0
          ? [...addedOrdinary, ...prevIndex.ordinaryUids]
          : prevIndex.ordinaryUids,
      sfUids: addedSf.length > 0 ? [...addedSf, ...prevIndex.sfUids] : prevIndex.sfUids,
      rarityCounts,
      usedSerials,
    },
  };
}

export function removeUidsWithIndex(
  prevCollection: readonly HumanCard[],
  prevIndex: CollectionIndex,
  removedSet: ReadonlySet<string>,
): { collection: HumanCard[]; collectionIndex: CollectionIndex } {
  if (removedSet.size === 0) {
    return { collection: prevCollection as HumanCard[], collectionIndex: prevIndex };
  }

  const byUid: Record<string, HumanCard> = { ...prevIndex.byUid };
  const affectedRarities = new Set<Rarity>();
  let removedSpecial = false;
  let removedOrdinary = false;
  let removedSf = false;
  const rarityCounts: Record<Rarity, number> = { ...prevIndex.rarityCounts };
  const usedSerials = new Set(prevIndex.usedSerials);

  for (const uid of removedSet) {
    const card = byUid[uid];
    if (!card) continue;
    delete byUid[uid];
    affectedRarities.add(card.rarity);
    rarityCounts[card.rarity] = Math.max(0, rarityCounts[card.rarity] - 1);
    if (card.isCelebrity) removedSpecial = true;
    else removedOrdinary = true;
    if (card.rarity === 'S' || card.rarity === 'F') removedSf = true;
    if (card.serialNumber) usedSerials.delete(card.serialNumber);
  }

  if (affectedRarities.size === 0) {
    return { collection: prevCollection as HumanCard[], collectionIndex: prevIndex };
  }

  const keepUid = (uid: string) => !removedSet.has(uid);
  const byRarity: Record<Rarity, string[]> = {
    F: affectedRarities.has('F') ? prevIndex.byRarity.F.filter(keepUid) : prevIndex.byRarity.F,
    D: affectedRarities.has('D') ? prevIndex.byRarity.D.filter(keepUid) : prevIndex.byRarity.D,
    C: affectedRarities.has('C') ? prevIndex.byRarity.C.filter(keepUid) : prevIndex.byRarity.C,
    B: affectedRarities.has('B') ? prevIndex.byRarity.B.filter(keepUid) : prevIndex.byRarity.B,
    A: affectedRarities.has('A') ? prevIndex.byRarity.A.filter(keepUid) : prevIndex.byRarity.A,
    S: affectedRarities.has('S') ? prevIndex.byRarity.S.filter(keepUid) : prevIndex.byRarity.S,
  };

  return {
    collection: prevCollection.filter((c) => !removedSet.has(c.uid)),
    collectionIndex: {
      byUid,
      orderedUids: prevIndex.orderedUids.filter(keepUid),
      byRarity,
      specialUids: removedSpecial ? prevIndex.specialUids.filter(keepUid) : prevIndex.specialUids,
      ordinaryUids: removedOrdinary
        ? prevIndex.ordinaryUids.filter(keepUid)
        : prevIndex.ordinaryUids,
      sfUids: removedSf ? prevIndex.sfUids.filter(keepUid) : prevIndex.sfUids,
      rarityCounts,
      usedSerials,
    },
  };
}

export function setLockOnUidsWithIndex(
  prevCollection: readonly HumanCard[],
  prevIndex: CollectionIndex,
  lockUpdates: ReadonlyMap<string, boolean>,
): { collection: HumanCard[]; collectionIndex: CollectionIndex; changedUids: string[] } {
  if (lockUpdates.size === 0) {
    return {
      collection: prevCollection as HumanCard[],
      collectionIndex: prevIndex,
      changedUids: [],
    };
  }

  const changedUids: string[] = [];
  const byUid: Record<string, HumanCard> = { ...prevIndex.byUid };
  for (const [uid, nextLocked] of lockUpdates) {
    const existing = byUid[uid];
    if (!existing || Boolean(existing.isLocked) === nextLocked) continue;
    byUid[uid] = { ...existing, isLocked: nextLocked };
    changedUids.push(uid);
  }

  if (changedUids.length === 0) {
    return {
      collection: prevCollection as HumanCard[],
      collectionIndex: prevIndex,
      changedUids: [],
    };
  }

  const changedSet = new Set(changedUids);
  const nextCollection = prevCollection.map((card) =>
    changedSet.has(card.uid) ? byUid[card.uid]! : card,
  );

  // 锁定仅改变单卡字段，不改变各稀有度/特殊/普通/S-F 分桶数组与总数，直接复用原桶引用
  return {
    collection: nextCollection,
    collectionIndex: {
      ...prevIndex,
      byUid,
    },
    changedUids,
  };
}
