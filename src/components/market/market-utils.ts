import type {
  AssetClass,
  AssetConfig,
  CivilDate,
  PortfolioState,
  ValuationProfile,
  ValuationRule,
  ValuationRuleType,
} from '@/lib/domain/types';
import { asCivilDate, asDecimalString } from '@/lib/domain/types';

export const VALUATION_RULE_LABELS: Record<ValuationRuleType, string> = {
  MANUAL_CEILING: 'Teto manual',
  BAZIN: 'Bazin (DY alvo)',
  GRAHAM: 'Referência Matemática (Graham)',
  PVP_CAP: 'Teto de P/VP',
  PL_CAP: 'Teto de P/L',
  DCA_ONLY: 'Modo DCA / Sem teto',
};

export const FIXED_INCOME_SUBTYPE_LABELS: Record<
  import('@/lib/domain/types').FixedIncomeSubType,
  string
> = {
  TESOURO_SELIC: 'Tesouro Selic',
  TESOURO_IPCA: 'Tesouro IPCA+',
  TESOURO_PREFIXADO: 'Tesouro Prefixado',
  TESOURO_RENDA_MAIS: 'Tesouro RendA+',
  TESOURO_EDUCA_MAIS: 'Tesouro Educa+',
  CDB: 'CDB',
  RDB: 'RDB',
  LCI: 'LCI',
  LCA: 'LCA',
  CRI: 'CRI',
  CRA: 'CRA',
  DEBENTURE: 'Debênture',
  DEBENTURE_INCENTIVADA: 'Debênture Incentivada',
};

export const FIXED_INCOME_INDEXER_LABELS: Record<
  import('@/lib/domain/types').FixedIncomeIndexer,
  string
> = {
  CDI: 'CDI',
  SELIC: 'SELIC',
  IPCA: 'IPCA',
  PREFIXADO: 'Prefixado',
  IGPM: 'IGPM',
};

export const FIXED_INCOME_RATE_MODE_LABELS: Record<
  import('@/lib/domain/types').FixedIncomeRateMode,
  string
> = {
  PCT_CDI: '% do CDI',
  SPREAD: 'Indexador + %',
  FIXED: 'Taxa fixa % a.a.',
};

export const FIXED_INCOME_LIQUIDITY_LABELS: Record<
  import('@/lib/domain/types').FixedIncomeLiquidity,
  string
> = {
  DAILY: 'Diária',
  MATURITY: 'No vencimento',
  GRACE_PERIOD: 'Período de carência',
};

export const FUND_TAX_REGIME_LABELS: Record<
  import('@/lib/domain/types').FundTaxRegime,
  string
> = {
  LONG_TERM: 'Longo Prazo',
  SHORT_TERM: 'Curto Prazo',
  EQUITY_FUND: 'Fundo de Ações',
  PGBL: 'PGBL',
  VGBL: 'VGBL',
};

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  STOCK: 'Ação',
  FII: 'FII',
  ETF: 'ETF',
  BDR: 'BDR',
  FIXED_INCOME: 'Renda Fixa',
  FUND: 'Fundo',
  INTERNATIONAL: 'Internacional',
  CRYPTO: 'Cripto',
};

export const VALUATION_PROFILE_LABELS: Record<ValuationProfile, string> = {
  STOCK_DIVIDEND: 'Ação de dividendos',
  STOCK_GROWTH: 'Ação de crescimento',
  FII_PAPER: 'FII Papel',
  FII_BRICK: 'FII Tijolo',
  ETF_ACCUMULATION: 'ETF de acumulação',
  GENERIC_DCA: 'Genérico DCA',
};

export const DEFAULT_PROFILE_BY_CLASS: Record<AssetClass, ValuationProfile> = {
  STOCK: 'STOCK_DIVIDEND',
  FII: 'FII_PAPER',
  ETF: 'ETF_ACCUMULATION',
  BDR: 'STOCK_GROWTH',
  FIXED_INCOME: 'GENERIC_DCA',
  FUND: 'GENERIC_DCA',
  INTERNATIONAL: 'GENERIC_DCA',
  CRYPTO: 'GENERIC_DCA',
};

export const DEFAULT_RULE_BY_PROFILE: Record<
  ValuationProfile,
  ValuationRuleType
> = {
  STOCK_DIVIDEND: 'BAZIN',
  STOCK_GROWTH: 'GRAHAM',
  FII_PAPER: 'PVP_CAP',
  FII_BRICK: 'PVP_CAP',
  ETF_ACCUMULATION: 'DCA_ONLY',
  GENERIC_DCA: 'DCA_ONLY',
};

export const DECIMAL_INPUT_REGEX = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
export const NON_NEGATIVE_DECIMAL_REGEX = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
export const POSITIVE_DECIMAL_REGEX = /^(?:0*[1-9]\d*(?:\.\d+)?|0*\.0*[1-9]\d*)$/;

/** Converts a pt-BR-ish or plain decimal input into a canonical decimal string. */
export function normalizeDecimalInput(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/^\./, '0.');
}

export function isValidDecimal(raw: string): boolean {
  return DECIMAL_INPUT_REGEX.test(normalizeDecimalInput(raw));
}

export function isValidPositiveDecimal(raw: string): boolean {
  return POSITIVE_DECIMAL_REGEX.test(normalizeDecimalInput(raw));
}

export function isValidNonNegativeDecimal(raw: string): boolean {
  return NON_NEGATIVE_DECIMAL_REGEX.test(normalizeDecimalInput(raw));
}

/** Today's calendar date in São Paulo (Civil Date `YYYY-MM-DD`). */
export function getTodayCivilDate(): CivilDate {
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      return asCivilDate(formatted);
    }
  } catch {
    // Fall through to UTC ISO date.
  }
  return asCivilDate(new Date().toISOString().slice(0, 10));
}

export function formatCivilDateBR(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Supports both the Portuguese comma and dot as decimal separators for
 * money inputs, without ever converting through floating point display text.
 */
export function sanitizeMoneyInput(raw: string): string {
  const cleaned = raw.replace(/[^\d.,-]/g, '');
  return cleaned;
}

export function buildRuleFromInput(
  type: ValuationRuleType,
  values: {
    targetDyPct?: string;
    manualCeiling?: string;
    pvpCap?: string;
    plCap?: string;
    bazinBasis?: 'AVG_5Y' | 'TTM_12M';
    proximityBandPct?: string;
  },
  fallbackProximityBandPct = '5',
): { rule?: ValuationRule; error?: string } {
  const bandRaw = values.proximityBandPct?.trim();
  const proximityBandPct =
    bandRaw && bandRaw.length > 0
      ? normalizeDecimalInput(bandRaw)
      : fallbackProximityBandPct;

  if (!isValidNonNegativeDecimal(proximityBandPct)) {
    return { error: 'Informe uma banda de proximidade válida (≥ 0).' };
  }

  const rule: ValuationRule = {
    type,
    proximityBandPct: asDecimalString(proximityBandPct),
  };

  if (type === 'BAZIN') {
    const dy = values.targetDyPct?.trim() ?? '';
    if (!isValidPositiveDecimal(dy)) {
      return {
        error: 'Bazin exige um DY alvo positivo (ex.: 6).',
      };
    }
    rule.targetDyPct = normalizeDecimalInput(dy) as ValuationRule['targetDyPct'];
    rule.bazinBasis = values.bazinBasis ?? 'AVG_5Y';
  }

  if (type === 'MANUAL_CEILING') {
    const ceiling = values.manualCeiling?.trim() ?? '';
    if (!isValidPositiveDecimal(ceiling)) {
      return { error: 'Teto manual exige um preço-teto positivo.' };
    }
    rule.manualCeiling = normalizeDecimalInput(
      ceiling,
    ) as ValuationRule['manualCeiling'];
  }

  if (type === 'PVP_CAP') {
    const cap = values.pvpCap?.trim() ?? '';
    if (!isValidPositiveDecimal(cap)) {
      return { error: 'Teto de P/VP exige um valor positivo (ex.: 1.05).' };
    }
    rule.pvpCap = normalizeDecimalInput(cap) as ValuationRule['pvpCap'];
  }

  if (type === 'PL_CAP') {
    const cap = values.plCap?.trim() ?? '';
    if (!isValidPositiveDecimal(cap)) {
      return { error: 'Teto de P/L exige um valor positivo (ex.: 15).' };
    }
    rule.plCap = normalizeDecimalInput(cap) as ValuationRule['plCap'];
  }

  return { rule };
}

export function getAssetById(
  state: PortfolioState,
  assetId: string,
): AssetConfig | undefined {
  return state.assets.find((asset) => asset.id === assetId);
}

/**
 * Total external money deposited up to `asOfDate`, mirroring the finance
 * evaluator challenge invariant (DEPOSIT cash ledger entries, falling back to
 * contribution sessions when the ledger has no deposits).
 */
export function computeTotalDepositedCents(
  state: PortfolioState,
  asOfDate: string,
): number {
  const toCents = (value: string): number => Math.round(Number(value) * 100);
  const within = (date: string): boolean => date <= asOfDate;

  let total = 0;
  let hasDeposits = false;
  for (const entry of state.cashLedger) {
    if (entry.type !== 'DEPOSIT' || !within(entry.date)) continue;
    hasDeposits = true;
    total += toCents(entry.amount);
  }
  if (!hasDeposits) {
    for (const session of state.contributionSessions) {
      if (!within(session.date)) continue;
      total += toCents(session.newCashInjected);
    }
  }
  return total;
}
