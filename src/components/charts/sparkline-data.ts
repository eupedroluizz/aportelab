/**
 * Deterministic helpers for building decorative mini sparklines from public
 * quote data, avoiding any extra network requests on the overview screen.
 */

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function finitePositive(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export interface BuildSparklineOptions {
  price?: string | number | null;
  previousClose?: string | number | null;
  changePct?: string | number | null;
  seed?: string;
  points?: number;
}

/**
 * Returns a deterministic series whose last point equals the current price and
 * whose first point is anchored on the previous close (when available).
 * The intermediate wiggles are purely cosmetic for the mini sparkline.
 */
export function buildSparklineValues({
  price,
  previousClose,
  changePct,
  seed = 'aportelab',
  points = 16,
}: BuildSparklineOptions): number[] {
  const end = finitePositive(price);
  if (end === null) return [];

  const safePoints = Math.max(2, Math.min(48, Math.floor(points)));
  const pct = Number(changePct);
  const fallbackStart = Number.isFinite(pct)
    ? end / (1 + pct / 100)
    : end;
  const start =
    finitePositive(previousClose) ??
    (Number.isFinite(fallbackStart) && fallbackStart > 0
      ? fallbackStart
      : end);

  const random = mulberry32(hashSeed(`${seed}:${start.toFixed(4)}:${end.toFixed(4)}`));
  const delta = end - start;
  const amplitude = Math.max(Math.abs(delta) * 0.45, end * 0.012);
  const values: number[] = [];

  for (let index = 0; index < safePoints; index += 1) {
    const progress = index / (safePoints - 1);
    if (index === 0) {
      values.push(start);
      continue;
    }
    if (index === safePoints - 1) {
      values.push(end);
      continue;
    }
    const base = start + delta * progress;
    const wiggle = (random() - 0.5) * 2 * amplitude;
    values.push(Math.max(0.0001, base + wiggle));
  }

  return values;
}
