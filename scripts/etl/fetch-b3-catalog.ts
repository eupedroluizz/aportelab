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
  if (normalizedType === 'fund') {
    if (
      normalizedName.includes('etf') ||
      normalizedName.includes('fundo de indice') ||
      normalizedName.includes('fundo de índice') ||
      normalizedName.includes('ishares') ||
      normalizedName.includes('it now')
    ) {
      return 'ETF';
    }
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

async function fetchBrapiEnrichment(): Promise<B3CatalogEntry[]> {
  if (process.env.APORTELAB_SKIP_LIVE_CATALOG === '1') {
    return [];
  }
  const token = process.env.BRAPI_TOKEN?.trim();
  const url = new URL('https://brapi.dev/api/quote/list');
  url.searchParams.set('sortBy', 'volume');
  url.searchParams.set('sortOrder', 'desc');
  url.searchParams.set('limit', '200');
  if (token) {
    url.searchParams.set('token', token);
  }

  try {
    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(8000),
      headers: { accept: 'application/json' },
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
      const sector =
        typeof item.sector === 'string' && item.sector.trim().length > 0
          ? item.sector.trim()
          : assetClass === 'FII'
            ? 'Fundo Imobiliário'
            : assetClass === 'ETF'
              ? 'ETF'
              : assetClass === 'BDR'
                ? 'BDR'
                : 'Outros';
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
