/**
 * ETL: downloads CVM `inf_mensal_fii_YYYY.zip`, parses the latin-1 `;` CSVs
 * (minimal built-in ZIP reader using node:zlib — no extra npm dependencies)
 * and publishes `fii-cvm.json` mapped CNPJ -> B3 ticker.
 *
 * Run: npx tsx scripts/etl/fetch-fii-cvm.ts
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { FiiCvmDataset, FiiCvmRecord } from '../../src/lib/market/contracts';
import {
  formatDecimalRequired,
  parseDecimalInput,
} from '../../src/lib/market/providers/normalize';

const CVM_BASE_URL =
  'https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS';
const DOWNLOAD_TIMEOUT_MS = 30_000;

export interface ZipEntry {
  filename: string;
  data: Buffer;
}

/**
 * Minimal ZIP central-directory reader supporting stored (0) and deflate (8) entries.
 */
export function readZipEntries(buffer: Buffer): ZipEntry[] {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP archive: EOCD record not found');
  }
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  let offset = centralDirectoryOffset;
  const entries: ZipEntry[] = [];

  for (let index = 0; index < entryCount; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Invalid ZIP archive: central directory header missing');
    }
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const filename = buffer.toString(
      'utf8',
      offset + 46,
      offset + 46 + nameLength,
    );

    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error('Invalid ZIP archive: local file header missing');
    }
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart =
      localHeaderOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);

    let data: Buffer;
    if (compressionMethod === 0) {
      data = Buffer.from(compressed);
    } else if (compressionMethod === 8) {
      data = inflateRawSync(compressed);
    } else {
      throw new Error(
        `Unsupported ZIP compression method: ${compressionMethod}`,
      );
    }
    if (
      uncompressedSize > 0 &&
      data.length !== uncompressedSize &&
      filename.toLowerCase().endsWith('.csv')
    ) {
      throw new Error(`ZIP entry size mismatch for ${filename}`);
    }
    entries.push({ filename, data });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function splitCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ';' && !inQuotes) {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values;
}

function parseCsv(content: string): Array<Record<string, string>> {
  const lines = content.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const headerLine = lines[0];
  if (!headerLine) {
    return [];
  }
  const headers = splitCsvLine(headerLine).map((header) =>
    header.replace(/^\uFEFF/, '').trim(),
  );
  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) {
      continue;
    }
    const values = splitCsvLine(line);
    const row: Record<string, string> = {};
    for (let j = 0; j < headers.length; j += 1) {
      const header = headers[j];
      if (header) {
        row[header] = (values[j] ?? '').trim();
      }
    }
    rows.push(row);
  }
  return rows;
}

function pick(row: Record<string, string>, candidates: string[]): string {
  for (const key of candidates) {
    const value = row[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return '';
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

function formatCnpj(digits: string): string {
  if (digits.length !== 14) {
    return digits;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(
    5,
    8,
  )}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

function normalizeCivilDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (match) {
    const [, day, month, year] = match;
    return `${year}-${month}-${day}`;
  }
  return null;
}

interface GeralInfo {
  cnpj: string;
  name: string;
  segment?: string;
  dataReferencia: string;
  versao: number;
  shares?: number;
}

interface ComplementoInfo {
  cnpj: string;
  dataReferencia: string;
  versao: number;
  netEquity?: number;
  shares?: number;
  vpPerShare?: number;
}

function parseVersion(raw: string): number {
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function toNumber(raw: string): number | null {
  const parsed = parseDecimalInput(raw, 8);
  if (parsed === null) {
    return null;
  }
  const numeric = Number(parsed);
  return Number.isFinite(numeric) ? numeric : null;
}

function loadCnpjMap(): Record<string, string> {
  const raw = readFileSync(new URL('./fii-cnpj-map.json', import.meta.url), 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Invalid fii-cnpj-map.json');
  }
  const result: Record<string, string> = {};
  for (const [cnpj, ticker] of Object.entries(
    parsed as Record<string, unknown>,
  )) {
    if (typeof ticker === 'string') {
      result[digitsOnly(cnpj)] = ticker.trim().toUpperCase();
    }
  }
  return result;
}

function parseCvmEntries(
  entries: ZipEntry[],
  cnpjToTicker: Record<string, string>,
  now: Date,
): FiiCvmDataset {
  const csvEntries = entries.filter((entry) =>
    entry.filename.toLowerCase().endsWith('.csv'),
  );
  const geralEntry = csvEntries.find((entry) =>
    entry.filename.toLowerCase().includes('geral'),
  );
  const complementoEntry = csvEntries.find((entry) =>
    entry.filename.toLowerCase().includes('complemento'),
  );

  const geralByCnpj = new Map<string, GeralInfo>();
  const complementoByCnpj = new Map<string, ComplementoInfo>();

  const processGeral = (entry: ZipEntry): void => {
    const rows = parseCsv(entry.data.toString('latin1'));
    for (const row of rows) {
      const cnpj = digitsOnly(
        pick(row, ['CNPJ_Fundo_Classe', 'CNPJ_Fundo', 'CNPJ']),
      );
      if (cnpj.length !== 14 || !cnpjToTicker[cnpj]) {
        continue;
      }
      const dataReferencia = normalizeCivilDate(
        pick(row, ['Data_Referencia', 'Data_Competencia', 'Data']),
      );
      if (!dataReferencia) {
        continue;
      }
      const versao = parseVersion(pick(row, ['Versao', 'Versão']));
      const existing = geralByCnpj.get(cnpj);
      if (
        existing &&
        (existing.dataReferencia > dataReferencia ||
          (existing.dataReferencia === dataReferencia && existing.versao > versao))
      ) {
        continue;
      }
      const name = pick(row, [
        'Nome_Fundo_Classe',
        'Nome_Fundo',
        'Denominacao_Social',
      ]);
      const segment = pick(row, ['Segmento_Atuacao', 'Segmento']);
      const sharesRaw = toNumber(
        pick(row, [
          'Quantidade_Cotas_Emitidas',
          'Cotas_Emitidas',
          'Quantidade_Cotas',
        ]),
      );
      geralByCnpj.set(cnpj, {
        cnpj,
        name: name || cnpjToTicker[cnpj] || cnpj,
        segment: segment || undefined,
        dataReferencia,
        versao,
        ...(sharesRaw !== null ? { shares: sharesRaw } : {}),
      });
    }
  };

  const processComplemento = (entry: ZipEntry): void => {
    const rows = parseCsv(entry.data.toString('latin1'));
    for (const row of rows) {
      const cnpj = digitsOnly(
        pick(row, ['CNPJ_Fundo_Classe', 'CNPJ_Fundo', 'CNPJ']),
      );
      if (cnpj.length !== 14 || !cnpjToTicker[cnpj]) {
        continue;
      }
      const dataReferencia = normalizeCivilDate(
        pick(row, ['Data_Referencia', 'Data_Competencia', 'Data']),
      );
      if (!dataReferencia) {
        continue;
      }
      const versao = parseVersion(pick(row, ['Versao', 'Versão']));
      const existing = complementoByCnpj.get(cnpj);
      if (
        existing &&
        (existing.dataReferencia > dataReferencia ||
          (existing.dataReferencia === dataReferencia && existing.versao > versao))
      ) {
        continue;
      }
      const netEquity = toNumber(
        pick(row, ['Patrimonio_Liquido', 'Valor_Patrimonial']),
      );
      const shares = toNumber(
        pick(row, ['Cotas_Emitidas', 'Quantidade_Cotas', 'Quantidade_Cotas_Emitidas']),
      );
      const vpPerShare = toNumber(
        pick(row, ['Valor_Patrimonial_Cotas', 'Valor_Patrimonial_Cota', 'VP_Cota']),
      );
      complementoByCnpj.set(cnpj, {
        cnpj,
        dataReferencia,
        versao,
        ...(netEquity !== null ? { netEquity } : {}),
        ...(shares !== null ? { shares } : {}),
        ...(vpPerShare !== null ? { vpPerShare } : {}),
      });
    }
  };

  if (geralEntry) {
    processGeral(geralEntry);
  }
  if (complementoEntry) {
    processComplemento(complementoEntry);
  }
  if (!geralEntry && !complementoEntry) {
    // Fallback for a single-file zip variant.
    for (const entry of csvEntries) {
      processGeral(entry);
      processComplemento(entry);
    }
  }

  const records: Record<string, FiiCvmRecord> = {};
  for (const [cnpjDigits, ticker] of Object.entries(cnpjToTicker)) {
    const geral = geralByCnpj.get(cnpjDigits);
    const complemento = complementoByCnpj.get(cnpjDigits);
    if (!geral && !complemento) {
      continue;
    }
    const dataBaseVP =
      complemento?.dataReferencia ??
      geral?.dataReferencia ??
      null;
    if (!dataBaseVP) {
      continue;
    }
    const shares = complemento?.shares ?? geral?.shares;
    const netEquity = complemento?.netEquity;
    let vpPerShare = complemento?.vpPerShare;
    if (
      (vpPerShare === undefined || vpPerShare <= 0) &&
      netEquity !== undefined &&
      shares !== undefined &&
      shares > 0
    ) {
      vpPerShare = netEquity / shares;
    }
    if (vpPerShare === undefined || !Number.isFinite(vpPerShare) || vpPerShare <= 0) {
      continue;
    }

    records[ticker] = {
      ticker: ticker as FiiCvmRecord['ticker'],
      cnpj: formatCnpj(cnpjDigits),
      name: geral?.name ?? ticker,
      ...(geral?.segment ? { segment: geral.segment } : {}),
      vpPerShare: formatDecimalRequired(vpPerShare, 6),
      ...(netEquity !== undefined && netEquity >= 0
        ? { netEquity: formatDecimalRequired(netEquity, 2) }
        : {}),
      ...(shares !== undefined && shares >= 0
        ? { sharesIssued: formatDecimalRequired(shares, 4) }
        : {}),
      dataBaseVP: dataBaseVP as FiiCvmRecord['dataBaseVP'],
      freshness: {
        source: 'ETL_SNAPSHOT',
        fetchedAt: now.toISOString(),
        referenceDate: dataBaseVP as FiiCvmRecord['dataBaseVP'],
        isStale: false,
      },
    };
  }

  return { generatedAt: now.toISOString(), records };
}

async function downloadCvmZip(year: number): Promise<Buffer> {
  const url = `${CVM_BASE_URL}/inf_mensal_fii_${year}.zip`;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    headers: { accept: 'application/zip' },
  });
  if (!response.ok) {
    throw new Error(`CVM download failed for ${year}: HTTP ${response.status}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

async function main(): Promise<void> {
  const outputDir = path.resolve(
    process.cwd(),
    process.env.APORTELAB_ETL_OUTPUT_DIR ?? 'data',
  );
  const now = new Date();
  const yearEnv = process.env.APORTELAB_CVM_YEAR;
  const years = yearEnv
    ? [Number(yearEnv)]
    : [now.getUTCFullYear(), now.getUTCFullYear() - 1];
  const cnpjToTicker = loadCnpjMap();

  let dataset: FiiCvmDataset | null = null;
  let lastError: unknown = null;
  for (const year of years) {
    try {
      const zipBuffer = await downloadCvmZip(year);
      const entries = readZipEntries(zipBuffer);
      const candidate = parseCvmEntries(entries, cnpjToTicker, now);
      if (Object.keys(candidate.records).length === 0 && years.length > 1) {
        continue;
      }
      dataset = candidate;
      break;
    } catch (error) {
      lastError = error;
    }
  }

  if (!dataset) {
    throw lastError instanceof Error
      ? lastError
      : new Error('CVM FII ETL failed');
  }
  if (Object.keys(dataset.records).length === 0) {
    throw new Error('CVM FII ETL produced zero mapped records');
  }

  mkdirSync(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, 'fii-cvm.json');
  writeFileSync(outputPath, `${JSON.stringify(dataset, null, 2)}\n`, 'utf8');
  console.log(
    JSON.stringify({
      event: 'etl.fii_cvm.written',
      outputPath,
      recordCount: Object.keys(dataset.records).length,
      tickers: Object.keys(dataset.records),
    }),
  );
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      event: 'etl.fii_cvm.failed',
      reason: error instanceof Error ? error.message : String(error),
    }),
  );
  process.exitCode = 1;
});
