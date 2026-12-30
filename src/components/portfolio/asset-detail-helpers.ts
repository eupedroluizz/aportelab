import type { FixedIncomeValuationResult } from '@/lib/finance/fixed-income';
import type { AssetHistoryRange } from './demo-history';

export const HISTORY_RANGE_OPTIONS: ReadonlyArray<{
  id: AssetHistoryRange;
  label: string;
}> = [
  { id: '1mo', label: '1M' },
  { id: '3mo', label: '3M' },
  { id: '6mo', label: '6M' },
  { id: '1y', label: '1A' },
  { id: '2y', label: '2A' },
  { id: '5y', label: '5A' },
];

export const RULE_LABELS: Record<string, string> = {
  MANUAL_CEILING: 'Teto manual',
  BAZIN: 'Bazin',
  GRAHAM: 'Graham',
  PVP_CAP: 'Cap P/VP',
  PL_CAP: 'Cap P/L',
  DCA_ONLY: 'DCA / sem teto',
};

export const FIXED_INCOME_PRICE_SOURCE_LABELS: Record<
  FixedIncomeValuationResult['priceSource'],
  string
> = {
  MANUAL_PU: 'PU manual',
  TESOURO_DIRETO: 'Tesouro Transparente',
  CURVE: 'Curva ANBIMA CDI',
  COST_BASIS: 'Custo',
};

export const ORDER_SIDE_LABELS: Record<string, string> = {
  BUY: 'Compra',
  SELL: 'Venda',
  SUBSCRIPTION: 'Subscrição',
};

export const DIVIDEND_TYPE_LABELS: Record<string, string> = {
  DIVIDEND: 'Dividendo',
  JCP: 'JCP',
  FII_YIELD: 'Rendimento FII',
};

export function toneFromSigned(value: number | null): string {
  if (value === null || value === 0) return 'text-muted-foreground';
  return value > 0 ? 'text-positive' : 'text-negative';
}
