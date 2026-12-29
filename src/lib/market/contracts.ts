/**
 * FROZEN CONTRACT (Wave 0) — Only the Coordinator may modify this file.
 * Market data contracts shared across API routes, ETL scripts, finance engine, and UI.
 */

import type {
  CivilDate,
  DecimalString,
  DividendType,
  TickerSymbol,
} from '@/lib/domain/types';

export type DataFreshnessSource =
  | 'LIVE_YAHOO'
  | 'LIVE_COINGECKO'
  | 'LIVE_AWESOMEAPI'
  | 'LIVE_BRAPI'
  | 'LIVE_B3'
  | 'ETL_SNAPSHOT'
  | 'CACHE_EDGE'
  | 'MANUAL_OVERRIDE'
  | 'DEMO_FIXTURE';

export interface DataFreshnessMeta {
  source: DataFreshnessSource;
  fetchedAt: string;
  referenceDate?: CivilDate;
  isStale: boolean;
  label?: string;
}

export type MacroIndicatorUnit =
  | 'POINTS'
  | 'BRL'
  | 'PCT_AA'
  | 'PCT_MONTHLY'
  | 'PCT_12M';

export interface MacroIndicatorValue {
  symbol: string;
  label: string;
  value: DecimalString | null;
  unit: MacroIndicatorUnit;
  changePct?: DecimalString | null;
  referenceDate?: CivilDate;
  isProxy?: boolean;
  proxyLabel?: string;
  sparkline?: DecimalString[];
}

export interface MacroSnapshot {
  ibov: MacroIndicatorValue;
  ifix: MacroIndicatorValue;
  sp500: MacroIndicatorValue;
  usdBrl: MacroIndicatorValue;
  selic: MacroIndicatorValue;
  cdi: MacroIndicatorValue;
  ipcaMonthly: MacroIndicatorValue;
  ipca12m: MacroIndicatorValue;
  freshness: DataFreshnessMeta;
}

export interface MarketQuoteFundamentals {
  dy12mPct?: DecimalString | null;
  dpa12m?: DecimalString | null;
  dpaAvg5y?: DecimalString | null;
  pe?: DecimalString | null;
  trailingPE?: DecimalString | null;
  pvp?: DecimalString | null;
  lpa?: DecimalString | null;
  vpa?: DecimalString | null;
  roePct?: DecimalString | null;
  bookValue?: DecimalString | null;
  isGrossDividendEstimate?: boolean;
}

export interface MarketQuote {
  ticker: TickerSymbol;
  name?: string;
  currency: string;
  price: DecimalString;
  fxUsdBrl?: DecimalString;
  previousClose?: DecimalString | null;
  changeAmount?: DecimalString | null;
  changePct?: DecimalString | null;
  high52w?: DecimalString | null;
  low52w?: DecimalString | null;
  marketCap?: DecimalString | null;
  volume?: DecimalString | null;
  avgDailyLiquidity?: DecimalString | null;
  fundamentals?: MarketQuoteFundamentals;
  freshness: DataFreshnessMeta;
}

export interface HistoryBar {
  date: CivilDate;
  open?: DecimalString | null;
  high?: DecimalString | null;
  low?: DecimalString | null;
  /**
   * Split-adjusted close price (NEVER dividend-retro-adjusted adjClose).
   * Required for accurate cost basis, PM, and historical lookup (RF-08).
   */
  close: DecimalString;
  /**
   * Dividend-adjusted close price — reserved strictly for isolated
   * total-return benchmark comparisons.
   */
  adjClose?: DecimalString | null;
  volume?: DecimalString | null;
}

export interface HistorySplitEvent {
  date: CivilDate;
  numerator: DecimalString;
  denominator: DecimalString;
  ratio: DecimalString;
}

export interface HistoryDividendEvent {
  date: CivilDate;
  amount: DecimalString;
  type?: DividendType;
}

export type HistoryInterval = '1d' | '5m' | '15m' | '60m';

export interface AssetHistorySeries {
  ticker: TickerSymbol;
  interval: HistoryInterval;
  bars: HistoryBar[];
  splits: HistorySplitEvent[];
  dividends: HistoryDividendEvent[];
  hasSplitAfterStart: boolean;
  freshness: DataFreshnessMeta;
}

export interface FiiCvmRecord {
  ticker: TickerSymbol;
  cnpj: string;
  name: string;
  segment?: string;
  vpPerShare: DecimalString;
  netEquity?: DecimalString;
  sharesIssued?: DecimalString;
  dataBaseVP: CivilDate;
  freshness: DataFreshnessMeta;
}

export interface FiiCvmDataset {
  generatedAt: string;
  records: Record<string, FiiCvmRecord>;
}

export interface TesouroDiretoRecord {
  code: string;
  title: string;
  maturityDate: CivilDate;
  buyPrice: DecimalString;
  sellPrice: DecimalString;
  buyRatePct: DecimalString;
  sellRatePct: DecimalString;
  referenceDate: CivilDate;
  freshness: DataFreshnessMeta;
}

export interface TesouroDiretoDataset {
  generatedAt: string;
  records: Record<string, TesouroDiretoRecord>;
}

export interface FundCvmQuotaRecord {
  cnpj: string;
  quotaValue: DecimalString;
  referenceDate: CivilDate;
  netEquity?: DecimalString;
  freshness: DataFreshnessMeta;
}

export interface BcbSeriesPoint {
  date: CivilDate;
  value: DecimalString;
}

export type MarketQuotesMap = Record<string, MarketQuote>;

export interface MarketContext {
  quotes: MarketQuotesMap;
  fiiCvm?: Record<string, FiiCvmRecord>;
  tesouroQuotes?: Record<string, TesouroDiretoRecord>;
  fundQuotas?: Record<string, FundCvmQuotaRecord>;
  macro?: MacroSnapshot;
  macroSeries?: {
    cdiDaily?: BcbSeriesPoint[];
    ipcaMonthly?: BcbSeriesPoint[];
    ibovDaily?: BcbSeriesPoint[];
    usdBrlDaily?: BcbSeriesPoint[];
  };
  asOfDate?: CivilDate;
}
