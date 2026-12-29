import { NextResponse } from 'next/server';
import type { CivilDate, DecimalString } from '@/lib/domain/types';
import type {
  TesouroDiretoDataset,
  TesouroDiretoRecord,
} from '@/lib/market/contracts';
import { fetchTesouroDiretoFromCdn } from '@/lib/market/providers/snapshot-cdn';
import {
  CDN_CACHE_FII_CVM,
  handleRouteError,
  jsonResponse,
  logRequest,
} from '../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.fixed_income';
const CDN_CACHE_DEGRADED = 'public, s-maxage=300, stale-while-revalidate=3600';

const d = (v: string): DecimalString => v as DecimalString;
const c = (v: string): CivilDate => v as CivilDate;

function buildStaticTesouroSeed(): TesouroDiretoDataset {
  const fetchedAt = '2026-12-19T18:00:00Z';
  const referenceDate = c('2026-12-19');
  const freshness = {
    source: 'ETL_SNAPSHOT' as const,
    fetchedAt,
    referenceDate,
    isStale: true,
    label: 'Seed estático offline (Tesouro Direto)',
  };

  const seedRecords: TesouroDiretoRecord[] = [
    {
      code: 'TESOURO_SELIC_2029',
      title: 'Tesouro Selic 2029',
      maturityDate: c('2029-03-01'),
      buyPrice: d('16420.50'),
      sellPrice: d('16405.20'),
      buyRatePct: d('0.10'),
      sellRatePct: d('0.11'),
      referenceDate,
      freshness,
    },
    {
      code: 'TESOURO_IPCA_MAIS_2035',
      title: 'Tesouro IPCA+ 2035',
      maturityDate: c('2035-05-15'),
      buyPrice: d('2345.80'),
      sellPrice: d('2331.40'),
      buyRatePct: d('6.45'),
      sellRatePct: d('6.57'),
      referenceDate,
      freshness,
    },
    {
      code: 'TESOURO_PREFIXADO_2029',
      title: 'Tesouro Prefixado 2029',
      maturityDate: c('2029-01-01'),
      buyPrice: d('782.40'),
      sellPrice: d('778.10'),
      buyRatePct: d('12.80'),
      sellRatePct: d('12.92'),
      referenceDate,
      freshness,
    },
    {
      code: 'TESOURO_RENDA_MAIS_APOSENTADORIA_EXTRA_2045',
      title: 'Tesouro RendA+ Aposentadoria Extra 2045',
      maturityDate: c('2064-12-15'),
      buyPrice: d('1185.60'),
      sellPrice: d('1172.30'),
      buyRatePct: d('6.40'),
      sellRatePct: d('6.52'),
      referenceDate,
      freshness,
    },
    {
      code: 'TESOURO_EDUCA_MAIS_2035',
      title: 'Tesouro Educa+ 2035',
      maturityDate: c('2039-12-15'),
      buyPrice: d('2610.90'),
      sellPrice: d('2594.20'),
      buyRatePct: d('6.38'),
      sellRatePct: d('6.50'),
      referenceDate,
      freshness,
    },
  ];

  const records: Record<string, TesouroDiretoRecord> = {};
  for (const item of seedRecords) {
    records[item.code] = item;
  }

  return { generatedAt: fetchedAt, records };
}

export async function GET(): Promise<Response> {
  const startedAt = Date.now();
  try {
    const cdnDataset = await fetchTesouroDiretoFromCdn();
    if (cdnDataset && Object.keys(cdnDataset.records).length > 0) {
      const values = Object.values(cdnDataset.records);
      const isDegraded = values.some((item) => item.freshness.isStale);
      logRequest(EVENT, 200, startedAt, {
        source: 'cdn',
        recordCount: values.length,
      });
      return jsonResponse(
        cdnDataset,
        isDegraded ? CDN_CACHE_DEGRADED : CDN_CACHE_FII_CVM,
      );
    }

    const seed = buildStaticTesouroSeed();
    const count = Object.keys(seed.records).length;
    if (count === 0) {
      logRequest(EVENT, 503, startedAt, {
        errorCode: 'MARKET_DATA_UNAVAILABLE',
      });
      return NextResponse.json(
        {
          error: {
            code: 'MARKET_DATA_UNAVAILABLE',
            message: 'Fixed income quotes are temporarily unavailable',
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    logRequest(EVENT, 200, startedAt, {
      source: 'seed',
      recordCount: count,
    });
    return jsonResponse(seed, CDN_CACHE_DEGRADED);
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
