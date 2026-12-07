import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HumanCardView } from '../components/card/HumanCardView';
import { resetMemoryFallbackStorage } from '../services/authService';
import {
  resolveCardPortraitUrl,
  resolvePublicUrl,
  syncCardsWithCelebrityLibrary,
  templateToHumanCard,
} from '../services/celebrityLoader';
import {
  normalizeSpecialCard,
  validateSpecialCardLibrary,
  validateSpecialCardStrict,
} from '../services/specialCardSchema';
import { useGameStore } from '../store/useGameStore';
import { CelebrityTemplate } from '../types/card';
import { SpecialCardSource } from '../types/specialCard';

function createSampleLibrary(): CelebrityTemplate[] {
  return [
    {
      id: 'isaac-newton',
      rarity: 'S',
      name: '艾萨克·牛顿',
      originalName: 'Isaac Newton',
      gender: '男',
      era: '近代',
      civilization: '英国',
      occupation: '物理学家',
      shortBio: '用微积分与万有引力重写宇宙法则的人',
      domainName: '物理学',
      domainRank: 1,
      birthDate: '1643年1月',
      deathDate: '1727年3月',
      ageDisplay: '44岁',
      remainingLifespan: '剩余40年',
      stats: { physique: 68, intellect: 100, appearance: 64, wealth: 78, fame: 100, luck: 74 },
      talents: [
        { name: '万有引力', grade: 'S' },
        { name: '微积分奠基', grade: 'S' },
      ],
      totalScore: 99,
      customXp: 600,
    },
    {
      id: 'ea-nasir',
      rarity: 'F',
      name: '埃阿·纳西尔',
      originalName: 'Ea-nasir',
      gender: '男',
      era: '上古',
      civilization: '乌尔城邦',
      occupation: '铜锭商人',
      shortBio: '人类史上首位被泥板差评千年的奸商',
      birthDate: '公元前1780年',
      deathDate: '公元前1725年',
      ageDisplay: '40岁',
      stats: { physique: 46, intellect: 54, appearance: 38, wealth: 62, fame: 82, luck: 41 },
      talents: [{ name: '以次充好', grade: 'F' }],
      totalScore: 14,
      customGold: 0,
    },
  ];
}

afterEach(() => {
  cleanup();
});

function createSpecialSourceSample(): SpecialCardSource[] {
  return [
    {
      id: 'isaac-newton',
      rarity: 'S',
      name: '艾萨克·牛顿',
      originalName: 'Isaac Newton',
      gender: '男',
      era: '近代',
      civilization: '英国',
      occupation: '物理学家',
      shortBio: '用微积分与万有引力重写宇宙法则的人',
      domainName: '物理学',
      domainRank: 1,
      birthYear: 1643,
      deathYear: 1727,
      stats: { physique: 68, intellect: 100, appearance: 64, wealth: 78, fame: 100, luck: 74 },
      talents: [
        { name: '万有引力', grade: 'S' },
        { name: '微积分奠基', grade: 'S' },
      ],
      totalScore: 99,
      customXp: 600,
      drawable: true,
      addedVersion: '1.4.0',
      editorTags: ['科学家'],
    },
    {
      id: 'ea-nasir',
      rarity: 'F',
      name: '埃阿·纳西尔',
      originalName: 'Ea-nasir',
      gender: '男',
      era: '上古',
      civilization: '乌尔城邦',
      occupation: '铜锭商人',
      shortBio: '人类史上首位被泥板差评千年的奸商',
      birthYear: -1780,
      deathYear: -1725,
      stats: { physique: 46, intellect: 54, appearance: 38, wealth: 62, fame: 82, luck: 41 },
      talents: [{ name: '以次充好', grade: 'F' }],
      totalScore: 14,
      customGold: 0,
      drawable: true,
      addedVersion: '1.4.0',
      editorTags: ['抽象'],
    },
  ];
}

describe('specialCardSchema strict validation & normalization', () => {
  it('validates valid special card sources and rejects duplicate ids, over-long shortBio, out-of-range stats, and extra keys', () => {
    const library = createSpecialSourceSample();
    const res = validateSpecialCardLibrary(library, true);
    expect(res.valid).toBe(true);
    expect(res.issues).toEqual([]);

    const invalidSecond: Record<string, unknown> = {
      ...library[1]!,
      id: 'isaac-newton',
      shortBio: 'x'.repeat(49),
      stats: { ...library[1]!.stats, luck: 151 },
      extraUnknownProp: true,
    };

    const errRes = validateSpecialCardLibrary([library[0], invalidSecond], true);
    expect(errRes.valid).toBe(false);
    const fields = new Set(errRes.issues.map((i) => i.field));
    expect(fields.has('id')).toBe(true);
    expect(fields.has('shortBio')).toBe(true);
    expect(fields.has('stats.luck')).toBe(true);
    expect(fields.has('extraUnknownProp')).toBe(true);

    const badPattern = validateSpecialCardLibrary([{ ...library[0]!, id: 'Bad_ID!' }], true);
    expect(badPattern.valid).toBe(false);
    expect(badPattern.issues.some((i) => i.field === 'id')).toBe(true);
  });

  it('normalizes year 0 transitions, strips non-S domain fields, and cleans duplicate legacyIds', () => {
    const base = createSpecialSourceSample()[1]!;
    const normalized = normalizeSpecialCard({
      ...base,
      id: ' test-card-1 ',
      birthYear: 0,
      deathYear: 0,
      domainName: '不该留下的领域',
      domainRank: 3,
      legacyIds: [' test-card-1 ', 'old-alias', 'old-alias'],
      editorTags: [' 标签A ', '标签A'],
    });
    expect(normalized.id).toBe('test-card-1');
    expect(normalized.birthYear).toBe(1);
    expect(normalized.deathYear).toBe(1);
    expect('domainName' in normalized).toBe(false);
    expect('domainRank' in normalized).toBe(false);
    expect(normalized.legacyIds).toEqual(['old-alias']);
    expect(normalized.editorTags).toEqual(['标签A']);
  });
});

describe('inventory card sync & portrait cache-busting', () => {
  it('syncs existing owned celebrity cards with latest templates while preserving uid, serialNumber, obtainedAt, and deleted cards', async () => {
    resetMemoryFallbackStorage();
    useGameStore.getState().resetStore();

    const baseLib = createSampleLibrary();
    const oldNewton = templateToHumanCard(baseLib[0]!, '000000000007', 'owned-newton-uid');
    oldNewton.obtainedAt = 1700000001234;
    const removedHero = templateToHumanCard(
      {
        ...baseLib[0]!,
        id: 'legacy-hero',
        name: '已退场传奇',
      },
      '000000000088',
      'owned-legacy-uid',
    );
    removedHero.obtainedAt = 1700000005678;

    useGameStore.setState({
      collection: [oldNewton, removedHero],
      hydrated: true,
    });

    const updatedNewton: CelebrityTemplate = {
      ...baseLib[0]!,
      name: '牛顿·新版',
      shortBio: '修改后的简介并更换了新头像版本',
      totalScore: 100,
      stats: { ...baseLib[0]!.stats, luck: 99 },
      portraitVersion: 'deadbeef',
    };

    useGameStore.getState().setCelebrities([updatedNewton, baseLib[1]!]);
    const afterSync = useGameStore.getState().collection;
    expect(afterSync).toHaveLength(2);

    const syncedNewton = afterSync.find((c) => c.uid === 'owned-newton-uid')!;
    expect(syncedNewton.serialNumber).toBe('000000000007');
    expect(syncedNewton.obtainedAt).toBe(1700000001234);
    expect(syncedNewton.name).toBe('牛顿·新版');
    expect(syncedNewton.shortBio).toBe('修改后的简介并更换了新头像版本');
    expect(syncedNewton.stats.luck).toBe(99);
    expect(syncedNewton.portraitVersion).toBe('deadbeef');

    expect(afterSync.find((c) => c.uid === 'owned-legacy-uid')?.name).toBe('已退场传奇');

    const portraitUrl = resolveCardPortraitUrl(syncedNewton);
    expect(portraitUrl).toContain('assets/special/full/S/isaac-newton.webp?v=deadbeef');

    const { container } = render(<HumanCardView card={syncedNewton} enableTilt={false} />);
    const imgEl = container.querySelector('img');
    expect(imgEl).toBeInTheDocument();
    expect(imgEl?.getAttribute('src')).toContain('v=deadbeef');
    expect(imgEl).toHaveAttribute('loading', 'lazy');
    expect(imgEl?.className).not.toContain('opacity-0');

    const noChange = syncCardsWithCelebrityLibrary(afterSync, [updatedNewton, baseLib[1]!]);
    expect(noChange.changed).toBe(false);
    expect(noChange.cards).toBe(afterSync);

    useGameStore.setState({ collection: [oldNewton], hydrated: true });
    await useGameStore.getState().flushPendingSave();
    useGameStore.getState().resetStore();
    useGameStore.getState().setCelebrities([updatedNewton, baseLib[1]!]);
    await useGameStore.getState().hydrateFromStorage();
    const hydratedNewton = useGameStore
      .getState()
      .collection.find((c) => c.uid === 'owned-newton-uid');
    expect(hydratedNewton?.name).toBe('牛顿·新版');
    expect(hydratedNewton?.portraitVersion).toBe('deadbeef');
    expect(hydratedNewton?.serialNumber).toBe('000000000007');
  });

  it('migrates renamed legacy celebrity IDs (faker -> t1-faker, legacyIds, name fallback), validates portraitPath, and handles /sab1000 path', () => {
    const baseLib = createSampleLibrary();
    const t1FakerTpl: CelebrityTemplate = {
      ...baseLib[0]!,
      id: 't1-faker',
      name: '李相赫',
      portraitVersion: '17f2da3e',
    };
    const customRenamedTpl: CelebrityTemplate = {
      ...baseLib[1]!,
      id: 'new-custom-id',
      name: '改名测试卡',
      legacyIds: ['old-custom-id'],
      portraitVersion: 'cafe1234',
    };

    const oldFakerCard = templateToHumanCard(
      { ...t1FakerTpl, id: 'faker', portraitVersion: undefined },
      '000000000099',
      'owned-old-faker',
    );
    const oldCustomCard = templateToHumanCard(
      { ...customRenamedTpl, id: 'old-custom-id', legacyIds: undefined, portraitVersion: undefined },
      '000000000100',
      'owned-old-custom',
    );

    const migrated = syncCardsWithCelebrityLibrary([oldFakerCard, oldCustomCard], [t1FakerTpl, customRenamedTpl]);
    expect(migrated.changed).toBe(true);
    expect(migrated.cards[0]!.templateId).toBe('t1-faker');
    expect(migrated.cards[0]!.portraitPath).toBe('assets/special/full/S/t1-faker.webp');
    expect(migrated.cards[0]!.portraitVersion).toBe('17f2da3e');
    expect(migrated.cards[0]!.serialNumber).toBe('000000000099');
    expect(migrated.cards[1]!.templateId).toBe('new-custom-id');
    expect(migrated.cards[1]!.portraitPath).toBe('assets/special/full/F/new-custom-id.webp');
    expect(migrated.cards[1]!.portraitVersion).toBe('cafe1234');

    const origUrl = window.location.href;
    try {
      window.history.replaceState({}, '', '/sab1000');
      expect(resolvePublicUrl('assets/celebrities/t1-faker.webp', './')).toBe(
        `${window.location.origin}/sab1000/assets/celebrities/t1-faker.webp`,
      );
    } finally {
      window.history.replaceState({}, '', origUrl);
    }

    const badIssues = validateSpecialCardStrict({
      ...createSpecialSourceSample()[0]!,
      totalScore: -5,
    });
    expect(badIssues.some((i) => i.field === 'totalScore')).toBe(true);
  });
});
