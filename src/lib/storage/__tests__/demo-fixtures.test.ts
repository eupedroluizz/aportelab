import { describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { PortfolioStateSchema } from '@/lib/domain/schemas';
import {
  DEMO_TICKERS,
  createDemoMarketContext,
  createDemoPortfolioState,
} from '@/lib/storage/demo-fixtures';

const FORBIDDEN_REAL_TICKERS = [
  'ITSA4',
  'MXRF11',
  'HGLG11',
  'PETR4',
  'VALE3',
  'BBAS3',
  'WEGE3',
  'KNRI11',
  'BTLG11',
];

describe('demo fixtures', () => {
  it('builds a PortfolioState that validates against the frozen Zod schema', () => {
    const state = createDemoPortfolioState();
    const parsed = PortfolioStateSchema.safeParse(state);
    if (!parsed.success) {
      throw new Error(JSON.stringify(parsed.error.issues, null, 2));
    }
    expect(parsed.success).toBe(true);
  });

  it('uses only the allowed fictional tickers', () => {
    const state = createDemoPortfolioState();
    const tickers = new Set(state.assets.map((asset) => asset.ticker));
    for (const ticker of tickers) {
      expect(DEMO_TICKERS).toContain(ticker);
    }
    for (const forbidden of FORBIDDEN_REAL_TICKERS) {
      expect(tickers.has(forbidden as never)).toBe(false);
    }
  });

  it('has active target weights summing to exactly 100%', () => {
    const state = createDemoPortfolioState();
    const sum = state.assets
      .filter((asset) => asset.status === 'portfolio')
      .reduce((total, asset) => total.plus(asset.targetWeightPct), new Decimal(0));
    expect(sum.toFixed(2)).toBe('100.00');
  });

  it('includes a partial 60-Aportes challenge (24 completed, 36 open)', () => {
    const state = createDemoPortfolioState();
    expect(state.challenge.preset).toBe('60_aportes');
    expect(state.challenge.cells).toHaveLength(60);
    expect(state.challenge.cells.filter((cell) => cell.status === 'COMPLETED')).toHaveLength(24);
    expect(state.challenge.cells.filter((cell) => cell.status === 'OPEN')).toHaveLength(36);
  });

  it('keeps the Caixinha balance non-negative', () => {
    const state = createDemoPortfolioState();
    const balance = state.cashLedger.reduce((total, entry) => {
      const amount = new Decimal(entry.amount);
      return entry.type === 'BUY_DEBIT' || entry.type === 'WITHDRAWAL'
        ? total.minus(amount)
        : total.plus(amount);
    }, new Decimal(0));
    expect(balance.gte(0)).toBe(true);
    expect(balance.toFixed(2)).toBe('2339.15');
  });

  it('pairs DEPOSIT + BUY_DEBIT for demo orders order-8 (BTCDEMO) and order-9 (USADEMO)', () => {
    const state = createDemoPortfolioState();
    const byOrder = (orderId: string) =>
      state.cashLedger.filter((entry) => entry.orderId === orderId);

    const order8 = byOrder('order-8');
    expect(order8).toHaveLength(2);
    expect(order8.some((e) => e.type === 'DEPOSIT' && e.amount === '1202.40')).toBe(true);
    expect(order8.some((e) => e.type === 'BUY_DEBIT' && e.amount === '1202.40')).toBe(true);

    const order9 = byOrder('order-9');
    expect(order9).toHaveLength(2);
    expect(order9.some((e) => e.type === 'DEPOSIT' && e.amount === '1082.70')).toBe(true);
    expect(order9.some((e) => e.type === 'BUY_DEBIT' && e.amount === '1082.70')).toBe(true);
  });

  it('includes recent monthly 2026 payments for FIIP11 for calendar and income estimates', () => {
    const state = createDemoPortfolioState();
    const fiip2026 = state.dividends.filter(
      (div) => div.assetId === 'asset-fiip11' && div.payDate.startsWith('2026-'),
    );
    expect(fiip2026.length).toBeGreaterThanOrEqual(4);
  });

  it('builds a static, offline MarketContext flagged as DEMO_FIXTURE', () => {
    const market = createDemoMarketContext();
    const tickers = Object.keys(market.quotes);
    expect(tickers.sort()).toEqual([...DEMO_TICKERS].sort());
    for (const quote of Object.values(market.quotes)) {
      expect(quote.freshness.source).toBe('DEMO_FIXTURE');
      expect(quote.freshness.isStale).toBe(false);
    }
    expect(market.macro?.freshness.source).toBe('DEMO_FIXTURE');
    expect(market.asOfDate).toBe('2026-12-19');
  });
});
