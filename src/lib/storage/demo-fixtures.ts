/**
 * 100% offline fictional demo fixtures.
 *
 * Demo mode is fully client-side: this module never calls `/api/market/*`.
 * Every ticker is fictional (`FIIP11`, `FIIT11`, `BANK4`, `ENER3`, `SANE4`,
 * `GROW3`, `TECH11`) and every monetary value is invented. The portfolio is
 * validated against `PortfolioStateSchema` in the test suite.
 */

import type {
  AssetId,
  CivilDate,
  DecimalString,
  PortfolioState,
  TickerSymbol,
} from '@/lib/domain/types';
import type {
  FiiCvmRecord,
  MacroSnapshot,
  MarketContext,
  MarketQuote,
} from '@/lib/market/contracts';

const d = (value: string): DecimalString => value as DecimalString;
const c = (value: string): CivilDate => value as CivilDate;
const t = (value: string): TickerSymbol => value as TickerSymbol;
const a = (value: string): AssetId => value as AssetId;

/** Fictional tickers used by the demo portfolio (no real B3 assets). */
export const DEMO_TICKERS = [
  'FIIP11',
  'FIIT11',
  'BANK4',
  'ENER3',
  'SANE4',
  'GROW3',
  'TECH11',
] as const;

export const DEMO_PORTFOLIO_NAME = 'Carteira Demo AporteLab';

const DEMO_UPDATED_AT = '2026-12-20T18:00:00Z';
const DEMO_CREATED_AT = '2025-01-06T12:00:00Z';

/**
 * Builds a fresh, schema-valid demo `PortfolioState`.
 *
 * - 6 assets in the portfolio (target weights sum exactly 100%)
 * - 1 watchlist asset (`TECH11`)
 * - 3 contribution sessions with 6 sample orders and a positive Caixinha
 * - 3 sample dividends (DIVIDEND, FII_YIELD, JCP at the 2026 17.5% rate)
 * - partial 60-Aportes challenge: cells 1..24 completed, 25..60 open
 */
export function createDemoPortfolioState(): PortfolioState {
  return {
    portfolio: {
      id: 'demo-portfolio',
      name: DEMO_PORTFOLIO_NAME,
      goalMode: 'percentage',
      toleranceBandPct: d('3'),
      currency: 'BRL',
      createdAt: DEMO_CREATED_AT,
      updatedAt: DEMO_UPDATED_AT,
    },
    assets: [
      {
        id: a('asset-fiip11'),
        ticker: t('FIIP11'),
        tickerHistory: [],
        name: 'Fundo Imobiliário Papel Demo',
        sector: 'FII Papel',
        assetClass: 'FII',
        status: 'portfolio',
        valuationProfile: 'FII_PAPER',
        valuationRule: {
          type: 'PVP_CAP',
          pvpCap: d('0.98'),
          proximityBandPct: d('5'),
        },
        targetWeightPct: d('20'),
        priorityOrder: 1,
        phaseGroup: 1,
        thesisNotes:
          'Fictício: fundo de papel com carteira indexada e vacância baixa.',
      },
      {
        id: a('asset-fiit11'),
        ticker: t('FIIT11'),
        tickerHistory: [],
        name: 'Fundo Imobiliário Tijolo Demo',
        sector: 'FII Tijolo',
        assetClass: 'FII',
        status: 'portfolio',
        valuationProfile: 'FII_BRICK',
        valuationRule: {
          type: 'PVP_CAP',
          pvpCap: d('1.05'),
          proximityBandPct: d('5'),
        },
        targetWeightPct: d('20'),
        priorityOrder: 2,
        phaseGroup: 1,
        thesisNotes: 'Fictício: galpões logísticos com contratos longos.',
      },
      {
        id: a('asset-bank4'),
        ticker: t('BANK4'),
        tickerHistory: [],
        name: 'Banco Demo S.A.',
        sector: 'Bancos',
        assetClass: 'STOCK',
        status: 'portfolio',
        valuationProfile: 'STOCK_DIVIDEND',
        valuationRule: {
          type: 'BAZIN',
          targetDyPct: d('6'),
          bazinBasis: 'AVG_5Y',
          proximityBandPct: d('5'),
        },
        targetWeightPct: d('20'),
        priorityOrder: 3,
        phaseGroup: 2,
        thesisNotes: 'Fictício: banco de varejo com histórico estável de proventos.',
      },
      {
        id: a('asset-ener3'),
        ticker: t('ENER3'),
        tickerHistory: [],
        name: 'Energia Demo S.A.',
        sector: 'Energia Elétrica',
        assetClass: 'STOCK',
        status: 'portfolio',
        valuationProfile: 'STOCK_DIVIDEND',
        valuationRule: {
          type: 'BAZIN',
          targetDyPct: d('7'),
          bazinBasis: 'AVG_5Y',
          proximityBandPct: d('5'),
        },
        targetWeightPct: d('15'),
        priorityOrder: 4,
        phaseGroup: 2,
        thesisNotes: 'Fictício: transmissora com receita regulada.',
      },
      {
        id: a('asset-sane4'),
        ticker: t('SANE4'),
        tickerHistory: [],
        name: 'Saneamento Demo S.A.',
        sector: 'Saneamento',
        assetClass: 'STOCK',
        status: 'portfolio',
        valuationProfile: 'STOCK_DIVIDEND',
        valuationRule: {
          type: 'MANUAL_CEILING',
          manualCeiling: d('13.50'),
          proximityBandPct: d('5'),
        },
        targetWeightPct: d('15'),
        priorityOrder: 5,
        phaseGroup: 2,
        thesisNotes: 'Fictício: concessões de água com reajuste anual.',
      },
      {
        id: a('asset-grow3'),
        ticker: t('GROW3'),
        tickerHistory: [],
        name: 'Crescimento Demo S.A.',
        sector: 'Tecnologia',
        assetClass: 'STOCK',
        status: 'portfolio',
        valuationProfile: 'STOCK_GROWTH',
        valuationRule: {
          type: 'GRAHAM',
          proximityBandPct: d('10'),
        },
        targetWeightPct: d('10'),
        priorityOrder: 6,
        phaseGroup: 3,
        thesisNotes: 'Fictício: empresa de software com reinvestimento de lucro.',
      },
      {
        id: a('asset-tech11'),
        ticker: t('TECH11'),
        tickerHistory: [],
        name: 'ETF Tecnologia Demo',
        sector: 'ETF',
        assetClass: 'ETF',
        status: 'watchlist',
        valuationProfile: 'ETF_ACCUMULATION',
        valuationRule: {
          type: 'DCA_ONLY',
          proximityBandPct: d('5'),
        },
        targetWeightPct: d('0'),
        priorityOrder: 7,
        phaseGroup: 3,
        thesisNotes: 'Fictício: ETF de acumulação observado para o próximo ciclo.',
      },
    ],
    cashLedger: [
      {
        id: 'cash-1',
        date: c('2025-01-06'),
        type: 'DEPOSIT',
        amount: d('1000.00'),
        sessionId: 'session-1',
        note: 'Aporte fictício de janeiro',
      },
      {
        id: 'cash-2',
        date: c('2025-01-06'),
        type: 'BUY_DEBIT',
        amount: d('204.50'),
        sessionId: 'session-1',
        orderId: 'order-1',
      },
      {
        id: 'cash-3',
        date: c('2025-01-06'),
        type: 'BUY_DEBIT',
        amount: d('243.30'),
        sessionId: 'session-1',
        orderId: 'order-2',
      },
      {
        id: 'cash-4',
        date: c('2025-02-10'),
        type: 'DEPOSIT',
        amount: d('1200.00'),
        sessionId: 'session-2',
        note: 'Aporte fictício de fevereiro',
      },
      {
        id: 'cash-5',
        date: c('2025-02-10'),
        type: 'BUY_DEBIT',
        amount: d('310.60'),
        sessionId: 'session-2',
        orderId: 'order-3',
      },
      {
        id: 'cash-6',
        date: c('2025-02-10'),
        type: 'BUY_DEBIT',
        amount: d('282.40'),
        sessionId: 'session-2',
        orderId: 'order-4',
      },
      {
        id: 'cash-7',
        date: c('2025-03-12'),
        type: 'DEPOSIT',
        amount: d('1500.00'),
        sessionId: 'session-3',
        note: 'Aporte fictício de março',
      },
      {
        id: 'cash-8',
        date: c('2025-03-12'),
        type: 'BUY_DEBIT',
        amount: d('295.50'),
        sessionId: 'session-3',
        orderId: 'order-5',
      },
      {
        id: 'cash-9',
        date: c('2025-03-12'),
        type: 'BUY_DEBIT',
        amount: d('144.40'),
        sessionId: 'session-3',
        orderId: 'order-6',
      },
      {
        id: 'cash-10',
        date: c('2025-06-15'),
        type: 'DIVIDEND_CREDIT',
        amount: d('45.00'),
        dividendId: 'dividend-1',
        note: 'Dividendo fictício BANK4',
      },
      {
        id: 'cash-11',
        date: c('2025-07-10'),
        type: 'DIVIDEND_CREDIT',
        amount: d('12.00'),
        dividendId: 'dividend-2',
        note: 'Rendimento fictício FIIP11',
      },
      {
        id: 'cash-12',
        date: c('2026-01-20'),
        type: 'DIVIDEND_CREDIT',
        amount: d('14.85'),
        dividendId: 'dividend-3',
        note: 'JCP fictício ENER3 (líquido)',
      },
      {
        id: 'cash-13',
        date: c('2026-09-10'),
        type: 'DIVIDEND_CREDIT',
        amount: d('12.00'),
        dividendId: 'dividend-4',
        note: 'Rendimento fictício FIIP11 (set/2026)',
      },
      {
        id: 'cash-14',
        date: c('2026-10-12'),
        type: 'DIVIDEND_CREDIT',
        amount: d('12.00'),
        dividendId: 'dividend-5',
        note: 'Rendimento fictício FIIP11 (out/2026)',
      },
      {
        id: 'cash-15',
        date: c('2026-11-10'),
        type: 'DIVIDEND_CREDIT',
        amount: d('12.00'),
        dividendId: 'dividend-6',
        note: 'Rendimento fictício FIIP11 (nov/2026)',
      },
      {
        id: 'cash-16',
        date: c('2026-12-10'),
        type: 'DIVIDEND_CREDIT',
        amount: d('12.00'),
        dividendId: 'dividend-7',
        note: 'Rendimento fictício FIIP11 (dez/2026)',
      },
    ],
    contributionSessions: [
      {
        id: 'session-1',
        date: c('2025-01-06'),
        newCashInjected: d('1000.00'),
        cashDelta: d('552.20'),
        sourceLabel: 'Salário fictício',
        orderIds: ['order-1', 'order-2'],
        challengeCellIds: [1, 2, 3],
        note: 'Primeira sessão fictícia do ciclo.',
      },
      {
        id: 'session-2',
        date: c('2025-02-10'),
        newCashInjected: d('1200.00'),
        cashDelta: d('607.00'),
        sourceLabel: 'Freela fictício',
        orderIds: ['order-3', 'order-4'],
        challengeCellIds: [4, 5, 6, 7],
      },
      {
        id: 'session-3',
        date: c('2025-03-12'),
        newCashInjected: d('1500.00'),
        cashDelta: d('1060.10'),
        sourceLabel: 'Bônus fictício',
        orderIds: ['order-5', 'order-6'],
        challengeCellIds: [8, 9, 10, 11, 12, 13, 14],
      },
    ],
    orders: [
      {
        id: 'order-1',
        assetId: a('asset-fiip11'),
        sessionId: 'session-1',
        date: c('2025-01-06'),
        side: 'BUY',
        qty: d('20'),
        unitPrice: d('10.20'),
        fees: d('0.50'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        sequence: 1,
      },
      {
        id: 'order-2',
        assetId: a('asset-bank4'),
        sessionId: 'session-1',
        date: c('2025-01-06'),
        side: 'BUY',
        qty: d('30'),
        unitPrice: d('8.10'),
        fees: d('0.30'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        sequence: 2,
      },
      {
        id: 'order-3',
        assetId: a('asset-fiit11'),
        sessionId: 'session-2',
        date: c('2025-02-10'),
        side: 'BUY',
        qty: d('25'),
        unitPrice: d('12.40'),
        fees: d('0.60'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        sequence: 3,
      },
      {
        id: 'order-4',
        assetId: a('asset-ener3'),
        sessionId: 'session-2',
        date: c('2025-02-10'),
        side: 'BUY',
        qty: d('20'),
        unitPrice: d('14.10'),
        fees: d('0.40'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        sequence: 4,
      },
      {
        id: 'order-5',
        assetId: a('asset-sane4'),
        sessionId: 'session-3',
        date: c('2025-03-12'),
        side: 'BUY',
        qty: d('25'),
        unitPrice: d('11.80'),
        fees: d('0.50'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        sequence: 5,
      },
      {
        id: 'order-6',
        assetId: a('asset-grow3'),
        sessionId: 'session-3',
        date: c('2025-03-12'),
        side: 'BUY',
        qty: d('15'),
        unitPrice: d('9.60'),
        fees: d('0.40'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        sequence: 6,
      },
    ],
    corporateActions: [],
    dividends: [
      {
        id: 'dividend-1',
        assetId: a('asset-bank4'),
        exDate: c('2025-06-02'),
        payDate: c('2025-06-15'),
        type: 'DIVIDEND',
        grossAmount: d('45.00'),
        withholdingTax: d('0'),
        netAmount: d('45.00'),
        taxRate: d('0'),
        qtyAtExDate: d('30'),
        perUnitGross: d('1.50'),
      },
      {
        id: 'dividend-2',
        assetId: a('asset-fiip11'),
        exDate: c('2025-06-30'),
        payDate: c('2025-07-10'),
        type: 'FII_YIELD',
        grossAmount: d('12.00'),
        withholdingTax: d('0'),
        netAmount: d('12.00'),
        taxRate: d('0'),
        qtyAtExDate: d('20'),
        perUnitGross: d('0.60'),
      },
      {
        id: 'dividend-3',
        assetId: a('asset-ener3'),
        exDate: c('2026-01-05'),
        payDate: c('2026-01-20'),
        type: 'JCP',
        grossAmount: d('18.00'),
        withholdingTax: d('3.15'),
        netAmount: d('14.85'),
        taxRate: d('0.175'),
        qtyAtExDate: d('20'),
        perUnitGross: d('0.90'),
      },
      {
        id: 'dividend-4',
        assetId: a('asset-fiip11'),
        exDate: c('2026-08-31'),
        payDate: c('2026-09-10'),
        type: 'FII_YIELD',
        grossAmount: d('12.00'),
        withholdingTax: d('0'),
        netAmount: d('12.00'),
        taxRate: d('0'),
        qtyAtExDate: d('20'),
        perUnitGross: d('0.60'),
      },
      {
        id: 'dividend-5',
        assetId: a('asset-fiip11'),
        exDate: c('2026-09-30'),
        payDate: c('2026-10-12'),
        type: 'FII_YIELD',
        grossAmount: d('12.00'),
        withholdingTax: d('0'),
        netAmount: d('12.00'),
        taxRate: d('0'),
        qtyAtExDate: d('20'),
        perUnitGross: d('0.60'),
      },
      {
        id: 'dividend-6',
        assetId: a('asset-fiip11'),
        exDate: c('2026-10-30'),
        payDate: c('2026-11-10'),
        type: 'FII_YIELD',
        grossAmount: d('12.00'),
        withholdingTax: d('0'),
        netAmount: d('12.00'),
        taxRate: d('0'),
        qtyAtExDate: d('20'),
        perUnitGross: d('0.60'),
      },
      {
        id: 'dividend-7',
        assetId: a('asset-fiip11'),
        exDate: c('2026-11-30'),
        payDate: c('2026-12-10'),
        type: 'FII_YIELD',
        grossAmount: d('12.00'),
        withholdingTax: d('0'),
        netAmount: d('12.00'),
        taxRate: d('0'),
        qtyAtExDate: d('20'),
        perUnitGross: d('0.60'),
      },
    ],
    challenge: {
      enabled: true,
      preset: '60_aportes',
      cycleNumber: 1,
      enforceFloorRule: true,
      cells: buildChallengeCells(),
    },
    customGoals: [
      {
        id: 'goal-demo-equity',
        title: 'Primeiro marco patrimonial demo',
        type: 'TOTAL_EQUITY',
        targetAmount: d('5000.00'),
        targetDate: c('2027-12-31'),
        note: 'Meta fictícia de acumulação no modo demonstração.',
      },
      {
        id: 'goal-demo-income',
        title: 'Renda passiva mensal demo',
        type: 'MONTHLY_PASSIVE_INCOME',
        targetAmount: d('100.00'),
        targetDate: c('2028-06-30'),
        note: 'Estimativa fictícia baseada nos proventos de 12 meses.',
      },
    ],
    appliedPatches: [],
  };
}

function buildChallengeCells(): PortfolioState['challenge']['cells'] {
  const completedSessionByCell = new Map<number, string>();
  for (const id of [1, 2, 3]) completedSessionByCell.set(id, 'session-1');
  for (const id of [4, 5, 6, 7]) completedSessionByCell.set(id, 'session-2');
  for (const id of [8, 9, 10, 11, 12, 13, 14]) completedSessionByCell.set(id, 'session-3');

  const sessionDate: Record<string, string> = {
    'session-1': '2025-01-06',
    'session-2': '2025-02-10',
    'session-3': '2025-03-12',
  };

  return Array.from({ length: 60 }, (_, index) => {
    const id = index + 1;
    const completed = id <= 24;
    const sessionId = completedSessionByCell.get(id);
    const completedDate = sessionId
      ? sessionDate[sessionId] ?? '2025-03-12'
      : '2025-04-15';

    return {
      id,
      nominalValue: d(String(id)),
      status: completed ? ('COMPLETED' as const) : ('OPEN' as const),
      ...(completed
        ? {
            actualAmount: d(String(id)),
            completedDate: c(completedDate),
            ...(sessionId ? { sessionId } : {}),
          }
        : {}),
    };
  });
}

/**
 * Static demo `MarketContext` — every quote is flagged `DEMO_FIXTURE`.
 * Nothing here is fetched from the network.
 */
export function createDemoMarketContext(): MarketContext {
  const freshness = {
    source: 'DEMO_FIXTURE' as const,
    fetchedAt: '2026-12-19T18:00:00Z',
    referenceDate: c('2026-12-19'),
    isStale: false,
    label: 'Cotação fictícia offline',
  };

  const quotes: Record<string, MarketQuote> = {
    FIIP11: {
      ticker: t('FIIP11'),
      name: 'Fundo Imobiliário Papel Demo',
      currency: 'BRL',
      price: d('10.55'),
      previousClose: d('10.48'),
      changePct: d('0.67'),
      fundamentals: {
        dy12mPct: d('9.4'),
        dpa12m: d('0.99'),
        dpaAvg5y: d('0.94'),
        pvp: d('0.94'),
      },
      freshness,
    },
    FIIT11: {
      ticker: t('FIIT11'),
      name: 'Fundo Imobiliário Tijolo Demo',
      currency: 'BRL',
      price: d('12.80'),
      previousClose: d('12.74'),
      changePct: d('0.47'),
      fundamentals: {
        dy12mPct: d('7.8'),
        dpa12m: d('1.00'),
        dpaAvg5y: d('0.96'),
        pvp: d('1.01'),
      },
      freshness,
    },
    BANK4: {
      ticker: t('BANK4'),
      name: 'Banco Demo S.A.',
      currency: 'BRL',
      price: d('8.42'),
      previousClose: d('8.35'),
      changePct: d('0.84'),
      fundamentals: {
        dy12mPct: d('6.9'),
        dpa12m: d('0.58'),
        dpaAvg5y: d('0.55'),
        pvp: d('0.88'),
        lpa: d('1.10'),
        vpa: d('9.57'),
      },
      freshness,
    },
    ENER3: {
      ticker: t('ENER3'),
      name: 'Energia Demo S.A.',
      currency: 'BRL',
      price: d('14.60'),
      previousClose: d('14.72'),
      changePct: d('-0.82'),
      fundamentals: {
        dy12mPct: d('7.4'),
        dpa12m: d('1.08'),
        dpaAvg5y: d('1.02'),
        pvp: d('1.12'),
        lpa: d('1.45'),
        vpa: d('13.04'),
      },
      freshness,
    },
    SANE4: {
      ticker: t('SANE4'),
      name: 'Saneamento Demo S.A.',
      currency: 'BRL',
      price: d('12.05'),
      previousClose: d('11.98'),
      changePct: d('0.58'),
      fundamentals: {
        dy12mPct: d('5.1'),
        dpa12m: d('0.61'),
        dpaAvg5y: d('0.58'),
        pvp: d('1.05'),
        lpa: d('0.92'),
        vpa: d('11.48'),
      },
      freshness,
    },
    GROW3: {
      ticker: t('GROW3'),
      name: 'Crescimento Demo S.A.',
      currency: 'BRL',
      price: d('9.90'),
      previousClose: d('9.75'),
      changePct: d('1.54'),
      fundamentals: {
        dy12mPct: d('0.8'),
        dpa12m: d('0.08'),
        pvp: d('2.40'),
        lpa: d('0.36'),
        vpa: d('4.13'),
        roePct: d('8.7'),
      },
      freshness,
    },
    TECH11: {
      ticker: t('TECH11'),
      name: 'ETF Tecnologia Demo',
      currency: 'BRL',
      price: d('11.20'),
      previousClose: d('11.08'),
      changePct: d('1.08'),
      fundamentals: {
        pvp: d('1.08'),
      },
      freshness,
    },
  };

  const macro: MacroSnapshot = {
    ibov: {
      symbol: 'IBOV',
      label: 'Ibovespa',
      value: d('128450.32'),
      unit: 'POINTS',
      changePct: d('0.42'),
      referenceDate: c('2026-12-19'),
    },
    ifix: {
      symbol: 'IFIX',
      label: 'IFIX (via ETF fictício)',
      value: d('3210.45'),
      unit: 'POINTS',
      changePct: d('0.18'),
      referenceDate: c('2026-12-19'),
      isProxy: true,
      proxyLabel: 'Proxy fictício de IFIX',
    },
    sp500: {
      symbol: 'SP500',
      label: 'S&P 500',
      value: d('5840.12'),
      unit: 'POINTS',
      changePct: d('0.31'),
      referenceDate: c('2026-12-19'),
    },
    usdBrl: {
      symbol: 'USDBRL',
      label: 'Dólar (USD/BRL)',
      value: d('5.42'),
      unit: 'BRL',
      changePct: d('-0.21'),
      referenceDate: c('2026-12-19'),
    },
    selic: {
      symbol: 'SELIC',
      label: 'Selic meta',
      value: d('12.25'),
      unit: 'PCT_AA',
      referenceDate: c('2026-12-17'),
    },
    cdi: {
      symbol: 'CDI',
      label: 'CDI',
      value: d('12.15'),
      unit: 'PCT_AA',
      referenceDate: c('2026-12-19'),
    },
    ipcaMonthly: {
      symbol: 'IPCA_M',
      label: 'IPCA mensal',
      value: d('0.28'),
      unit: 'PCT_MONTHLY',
      referenceDate: c('2026-11-30'),
    },
    ipca12m: {
      symbol: 'IPCA_12M',
      label: 'IPCA 12 meses',
      value: d('4.12'),
      unit: 'PCT_12M',
      referenceDate: c('2026-11-30'),
    },
    freshness,
  };

  const fiiCvm: Record<string, FiiCvmRecord> = {
    FIIP11: {
      ticker: t('FIIP11'),
      cnpj: '00.000.000/0001-11',
      name: 'Fundo Imobiliário Papel Demo',
      segment: 'Papel',
      vpPerShare: d('11.22'),
      netEquity: d('112200000.00'),
      sharesIssued: d('10000000'),
      dataBaseVP: c('2026-11-30'),
      freshness,
    },
    FIIT11: {
      ticker: t('FIIT11'),
      cnpj: '00.000.000/0001-12',
      name: 'Fundo Imobiliário Tijolo Demo',
      segment: 'Tijolo',
      vpPerShare: d('12.67'),
      netEquity: d('190050000.00'),
      sharesIssued: d('15000000'),
      dataBaseVP: c('2026-11-30'),
      freshness,
    },
  };

  return {
    quotes,
    fiiCvm,
    macro,
    asOfDate: c('2026-12-19'),
  };
}
