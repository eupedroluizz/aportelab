/**
 * ETL: downloads the official Tesouro Transparente CSV (`precotaxatesourodireto.csv`),
 * keeps the most recent referenceDate per (Tipo Titulo, Data Vencimento), and writes
 * `data/tesouro-direto.json` with a graceful fallback if the upstream endpoint is unreachable.
 *
 * Run: npx tsx scripts/etl/fetch-tesouro-direto.ts
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  TesouroDiretoDataset,
  TesouroDiretoRecord,
} from '../../src/lib/market/contracts';
import type { CivilDate, DecimalString } from '../../src/lib/domain/types';
import {
  parseBcbDate,
  parseDecimalInput,
} from '../../src/lib/market/providers/normalize';

const TESOURO_TRANSPARENTE_CSV_URL =
  'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv';

const DOWNLOAD_TIMEOUT_MS = 30_000;

export function buildTesouroCode(title: string, maturityDate: CivilDate): string {
  const year = maturityDate.slice(0, 4);
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\+/g, '_MAIS')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  return `${normalized}_${year}`;
}

function splitSemicolonCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ';' && !inQuotes) {
      values.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current.trim());
  return values;
}

export function parseTesouroDiretoCsv(
  csvContent: string,
  fetchedAt: string = new Date().toISOString(),
): TesouroDiretoDataset {
  const lines = csvContent
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  const headerLine = lines[0];
  if (!headerLine) {
    return { generatedAt: fetchedAt, records: {} };
  }

  const headers = splitSemicolonCsvLine(headerLine).map((h) =>
    h
      .replace(/^\uFEFF/, '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase(),
  );

  const idxTitle = headers.findIndex((h) => h.includes('tipo titulo'));
  const idxMaturity = headers.findIndex((h) => h.includes('data vencimento'));
  const idxBaseDate = headers.findIndex((h) => h.includes('data base'));
  const idxBuyRate = headers.findIndex((h) => h.includes('taxa compra'));
  const idxSellRate = headers.findIndex((h) => h.includes('taxa venda'));
  const idxBuyPrice = headers.findIndex((h) => h.includes('pu compra'));
  const idxSellPrice = headers.findIndex((h) => h.includes('pu venda'));

  if (
    idxTitle < 0 ||
    idxMaturity < 0 ||
    idxBaseDate < 0 ||
    idxBuyPrice < 0 ||
    idxSellPrice < 0
  ) {
    return { generatedAt: fetchedAt, records: {} };
  }

  const records: Record<string, TesouroDiretoRecord> = {};

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const cols = splitSemicolonCsvLine(line);
    const title = cols[idxTitle] ?? '';
    const maturityRaw = cols[idxMaturity] ?? '';
    const baseDateRaw = cols[idxBaseDate] ?? '';
    if (!title || !maturityRaw || !baseDateRaw) continue;

    let maturityDate: CivilDate;
    let referenceDate: CivilDate;
    try {
      maturityDate = parseBcbDate(maturityRaw);
      referenceDate = parseBcbDate(baseDateRaw);
    } catch {
      continue;
    }

    const buyPrice = parseDecimalInput(cols[idxBuyPrice], 2);
    const sellPrice = parseDecimalInput(cols[idxSellPrice], 2);
    const buyRatePct =
      (idxBuyRate >= 0 ? parseDecimalInput(cols[idxBuyRate], 4) : null) ??
      ('0' as DecimalString);
    const sellRatePct =
      (idxSellRate >= 0 ? parseDecimalInput(cols[idxSellRate], 4) : null) ??
      ('0' as DecimalString);

    if (!buyPrice || !sellPrice) continue;

    const code = buildTesouroCode(title, maturityDate);
    const existing = records[code];
    if (existing && existing.referenceDate >= referenceDate) {
      continue;
    }

    records[code] = {
      code,
      title: `${title} ${maturityDate.slice(0, 4)}`,
      maturityDate,
      buyPrice,
      sellPrice,
      buyRatePct,
      sellRatePct,
      referenceDate,
      freshness: {
        source: 'ETL_SNAPSHOT',
        fetchedAt,
        referenceDate,
        isStale: false,
        label: 'Tesouro Transparente (CSV oficial)',
      },
    };
  }

  return { generatedAt: fetchedAt, records };
}

async function main(): Promise<void> {
  const outputPath = path.resolve(process.cwd(), 'data', 'tesouro-direto.json');
  mkdirSync(path.dirname(outputPath), { recursive: true });

  try {
    const response = await fetch(TESOURO_TRANSPARENTE_CSV_URL, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      headers: {
        accept: 'text/csv,text/plain,*/*',
        'user-agent': 'AporteLab-ETL/1.2 (+https://github.com/eupedroluizz/aportelab)',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    // Tesouro Transparente CSV is UTF-8 or Latin-1; decode UTF-8 and fall back cleanly.
    const text = buffer.toString('utf8');
    const dataset = parseTesouroDiretoCsv(text);
    const count = Object.keys(dataset.records).length;
    if (count === 0) {
      throw new Error('Parsed 0 records from Tesouro Transparente CSV');
    }
    writeFileSync(outputPath, `${JSON.stringify(dataset, null, 2)}\n`, 'utf8');
    console.log(`[etl:tesouro-direto] Wrote ${count} titles to ${outputPath}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[etl:tesouro-direto] Fetch failed (${message}).`);
    if (existsSync(outputPath)) {
      try {
        JSON.parse(readFileSync(outputPath, 'utf8'));
        console.warn('[etl:tesouro-direto] Preserving existing data/tesouro-direto.json snapshot.');
        return;
      } catch {
        // Existing file corrupt; fall through to exit non-zero cleanly
      }
    }
    process.exitCode = 1;
  }
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  void main();
}
