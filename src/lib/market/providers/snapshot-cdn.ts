/**
 * Static JSON snapshot reader for the public GitHub `data` branch (Plan A / Plan C).
 * Configured server-side via `APORTELAB_DATA_CDN_BASE_URL`.
 */

import { MARKET_FETCH_TIMEOUT_MS } from '@/lib/domain/constants';
import type {
  FiiCvmDataset,
  MacroSnapshot,
  MarketQuote,
  TesouroDiretoDataset,
} from '@/lib/market/contracts';
import type {
  B3CatalogAssetClass,
  B3CatalogEntry,
  B3CatalogFile,
} from '@/lib/market/b3-catalog-seed';

export const MACRO_SNAPSHOT_FILE = 'macro-br.json';
export const FII_CVM_SNAPSHOT_FILE = 'fii-cvm.json';
export const MARKET_SNAPSHOT_FILE = 'market-snapshot.json';
export const B3_CATALOG_SNAPSHOT_FILE = 'b3-catalog.json';
export const TESOURO_DIRETO_SNAPSHOT_FILE = 'tesouro-direto.json';

export interface MarketSnapshotFile {
  generatedAt: string;
  quotes: Record<string, MarketQuote>;
}

function getCdnBaseUrl(): string | null {
  const raw = process.env.APORTELAB_DATA_CDN_BASE_URL;
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  try {
    const parsed = new URL(trimmed.endsWith('/') ? trimmed : `${trimmed}/`);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function fetchSnapshotJson(
  filename: string,
  fetchImpl: typeof fetch,
): Promise<unknown | null> {
  const base = getCdnBaseUrl();
  if (!base) {
    return null;
  }
  try {
    const url = new URL(filename, base);
    const response = await fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } catch {
    return null;
  }
}

export async function fetchMacroSnapshotFromCdn(
  fetchImpl: typeof fetch = fetch,
): Promise<MacroSnapshot | null> {
  const payload = await fetchSnapshotJson(MACRO_SNAPSHOT_FILE, fetchImpl);
  if (!isRecord(payload)) {
    return null;
  }
  const required = [
    'ibov',
    'ifix',
    'sp500',
    'usdBrl',
    'selic',
    'cdi',
    'ipcaMonthly',
    'ipca12m',
    'freshness',
  ];
  if (!required.every((key) => key in payload)) {
    return null;
  }
  return payload as unknown as MacroSnapshot;
}

export async function fetchMarketSnapshotFromCdn(
  fetchImpl: typeof fetch = fetch,
): Promise<MarketSnapshotFile | null> {
  const payload = await fetchSnapshotJson(MARKET_SNAPSHOT_FILE, fetchImpl);
  if (!isRecord(payload) || !isRecord(payload.quotes)) {
    return null;
  }
  return {
    generatedAt:
      typeof payload.generatedAt === 'string'
        ? payload.generatedAt
        : new Date(0).toISOString(),
    quotes: payload.quotes as Record<string, MarketQuote>,
  };
}

export async function fetchFiiCvmFromCdn(
  fetchImpl: typeof fetch = fetch,
): Promise<FiiCvmDataset | null> {
  const payload = await fetchSnapshotJson(FII_CVM_SNAPSHOT_FILE, fetchImpl);
  if (!isRecord(payload) || !isRecord(payload.records)) {
    return null;
  }
  return {
    generatedAt:
      typeof payload.generatedAt === 'string'
        ? payload.generatedAt
        : new Date(0).toISOString(),
    records: payload.records as FiiCvmDataset['records'],
  };
}

export async function fetchTesouroDiretoFromCdn(
  fetchImpl: typeof fetch = fetch,
): Promise<TesouroDiretoDataset | null> {
  const payload = await fetchSnapshotJson(
    TESOURO_DIRETO_SNAPSHOT_FILE,
    fetchImpl,
  );
  if (!isRecord(payload) || !isRecord(payload.records)) {
    return null;
  }
  return {
    generatedAt:
      typeof payload.generatedAt === 'string'
        ? payload.generatedAt
        : new Date(0).toISOString(),
    records: payload.records as TesouroDiretoDataset['records'],
  };
}

const VALID_CATALOG_CLASSES = new Set<B3CatalogAssetClass>([
  'STOCK',
  'FII',
  'ETF',
  'BDR',
  'CRYPTO',
  'INTERNATIONAL',
]);

function isValidCatalogEntry(value: unknown): value is B3CatalogEntry {
  if (!isRecord(value)) return false;
  return (
    typeof value.ticker === 'string' &&
    value.ticker.trim().length > 0 &&
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    typeof value.sector === 'string' &&
    typeof value.assetClass === 'string' &&
    VALID_CATALOG_CLASSES.has(value.assetClass as B3CatalogAssetClass)
  );
}

export async function fetchB3CatalogFromCdn(
  fetchImpl: typeof fetch = fetch,
): Promise<B3CatalogFile | null> {
  const payload = await fetchSnapshotJson(B3_CATALOG_SNAPSHOT_FILE, fetchImpl);
  if (!isRecord(payload) || !Array.isArray(payload.items)) {
    return null;
  }
  const items = payload.items.filter(isValidCatalogEntry);
  if (items.length === 0) {
    return null;
  }
  return {
    generatedAt:
      typeof payload.generatedAt === 'string'
        ? payload.generatedAt
        : new Date().toISOString(),
    source: 'cdn',
    count: items.length,
    items,
  };
}
