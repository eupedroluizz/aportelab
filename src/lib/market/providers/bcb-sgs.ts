/**
 * BCB SGS official provider (Plan B macro source) + BrasilAPI / IBGE fallbacks.
 *
 * BCB SGS rules enforced:
 * - Closed series allowlist via `BcbSeriesParamSchema`.
 * - Every request window is <= 10 years (longer ranges are chunked to prevent HTTP 406).
 * - Dates come as `dd/MM/yyyy` and are parsed into canonical CivilDate `YYYY-MM-DD`.
 * - Responses are always sorted ascending by date (series 4389 arrives out of order).
 * - Series 432 (Selic Meta) drops future-dated points.
 */

import {
  BCB_MAX_WINDOW_YEARS,
  MARKET_FETCH_TIMEOUT_MS,
} from '@/lib/domain/constants';
import { BcbSeriesParamSchema } from '@/lib/domain/schemas';
import type { BcbSeriesPoint } from '@/lib/market/contracts';
import type { CivilDate, DecimalString } from '@/lib/domain/types';
import {
  addCivilYears,
  formatBcbDate,
  formatDecimal,
  formatDecimalRequired,
  parseBcbDate,
  parseDecimalInput,
  shiftCivilDate,
  todayCivilDate,
} from './normalize';

export { formatBcbDate, parseBcbDate };

export const BCB_SGS_BASE_URL = 'https://api.bcb.gov.br';
export const BRASIL_API_TAXAS_URL = 'https://brasilapi.com.br/api/taxas/v1';
export const IBGE_IPCA_1737_URL =
  'https://servicodados.ibge.gov.br/api/v3/agregados/1737/periodos/-13/variaveis/63?localidades=N1[all]';
export const BCB_DAILY_RATE_SERIES = '12' as const;

export interface DateWindow {
  start: CivilDate;
  end: CivilDate;
}

/**
 * Splits an inclusive date range into contiguous windows of at most `maxYears` years.
 */
export function splitDateWindowByYears(
  startDate: CivilDate,
  endDate: CivilDate,
  maxYears: number = BCB_MAX_WINDOW_YEARS,
): DateWindow[] {
  if (startDate > endDate) {
    throw new Error('startDate must be before or equal to endDate');
  }
  if (maxYears < 1) {
    throw new Error('maxYears must be >= 1');
  }
  const windows: DateWindow[] = [];
  let cursor: CivilDate = startDate;
  while (cursor <= endDate) {
    const exclusiveBoundary = addCivilYears(cursor, maxYears);
    const lastAllowedInChunk = shiftCivilDate(exclusiveBoundary, -1);
    const windowEnd: CivilDate =
      lastAllowedInChunk < endDate
        ? (lastAllowedInChunk as CivilDate)
        : endDate;
    windows.push({ start: cursor, end: windowEnd });
    cursor = shiftCivilDate(windowEnd, 1);
  }
  return windows;
}

/**
 * Builds a BCB SGS URL using `new URL()` + encoded query params.
 */
export function buildBcbSeriesUrl(
  series: string,
  startDate: CivilDate,
  endDate: CivilDate,
  baseUrl: string = BCB_SGS_BASE_URL,
): URL {
  const allowedSeries = BcbSeriesParamSchema.parse(series);
  const url = new URL(
    `/dados/serie/bcdata.sgs.${encodeURIComponent(allowedSeries)}/dados`,
    baseUrl,
  );
  url.searchParams.set('formato', 'json');
  url.searchParams.set('dataInicial', formatBcbDate(startDate));
  url.searchParams.set('dataFinal', formatBcbDate(endDate));
  return url;
}

function parseBcbRawPoints(payload: unknown): BcbSeriesPoint[] {
  if (!Array.isArray(payload)) {
    throw new Error('Unexpected BCB SGS payload');
  }
  const points: BcbSeriesPoint[] = [];
  for (const entry of payload) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.data !== 'string') {
      continue;
    }
    let date: CivilDate;
    try {
      date = parseBcbDate(record.data);
    } catch {
      continue;
    }
    const value = parseDecimalInput(record.valor, 6);
    if (value === null) {
      continue;
    }
    points.push({ date, value });
  }
  return points;
}

export interface BcbFetchOptions {
  series: string;
  startDate: CivilDate;
  endDate: CivilDate;
  now?: Date;
  fetchImpl?: typeof fetch;
}

/**
 * Fetches a BCB SGS series over any date range, chunking windows <= 10 years,
 * sorting ascending, deduplicating by date, and filtering future dates for 432.
 */
export async function fetchBcbSeries(
  options: BcbFetchOptions,
): Promise<BcbSeriesPoint[]> {
  const { series, startDate, endDate } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const allowedSeries = BcbSeriesParamSchema.parse(series);
  const windows = splitDateWindowByYears(startDate, endDate);

  const byDate = new Map<CivilDate, DecimalString>();

  for (const window of windows) {
    const url = buildBcbSeriesUrl(allowedSeries, window.start, window.end);
    const response = await fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(
        `BCB SGS series ${allowedSeries} failed with HTTP ${response.status}`,
      );
    }
    const payload: unknown = await response.json();
    for (const point of parseBcbRawPoints(payload)) {
      byDate.set(point.date, point.value);
    }
  }

  let points = Array.from(byDate.entries())
    .map(([date, value]) => ({ date, value }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (allowedSeries === '432') {
    const today = todayCivilDate(now);
    points = points.filter((point) => point.date <= today);
  }

  return points;
}

/**
 * BCB series 12 is quoted in % per business day. Annualizes it (252 business days).
 */
export function annualizeDailyBcbRate(
  dailyPct: DecimalString,
): DecimalString {
  const daily = Number(dailyPct);
  if (!Number.isFinite(daily)) {
    return formatDecimalRequired(0, 2);
  }
  const annual = (Math.pow(1 + daily / 100, 252) - 1) * 100;
  return formatDecimalRequired(annual, 2);
}

/**
 * Compounds a monthly percentage series (e.g. IPCA) to a 12-month percentage.
 */
export function compoundMonthlySeriesPct(
  monthlyPct: DecimalString[],
): DecimalString | null {
  if (monthlyPct.length === 0) {
    return null;
  }
  let factor = 1;
  for (const raw of monthlyPct) {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) {
      return null;
    }
    factor *= 1 + numeric / 100;
  }
  return formatDecimal((factor - 1) * 100, 2);
}

/**
 * BrasilAPI fallback: `GET /api/taxas/v1` -> map of normalized name -> value.
 */
export async function fetchBrasilApiTaxas(
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, DecimalString>> {
  const response = await fetchImpl(BRASIL_API_TAXAS_URL, {
    signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`BrasilAPI taxas failed with HTTP ${response.status}`);
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('Unexpected BrasilAPI taxas payload');
  }
  const result: Record<string, DecimalString> = {};
  for (const entry of payload) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.nome !== 'string') {
      continue;
    }
    const value = parseDecimalInput(record.valor, 4);
    if (value === null) {
      continue;
    }
    result[record.nome.trim().toLowerCase()] = value;
  }
  return result;
}

export interface IpcaFallbackResult {
  monthlySeries: BcbSeriesPoint[];
  last12mPct: DecimalString | null;
}

/**
 * IBGE SIDRA table 1737 fallback for monthly IPCA + compounded 12-month value.
 */
export async function fetchIbgeIpcaFallback(
  fetchImpl: typeof fetch = fetch,
): Promise<IpcaFallbackResult> {
  const response = await fetchImpl(IBGE_IPCA_1737_URL, {
    signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`IBGE SIDRA 1737 failed with HTTP ${response.status}`);
  }
  const payload: unknown = await response.json();
  const monthlyByPeriod = new Map<string, DecimalString>();

  if (Array.isArray(payload)) {
    for (const variable of payload) {
      if (typeof variable !== 'object' || variable === null) {
        continue;
      }
      const resultados = (variable as Record<string, unknown>).resultados;
      if (!Array.isArray(resultados)) {
        continue;
      }
      for (const resultado of resultados) {
        if (typeof resultado !== 'object' || resultado === null) {
          continue;
        }
        const series = (resultado as Record<string, unknown>).series;
        if (!Array.isArray(series)) {
          continue;
        }
        for (const seriesEntry of series) {
          if (typeof seriesEntry !== 'object' || seriesEntry === null) {
            continue;
          }
          const serie = (seriesEntry as Record<string, unknown>).serie;
          if (typeof serie !== 'object' || serie === null) {
            continue;
          }
          for (const [period, rawValue] of Object.entries(
            serie as Record<string, unknown>,
          )) {
            if (!/^\d{6}$/.test(period)) {
              continue;
            }
            const value = parseDecimalInput(rawValue, 4);
            if (value === null) {
              continue;
            }
            monthlyByPeriod.set(period, value);
          }
        }
      }
    }
  }

  const monthlySeries: BcbSeriesPoint[] = Array.from(monthlyByPeriod.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, value]) => {
      const year = period.slice(0, 4);
      const month = period.slice(4, 6);
      return {
        date: `${year}-${month}-01` as CivilDate,
        value,
      };
    });

  const lastTwelve = monthlySeries.slice(-12).map((point) => point.value);
  const last12mPct = compoundMonthlySeriesPct(lastTwelve);

  return { monthlySeries, last12mPct };
}
