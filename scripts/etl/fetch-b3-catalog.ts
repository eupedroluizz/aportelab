/**
 * ETL: builds `data/b3-catalog.json` (lightweight B3 autocomplete catalog:
 * ~300+ popular Stocks, FIIs, ETFs, and BDRs with ticker, name, assetClass, sector).
 *
 * Always starts from the curated offline seed (`B3_CATALOG_SEED`) so the catalog
 * is guaranteed to contain 300+ high-quality B3 entries even if live enrichment
 * is rate-limited or offline.
 *
 * Run: npx tsx scripts/etl/fetch-b3-catalog.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  B3_CATALOG_SEED,
  type B3CatalogAssetClass,
  type B3CatalogEntry,
  type B3CatalogFile,
} from '../../src/lib/market/b3-catalog-seed';

interface BrapiQuoteListItem {
  stock?: string;
  name?: string;
  sector?: string;
  type?: string;
}

interface BrapiQuoteListResponse {
  stocks?: BrapiQuoteListItem[];
}

const B3_TICKER_PATTERN = /^[A-Z]{4}(?:3|4|5|6|11|31|32|33|34|35|39)$/;

function inferAssetClass(
  ticker: string,
  brapiType?: string,
  name?: string,
): B3CatalogAssetClass | null {
  if (/3[1-59]$/.test(ticker)) {
    return 'BDR';
  }
  const normalizedType = (brapiType ?? '').toLowerCase();
  const normalizedName = (name ?? '').toLowerCase();
  if (normalizedType === 'bdr') {
    return 'BDR';
  }
  if (
    normalizedType === 'etf' ||
    normalizedName.includes('etf') ||
    normalizedName.includes('fundo de indice') ||
    normalizedName.includes('fundo de índice') ||
    normalizedName.includes('ishares') ||
    normalizedName.includes('it now') ||
    normalizedName.includes('investo') ||
    normalizedName.includes('hashdex') ||
    normalizedName.includes('nu asset') ||
    normalizedName.includes('nu renda') ||
    normalizedName.includes('nu ibov') ||
    normalizedName.includes('buena vista') ||
    normalizedName.includes('qr cme') ||
    normalizedName.includes('btgteva') ||
    normalizedName.includes('btgp aupo') ||
    normalizedName.includes('teva ') ||
    normalizedName.includes('trend ')
  ) {
    return 'ETF';
  }
  if (
    normalizedType === 'fund' ||
    normalizedName.includes('fiagro') ||
    normalizedName.includes('fi-infra') ||
    normalizedName.includes('fii') ||
    normalizedName.includes('fundo imobili')
  ) {
    return 'FII';
  }
  if (normalizedType === 'stock') {
    return 'STOCK';
  }
  if (ticker.endsWith('11')) {
    return 'FII';
  }
  return 'STOCK';
}

function inferSector(
  assetClass: B3CatalogAssetClass,
  rawSector?: string,
  name?: string,
): string {
  const normalizedName = (name ?? '').toLowerCase();
  if (assetClass === 'FII') {
    if (normalizedName.includes('fiagro')) {
      return 'Fiagro';
    }
    if (
      normalizedName.includes('fi-infra') ||
      normalizedName.includes('infraestrutura') ||
      normalizedName.includes('infra ')
    ) {
      return 'FI-Infra';
    }
  }
  if (typeof rawSector === 'string' && rawSector.trim().length > 0) {
    return rawSector.trim();
  }
  if (assetClass === 'FII') return 'Fundo Imobiliário';
  if (assetClass === 'ETF') return 'ETF';
  if (assetClass === 'BDR') return 'BDR';
  return 'Outros';
}

async function fetchBrapiEnrichment(): Promise<B3CatalogEntry[]> {
  if (process.env.APORTELAB_SKIP_LIVE_CATALOG === '1') {
    return [];
  }
  const token = process.env.BRAPI_TOKEN?.trim();
  const url = new URL('https://brapi.dev/api/quote/list');
  url.searchParams.set('sortBy', 'volume');
  url.searchParams.set('sortOrder', 'desc');
  const headers: Record<string, string> = { accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(15000),
      headers,
    });
    if (!response.ok) {
      return [];
    }
    const payload = (await response.json()) as BrapiQuoteListResponse;
    if (!Array.isArray(payload.stocks)) {
      return [];
    }
    const entries: B3CatalogEntry[] = [];
    for (const item of payload.stocks) {
      const ticker =
        typeof item.stock === 'string' ? item.stock.trim().toUpperCase() : '';
      if (!B3_TICKER_PATTERN.test(ticker)) continue;
      const name =
        typeof item.name === 'string' && item.name.trim().length > 0
          ? item.name.trim()
          : ticker;
      const assetClass = inferAssetClass(ticker, item.type, name);
      if (!assetClass) continue;
      const sector = inferSector(assetClass, item.sector, name);
      entries.push({ ticker, name, assetClass, sector });
    }
    return entries;
  } catch {
    return [];
  }
}

async function main(): Promise<void> {
  const outputDir = path.resolve(
    process.cwd(),
    process.env.APORTELAB_ETL_OUTPUT_DIR ?? 'data',
  );

  const byTicker = new Map<string, B3CatalogEntry>();
  for (const entry of B3_CATALOG_SEED) {
    byTicker.set(entry.ticker, entry);
  }

  const liveEntries = await fetchBrapiEnrichment();
  let enrichedCount = 0;
  for (const entry of liveEntries) {
    if (!byTicker.has(entry.ticker)) {
      byTicker.set(entry.ticker, entry);
      enrichedCount += 1;
    }
  }

  const items = Array.from(byTicker.values()).sort((a, b) =>
    a.ticker.localeCompare(b.ticker),
  );

  const snapshot: B3CatalogFile = {
    generatedAt: new Date().toISOString(),
    source: 'cdn',
    count: items.length,
    items,
  };

  mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, 'b3-catalog.json');
  writeFileSync(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

  console.log(
    JSON.stringify({
      event: 'etl.b3_catalog.written',
      outputPath,
      seedCount: B3_CATALOG_SEED.length,
      enrichedCount,
      totalCount: items.length,
    }),
  );
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      event: 'etl.b3_catalog.failed',
      reason: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exitCode = 1;
});
