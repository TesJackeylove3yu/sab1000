export const MAX_HUMAN_SERIAL = 100_000_000_000;

export function formatSerialNumber(value: number): string {
  const safe = Math.min(MAX_HUMAN_SERIAL, Math.max(1, Math.floor(value)));
  return String(safe).padStart(12, '0');
}

export function generateUniqueSerialNumber(
  rng: () => number = Math.random,
  usedSerials?: Set<string>,
): string {
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const raw = Math.floor(rng() * MAX_HUMAN_SERIAL) + 1;
    const formatted = formatSerialNumber(raw);
    if (!usedSerials || !usedSerials.has(formatted)) {
      usedSerials?.add(formatted);
      return formatted;
    }
  }
  const fallback = formatSerialNumber(Math.floor(rng() * MAX_HUMAN_SERIAL) + 1);
  usedSerials?.add(fallback);
  return fallback;
}

export function pickRandom<T>(items: readonly T[], rng: () => number = Math.random): T {
  if (items.length === 0) {
    throw new Error('Cannot pick random element from empty array');
  }
  const index = Math.min(items.length - 1, Math.max(0, Math.floor(rng() * items.length)));
  return items[index]!;
}

export function randomInt(min: number, max: number, rng: () => number = Math.random): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return lo + Math.floor(rng() * (hi - lo + 1));
}

export function createCardUid(
  prefix: string,
  rng: () => number = Math.random,
  now: number = Date.now(),
): string {
  const suffix = Math.floor(rng() * 0x1_0000_0000)
    .toString(36)
    .padStart(6, '0');
  return `${prefix}-${now.toString(36)}-${suffix}`;
}
