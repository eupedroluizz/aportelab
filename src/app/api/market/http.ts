import { NextResponse } from 'next/server';
import {
  MarketDataUnavailableError,
  MarketServiceError,
  MarketValidationError,
} from '@/lib/market/service';
import {
  logStructured,
  summarizeError,
  type StructuredLogMeta,
} from '@/lib/market/providers/logging';

export const CDN_CACHE_MACRO =
  'public, s-maxage=3600, stale-while-revalidate=86400';
export const CDN_CACHE_QUOTE =
  'public, s-maxage=900, stale-while-revalidate=3600';
export const CDN_CACHE_HISTORY =
  'public, s-maxage=3600, stale-while-revalidate=86400';
export const CDN_CACHE_FII_CVM =
  'public, s-maxage=86400, stale-while-revalidate=604800';
export const CDN_CACHE_CATALOG =
  'public, s-maxage=86400, stale-while-revalidate=604800';

export function jsonResponse<T>(
  data: T,
  cacheControl: string,
  status = 200,
): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      'Vercel-CDN-Cache-Control': cacheControl,
    },
  });
}

export function logRequest(
  event: string,
  status: number,
  startedAt: number,
  meta: StructuredLogMeta = {},
): void {
  logStructured(status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', event, {
    status,
    durationMs: Date.now() - startedAt,
    ...meta,
  });
}

export function validationErrorResponse(
  event: string,
  code: string,
  message: string,
  startedAt: number,
): NextResponse {
  logRequest(event, 400, startedAt, { errorCode: code });
  return NextResponse.json(
    { error: { code, message } },
    {
      status: 400,
      headers: {
        'Cache-Control': 'no-store',
      },
    },
  );
}

export function handleRouteError(
  event: string,
  error: unknown,
  startedAt: number,
  meta: StructuredLogMeta = {},
): NextResponse {
  if (error instanceof MarketValidationError) {
    return validationErrorResponse(event, error.code, error.message, startedAt);
  }
  if (error instanceof MarketDataUnavailableError) {
    logRequest(event, 503, startedAt, {
      errorCode: error.code,
      ...meta,
    });
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (error instanceof MarketServiceError) {
    const status = error.status >= 400 && error.status < 600 ? error.status : 502;
    logRequest(event, status, startedAt, {
      errorCode: error.code,
      ...meta,
    });
    return NextResponse.json(
      { error: { code: error.code, message: error.message } },
      { status, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  logRequest(event, 502, startedAt, {
    reason: summarizeError(error),
    ...meta,
  });
  return NextResponse.json(
    {
      error: {
        code: 'MARKET_DATA_ERROR',
        message: 'Market data is temporarily unavailable',
      },
    },
    { status: 502, headers: { 'Cache-Control': 'no-store' } },
  );
}
