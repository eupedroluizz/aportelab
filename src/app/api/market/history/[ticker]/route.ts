import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  normalizeB3Ticker,
} from '@/lib/domain/constants';
import { B3TickerSchema, TickerSymbolSchema } from '@/lib/domain/schemas';
import {
  getAssetHistory,
  isHistoryRange,
  HISTORY_RANGES,
} from '@/lib/market/service';
import {
  CDN_CACHE_HISTORY,
  handleRouteError,
  jsonResponse,
  logRequest,
  validationErrorResponse,
} from '../../http';

export const dynamic = 'force-dynamic';

const EVENT = 'market.api.history';

const AllowedMarket = z.enum(['B3', 'US', 'CRYPTO']);
const DEFAULT_MARKET: 'B3' | 'US' | 'CRYPTO' = 'B3';

export async function GET(
  request: Request,
  context: { params: Promise<{ ticker: string }> },
): Promise<Response> {
  const startedAt = Date.now();
  try {
    const { ticker: rawTicker } = await context.params;
    const url = new URL(request.url);
    const marketParam = url.searchParams.get('market') ?? String(DEFAULT_MARKET);
    const marketResult = AllowedMarket.safeParse(marketParam);
    if (!marketResult.success) {
      return validationErrorResponse(
        EVENT,
        'INVALID_MARKET',
        'market must be B3, US, or CRYPTO',
        startedAt,
      );
    }
    const market: 'B3' | 'US' | 'CRYPTO' = marketResult.data;

    const raw = rawTicker ?? '';
    const normalized =
      market === 'B3' ? normalizeB3Ticker(raw) : raw.trim().toUpperCase();
    const schema = market === 'B3' ? B3TickerSchema : TickerSymbolSchema;
    const parsed = schema.safeParse(normalized);
    if (!parsed.success) {
      return validationErrorResponse(
        EVENT,
        'INVALID_TICKER',
        market === 'B3' ? 'Invalid B3 ticker' : 'Invalid ticker symbol',
        startedAt,
      );
    }

    const rangeRaw = url.searchParams.get('range') ?? '1y';
    if (!isHistoryRange(rangeRaw)) {
      return validationErrorResponse(
        EVENT,
        'INVALID_RANGE',
        `Invalid range. Allowed: ${HISTORY_RANGES.join(', ')}`,
        startedAt,
      );
    }

    const history = market === 'B3'
      ? await getAssetHistory(normalized, rangeRaw)
      : await getAssetHistory(normalized, rangeRaw, { market });

    // Anti-cache vazio: nao armazena em CDN quando nao ha barras.
    if (history.bars.length === 0) {
      logRequest(EVENT, 503, startedAt, {
        range: rangeRaw,
        market,
        ticker: normalized,
        errorCode: 'MARKET_DATA_UNAVAILABLE',
      });
      return NextResponse.json(
        {
          error: {
            code: 'MARKET_DATA_UNAVAILABLE',
            message: `Historico de cotas indisponivel para ${normalized} (nenhuma barra retornada para o range ${rangeRaw}).`,
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    logRequest(EVENT, 200, startedAt, { range: rangeRaw, market });
    return jsonResponse(history, CDN_CACHE_HISTORY);
  } catch (error) {
    return handleRouteError(EVENT, error, startedAt);
  }
}
