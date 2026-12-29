/**
 * Deterministic helpers for building decorative mini sparklines from public
 * quote data, avoiding any extra network requests on the overview screen.
 *
 * NOTE: The synthetic sparkline generator (mulberry32) is deprecated.
 * Use getRealSparklineValues for honest variation data from API quotes.
 * Keep this file for backward compatibility with existing chart imports.
 */

function finitePositive(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Builds a simple 2-point price trend line (previous close -> current price)
 * for honest daily variation display in the Positions Table.
 * Returns an empty array when no changePct is available (Zen-safe mask).
 */
export function buildSparklineValues({
  price,
  previousClose,
  changePct,
  points = 2,
}: {
  price?: string | number | null;
  previousClose?: string | number | null;
  changePct?: string | number | null;
  points?: number;
}): number[] {
  const end = finitePositive(price);
  if (end === null) return [];

  const safePoints = Math.max(2, Math.min(48, Math.floor(points)));

  // If no changePct or previousClose, return empty array (will be masked in Zen)
  // This ensures zero synthetic data is generated
  const rawChangePct = changePct !== null && changePct !== undefined
    ? Number(changePct)
    : null;
  const rawPreviousClose = finitePositive(previousClose);

  if (rawChangePct === null || !Number.isFinite(rawChangePct)) {
    // No real change data available - return empty to indicate missing data
    return [];
  }

  // Calculate start price from change percentage
  const start =
    rawPreviousClose ??
    (end / (1 + rawChangePct / 100));

  if (!Number.isFinite(start) || start <= 0) {
    return [];
  }

  // Simple linear interpolation between start and end
  const values: number[] = [];
  for (let index = 0; index < safePoints; index += 1) {
    const progress = index / (safePoints - 1);
    values.push(start + (end - start) * progress);
  }

  return values;
}

/**
 * Extracts the daily change percentage from a quote's changePct value.
 * Returns null when changePct is unavailable or non-finite.
 * Use this for honest "▲/▼" indicators in the Positions Table.
 */
export function getChangePctFromQuote(
  changePct: string | number | null | undefined,
): number | null {
  if (changePct === null || changePct === undefined || changePct === '') {
    return null;
  }
  const numeric = typeof changePct === 'number' ? changePct : Number(changePct);
  if (!Number.isFinite(numeric)) return null;
  return numeric;
}
