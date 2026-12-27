/**
 * AwesomeAPI USD/BRL provider — Plan A/B for dollar quotes.
 * Docs: https://economia.awesomeapi.com.br/json/last/USD-BRL
 */

import { MARKET_FETCH_TIMEOUT_MS } from '@/lib/domain/constants';
import type { DecimalString } from '@/lib/domain/types';
import {
  parseDecimalInput,
  requireDecimalInput,
} from './normalize';

export const AWESOME_API_USD_BRL_URL =
  'https://economia.awesomeapi.com.br/json/last/USD-BRL';

export interface AwesomeApiUsdBrl {
  bid: DecimalString;
  ask: DecimalString;
  high: DecimalString | null;
  low: DecimalString | null;
  pctChange: DecimalString | null;
  timestamp: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

export async function fetchUsdBrl(
  fetchImpl: typeof fetch = fetch,
): Promise<AwesomeApiUsdBrl> {
  const response = await fetchImpl(AWESOME_API_USD_BRL_URL, {
    signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`AwesomeAPI USD-BRL failed with HTTP ${response.status}`);
  }
  const payload: unknown = await response.json();
  const root = asRecord(payload);
  const usdBrl = root ? asRecord(root.USDBRL) : null;
  if (!usdBrl) {
    throw new Error('AwesomeAPI USD-BRL payload missing USDBRL');
  }
  const bid = requireDecimalInput(usdBrl.bid, 'USDBRL.bid', 4);
  const ask =
    parseDecimalInput(usdBrl.ask, 4) ?? bid;
  const high = parseDecimalInput(usdBrl.high, 4);
  const low = parseDecimalInput(usdBrl.low, 4);
  const pctChange = parseDecimalInput(usdBrl.pctChange, 4);
  const timestamp =
    typeof usdBrl.timestamp === 'string' ? usdBrl.timestamp : null;
  return { bid, ask, high, low, pctChange, timestamp };
}
