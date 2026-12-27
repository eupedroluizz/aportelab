/**
 * ETL: builds `market-snapshot.json` (Plan C quote fallback) from live providers.
 * Run: npx tsx scripts/etl/fetch-market-snapshot.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MarketQuotesMap } from '../../src/lib/market/contracts';
import type { MarketSnapshotFile } from '../../src/lib/market/providers/snapshot-cdn';
import { getQuote } from '../../src/lib/market/service';

const DEFAULT_TICKERS = [
  'ITSA4',
  'PETR4',
  'VALE3',
  'BBDC4',
  'BBAS3',
  'ITUB4',
  'WEGE3',
  'ABEV3',
  'BRFS3',
  'ELET3',
  'RENT3',
  'RAIL3',
  'SUZB3',
  'GGBR4',
  'LREN3',
  'MXRF11',
  'HGLG11',
  'XPML11',
  'KNRI11',
  'KNCR11',
  'VISC11',
  'BTLG11',
  'GARE11',
  'XPLG11',
  'CPSH11',
];

async function main(): Promise<void> {
  const outputDir = path.resolve(
    process.cwd(),
    process.env.APORTELAB_ETL_OUTPUT_DIR ?? 'data',
  );
  const envTickers = process.env.APORTELAB_SNAPSHOT_TICKERS;
  const tickers =
    envTickers && envTickers.trim().length > 0
      ? envTickers
          .split(',')
          .map((ticker) => ticker.trim().toUpperCase())
          .filter((ticker) => ticker.length > 0)
      : DEFAULT_TICKERS;

  const quotes: MarketQuotesMap = {};
  const failures: string[] = [];
  for (const ticker of tickers) {
    try {
      const quote = await getQuote(ticker);
      quotes[quote.ticker] = quote;
    } catch {
      failures.push(ticker);
    }
  }

  if (Object.keys(quotes).length === 0) {
    throw new Error('Market snapshot ETL failed: no quotes collected');
  }

  const snapshot: MarketSnapshotFile = {
    generatedAt: new Date().toISOString(),
    quotes,
  };
  mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, 'market-snapshot.json');
  writeFileSync(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  console.log(
    JSON.stringify({
      event: 'etl.market_snapshot.written',
      outputPath,
      quoteCount: Object.keys(quotes).length,
      failures,
    }),
  );
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      event: 'etl.market_snapshot.failed',
      reason: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exitCode = 1;
});
