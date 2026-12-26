/**
 * ETL: builds `macro-br.json` from live official/free sources.
 * Run: npx tsx scripts/etl/fetch-macro-bcb.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getMacroSnapshot } from '../../src/lib/market/service';

async function main(): Promise<void> {
  const outputDir = path.resolve(
    process.cwd(),
    process.env.APORTELAB_ETL_OUTPUT_DIR ?? 'data',
  );
  const snapshot = await getMacroSnapshot();
  const indicators = [
    snapshot.ibov,
    snapshot.ifix,
    snapshot.sp500,
    snapshot.usdBrl,
    snapshot.selic,
    snapshot.cdi,
    snapshot.ipcaMonthly,
    snapshot.ipca12m,
  ];
  const populatedCount = indicators.filter(
    (indicator) => indicator.value !== null,
  ).length;
  if (populatedCount < 5) {
    throw new Error(
      `Macro snapshot has only ${populatedCount}/8 populated indicators (${snapshot.freshness.label ?? 'degraded'}); refusing to publish`,
    );
  }
  mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, 'macro-br.json');
  writeFileSync(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  console.log(
    JSON.stringify({
      event: 'etl.macro.written',
      outputPath,
      source: snapshot.freshness.source,
      isStale: snapshot.freshness.isStale,
      populatedCount,
      ibov: snapshot.ibov.value,
      usdBrl: snapshot.usdBrl.value,
    }),
  );
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      event: 'etl.macro.failed',
      reason: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exitCode = 1;
});
