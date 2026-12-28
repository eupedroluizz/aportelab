import { inflateRawSync } from 'node:zlib';
import { NextResponse } from 'next/server';
import { MARKET_FETCH_TIMEOUT_MS } from '@/lib/domain/constants';
import type { CivilDate, DecimalString } from '@/lib/domain/types';
import type { FundCvmQuotaRecord } from '@/lib/market/contracts';
import {
  parseDecimalInput,
  todayCivilDate,
} from '@/lib/market/providers/normalize';
import {
  jsonResponse,
  logRequest,
  validationErrorResponse,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.funds';
const MAX_CNPJS = 15;
const MAX_ZIP_BYTES = 20 * 1024 * 1024; // 20 MiB download cap
const MAX_INFLATED_CSV_BYTES = 64 * 1024 * 1024; // 64 MiB anti-ZIP-bomb cap
const MAX_ZIP_ENTRIES = 100;
const CVM_FUND_DAILY_BASE_URL =
  'https://dados.cvm.gov.br/dados/FI/DOC/INF_DIARIO/DADOS';
const CDN_CACHE_FUNDS =
  'public, s-maxage=43200, stale-while-revalidate=86400';

const CNPJ_14_REGEX = /^\d{14}$/;

function normalizeCnpjDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function formatCnpj(digits: string): string {
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

function getCandidateYearMonths(now: Date): string[] {
  const today = todayCivilDate(now);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const current = `${year}${String(month).padStart(2, '0')}`;
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const previous = `${prevYear}${String(prevMonth).padStart(2, '0')}`;
  return [current, previous];
}

function readFirstCsvFromZip(buffer: Buffer): string | null {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  if (entryCount === 0 || entryCount > MAX_ZIP_ENTRIES) return null;
  const centralDirectoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (centralDirectoryOffset >= buffer.length) return null;
  let offset = centralDirectoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > buffer.length) return null;
    if (buffer.readUInt32LE(offset) !== 0x02014b50) return null;

    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    if (offset + 46 + nameLength > buffer.length) return null;
    const filename = buffer.toString(
      'utf8',
      offset + 46,
      offset + 46 + nameLength,
    );

    if (filename.toLowerCase().endsWith('.csv')) {
      if (
        localHeaderOffset + 30 > buffer.length ||
        buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
      ) {
        return null;
      }
      const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart =
        localHeaderOffset + 30 + localNameLength + localExtraLength;
      if (
        compressedSize > MAX_ZIP_BYTES ||
        dataStart + compressedSize > buffer.length
      ) {
        return null;
      }
      const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
      const data =
        compressionMethod === 0
          ? Buffer.from(compressed)
          : compressionMethod === 8
            ? inflateRawSync(compressed, { maxOutputLength: MAX_INFLATED_CSV_BYTES })
            : null;
      if (!data) return null;
      return data.toString('latin1');
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

function extractCvmFundQuotasFromCsv(
  csvText: string,
  targetDigitsSet: Set<string>,
  fetchedAt: string,
): Record<string, FundCvmQuotaRecord> {
  const lines = csvText.split(/\r?\n/);
  const headerLine = lines[0];
  if (!headerLine) return {};

  const headers = headerLine
    .replace(/^\uFEFF/, '')
    .split(';')
    .map((h) => h.trim().toUpperCase());

  const idxCnpj = headers.findIndex(
    (h) => h === 'CNPJ_FUNDO' || h === 'CNPJ_FUNDO_CLASSE',
  );
  const idxDate = headers.findIndex((h) => h === 'DT_COMPTC');
  const idxQuota = headers.findIndex((h) => h === 'VL_QUOTA');
  const idxNetEquity = headers.findIndex((h) => h === 'VL_PATRIM_LIQ');

  if (idxCnpj < 0 || idxDate < 0 || idxQuota < 0) return {};

  const records: Record<string, FundCvmQuotaRecord> = {};

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || line.length < 20) continue;
    const cols = line.split(';');
    const rawCnpj = cols[idxCnpj] ?? '';
    const digits = normalizeCnpjDigits(rawCnpj);
    if (!targetDigitsSet.has(digits)) continue;

    const rawDate = (cols[idxDate] ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) continue;
    const referenceDate = rawDate as CivilDate;

    const existing = records[digits];
    if (existing && existing.referenceDate >= referenceDate) continue;

    const quotaValue = parseDecimalInput(cols[idxQuota], 6);
    if (!quotaValue) continue;

    const netEquity =
      idxNetEquity >= 0
        ? (parseDecimalInput(cols[idxNetEquity], 2) ?? undefined)
        : undefined;

    records[digits] = {
      cnpj: formatCnpj(digits),
      quotaValue: quotaValue as DecimalString,
      referenceDate,
      ...(netEquity ? { netEquity } : {}),
      freshness: {
        source: 'CACHE_EDGE',
        fetchedAt,
        referenceDate,
        isStale: false,
        label: 'CVM Informe Diário',
      },
    };
  }

  return records;
}

export async function GET(request: Request): Promise<Response> {
  const startedAt = Date.now();
  const { searchParams } = new URL(request.url);
  const rawParam = searchParams.get('cnpjs');

  if (!rawParam || rawParam.trim() === '') {
    return validationErrorResponse(
      EVENT,
      'INVALID_CNPJ_PARAM',
      'Query parameter "cnpjs" is required (comma-separated 14-digit CNPJs)',
      startedAt,
    );
  }

  const rawItems = rawParam
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (rawItems.length === 0 || rawItems.length > MAX_CNPJS) {
    return validationErrorResponse(
      EVENT,
      'INVALID_CNPJ_COUNT',
      `Provide between 1 and ${MAX_CNPJS} CNPJs`,
      startedAt,
    );
  }

  const normalizedDigits: string[] = [];
  for (const item of rawItems) {
    const digits = normalizeCnpjDigits(item);
    if (!CNPJ_14_REGEX.test(digits)) {
      return validationErrorResponse(
        EVENT,
        'INVALID_CNPJ',
        `Invalid CNPJ format (expected 14 digits): ${item.slice(0, 24)}`,
        startedAt,
      );
    }
    if (!normalizedDigits.includes(digits)) {
      normalizedDigits.push(digits);
    }
  }

  const now = new Date();
  const fetchedAt = now.toISOString();
  const targetSet = new Set(normalizedDigits);
  const yearMonths = getCandidateYearMonths(now);

  for (const ym of yearMonths) {
    try {
      const url = new URL(`inf_diario_fi_${ym}.zip`, `${CVM_FUND_DAILY_BASE_URL}/`);
      const response = await fetch(url.toString(), {
        signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS),
        headers: { accept: 'application/zip,*/*' },
      });
      if (!response.ok) continue;
      const contentLength = Number(response.headers.get('content-length') ?? '0');
      if (Number.isFinite(contentLength) && contentLength > MAX_ZIP_BYTES) {
        continue;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > MAX_ZIP_BYTES) continue;
      const csvText = readFirstCsvFromZip(buffer);
      if (!csvText) continue;

      const records = extractCvmFundQuotasFromCsv(csvText, targetSet, fetchedAt);
      const foundCount = Object.keys(records).length;
      if (foundCount > 0) {
        logRequest(EVENT, 200, startedAt, {
          requested: normalizedDigits.length,
          found: foundCount,
          yearMonth: ym,
        });
        return jsonResponse(
          {
            generatedAt: fetchedAt,
            records,
            degraded: false,
          },
          CDN_CACHE_FUNDS,
        );
      }
    } catch {
      // Graceful degradation: try previous month or fall through without 500.
    }
  }

  logRequest(EVENT, 200, startedAt, {
    requested: normalizedDigits.length,
    found: 0,
    degraded: true,
  });
  return NextResponse.json(
    {
      generatedAt: fetchedAt,
      records: {} as Record<string, FundCvmQuotaRecord>,
      degraded: true,
      warning: 'CVM daily fund quotas are temporarily unavailable; using local fallback.',
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}
