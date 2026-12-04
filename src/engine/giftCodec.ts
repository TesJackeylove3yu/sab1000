import { HumanCard, RARITY_ORDER, Rarity, TalentGrade, TalentItem } from '../types/card';
import { createCardUid } from './randomUtils';

const GIFT_CODE_PREFIX = 'HC1:';

export class GiftCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GiftCodeError';
  }
}

type CompactTalentTuple = [string, TalentGrade];
type CompactStatsTuple = [number, number, number, number, number, number];
type CompactCardPayload = [
  1, // schema version
  Rarity,
  0 | 1, // isCelebrity
  string, // templateId
  string, // serialNumber
  string, // name
  string, // originalName
  string, // gender
  string, // era
  string, // civilization
  string, // occupation
  string, // shortBio
  string, // domainName
  number, // domainRank
  number, // totalScore
  string, // birthDate
  string | null, // deathDate
  string, // ageDisplay
  string, // remainingLifespan
  CompactStatsTuple,
  CompactTalentTuple[],
  number, // xpValue
  number, // goldValue
  string, // portraitPath
  number, // woodcutSeed
];

const VALID_RARITY_SET = new Set<string>(RARITY_ORDER);

function fnv1aHex8(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function encodeUtf8Base64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeUtf8Base64Url(encoded: string): string {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const paddingLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(paddingLength);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function encodeGiftCard(card: HumanCard): string {
  const payload: CompactCardPayload = [
    1,
    card.rarity,
    card.isCelebrity ? 1 : 0,
    card.templateId ?? '',
    card.serialNumber,
    card.name,
    card.originalName,
    card.gender,
    card.era,
    card.civilization,
    card.occupation,
    card.shortBio,
    card.domainName ?? '',
    card.domainRank ?? 0,
    card.totalScore,
    card.birthDate,
    card.deathDate,
    card.ageDisplay,
    card.remainingLifespan ?? '',
    [
      card.stats.physique,
      card.stats.intellect,
      card.stats.appearance,
      card.stats.wealth,
      card.stats.fame,
      card.stats.luck,
    ],
    card.talents.slice(0, 6).map((t) => [t.name, t.grade]),
    card.xpValue,
    card.goldValue,
    card.portraitPath ?? '',
    card.woodcutSeed ?? 0,
  ];

  const encoded = encodeUtf8Base64Url(JSON.stringify(payload));
  const checksum = fnv1aHex8(`${GIFT_CODE_PREFIX}${encoded}`);
  return `${GIFT_CODE_PREFIX}${encoded}.${checksum}`;
}

export interface DecodeGiftOptions {
  uid?: string;
  now?: number;
}

export function decodeGiftCard(code: string, options: DecodeGiftOptions = {}): HumanCard {
  const trimmed = code.trim();
  if (!trimmed.startsWith(GIFT_CODE_PREFIX)) {
    throw new GiftCodeError('无效的赠卡码格式（前缀不匹配）');
  }

  const body = trimmed.slice(GIFT_CODE_PREFIX.length);
  const dotIndex = body.lastIndexOf('.');
  if (dotIndex <= 0) {
    throw new GiftCodeError('赠卡码缺少校验信息');
  }

  const encoded = body.slice(0, dotIndex);
  const checksum = body.slice(dotIndex + 1);
  if (checksum !== fnv1aHex8(`${GIFT_CODE_PREFIX}${encoded}`)) {
    throw new GiftCodeError('赠卡码校验失败，可能存在输入错误或数据篡改');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeUtf8Base64Url(encoded));
  } catch {
    throw new GiftCodeError('赠卡码内容无法解码');
  }

  if (!Array.isArray(parsed) || parsed.length !== 25 || parsed[0] !== 1) {
    throw new GiftCodeError('赠卡码版本或数据结构不受支持');
  }

  const rarity = parsed[1];
  const isCelebrityFlag = parsed[2];
  const templateId = parsed[3];
  const serialNumber = parsed[4];
  const name = parsed[5];
  const originalName = parsed[6];
  const gender = parsed[7];
  const era = parsed[8];
  const civilization = parsed[9];
  const occupation = parsed[10];
  const shortBio = parsed[11];
  const domainName = parsed[12];
  const domainRank = parsed[13];
  const totalScore = parsed[14];
  const birthDate = parsed[15];
  const deathDate = parsed[16];
  const ageDisplay = parsed[17];
  const remainingLifespan = parsed[18];
  const statsArr = parsed[19];
  const talentsArr = parsed[20];
  const xpValue = parsed[21];
  const goldValue = parsed[22];
  const portraitPath = parsed[23];
  const woodcutSeed = parsed[24];

  if (typeof rarity !== 'string' || !VALID_RARITY_SET.has(rarity)) {
    throw new GiftCodeError('赠卡码包含非法稀有度');
  }
  if (isCelebrityFlag !== 0 && isCelebrityFlag !== 1) {
    throw new GiftCodeError('赠卡码名人标识非法');
  }
  if (
    typeof templateId !== 'string' ||
    !isNonEmptyString(serialNumber) ||
    !isNonEmptyString(name) ||
    !isNonEmptyString(originalName) ||
    !isNonEmptyString(gender) ||
    !isNonEmptyString(era) ||
    !isNonEmptyString(civilization) ||
    !isNonEmptyString(occupation) ||
    !isNonEmptyString(shortBio) ||
    typeof domainName !== 'string' ||
    !isFiniteNumber(domainRank) ||
    !isFiniteNumber(totalScore) ||
    !isNonEmptyString(birthDate) ||
    (deathDate !== null && !isNonEmptyString(deathDate)) ||
    !isNonEmptyString(ageDisplay) ||
    typeof remainingLifespan !== 'string' ||
    !isFiniteNumber(xpValue) ||
    !isFiniteNumber(goldValue) ||
    typeof portraitPath !== 'string' ||
    !isFiniteNumber(woodcutSeed)
  ) {
    throw new GiftCodeError('赠卡码字段校验失败');
  }

  if (!Array.isArray(statsArr) || statsArr.length !== 6 || !statsArr.every(isFiniteNumber)) {
    throw new GiftCodeError('赠卡码六维数据损坏');
  }

  if (!Array.isArray(talentsArr) || talentsArr.length < 1 || talentsArr.length > 6) {
    throw new GiftCodeError('赠卡码天赋数量异常（必须为 1~6 条）');
  }

  const talents: TalentItem[] = [];
  for (const rawTalent of talentsArr) {
    if (
      !Array.isArray(rawTalent) ||
      rawTalent.length !== 2 ||
      !isNonEmptyString(rawTalent[0]) ||
      typeof rawTalent[1] !== 'string' ||
      !VALID_RARITY_SET.has(rawTalent[1])
    ) {
      throw new GiftCodeError('赠卡码天赋条目非法');
    }
    talents.push({
      name: rawTalent[0],
      grade: rawTalent[1] as TalentGrade,
    });
  }

  const now = options.now ?? Date.now();
  const isCelebrity = isCelebrityFlag === 1;

  return {
    uid: options.uid ?? createCardUid('gift', Math.random, now),
    serialNumber,
    templateId: templateId || undefined,
    isCelebrity,
    rarity: rarity as Rarity,
    name,
    originalName,
    gender,
    era,
    civilization,
    occupation,
    shortBio,
    domainName: domainName || undefined,
    domainRank: domainRank > 0 ? domainRank : undefined,
    totalScore,
    birthDate,
    deathDate,
    ageDisplay,
    remainingLifespan: deathDate !== null && remainingLifespan ? remainingLifespan : undefined,
    stats: {
      physique: statsArr[0]!,
      intellect: statsArr[1]!,
      appearance: statsArr[2]!,
      wealth: statsArr[3]!,
      fame: statsArr[4]!,
      luck: statsArr[5]!,
    },
    talents,
    xpValue,
    goldValue,
    portraitPath: portraitPath || undefined,
    woodcutSeed: !isCelebrity && woodcutSeed > 0 ? woodcutSeed : undefined,
    obtainedAt: now,
  };
}
