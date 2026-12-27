import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';

import {
  WEEKDAY_LABELS,
  buildAnnualSummary,
  buildConfirmedEntries,
  buildProjectedEntries,
  civilDateWeekdayColumn,
  entryEffectiveDate,
  estimateMonthlyIncome,
  estimateMonthlyIncomeFromPublicDpa,
  filterCalendarEntries,
  filterEntriesForMonth,
  getCalendarMonthGrid,
  medianPerUnitLast12m,
  monthlyPerUnitFromPublicDpa,
  summarizeAnnualRows,
  summarizeEntries,
  summarizeMonth,
  type DividendCalendarEntry,
} from '@/components/calendar/dividend-estimates';
import type {
  AssetClass,
  AssetId,
  CivilDate,
  DecimalString,
  DividendEvent,
  TickerSymbol,
} from '@/lib/domain/types';

const d = (value: string): DecimalString => value as DecimalString;
const c = (value: string): CivilDate => value as CivilDate;
const t = (value: string): TickerSymbol => value as TickerSymbol;
const a = (value: string): AssetId => value as AssetId;

function makeEntry(
  overrides: Partial<DividendCalendarEntry> &
    Pick<DividendCalendarEntry, 'ticker' | 'date' | 'amount' | 'status'>,
): DividendCalendarEntry {
  return {
    assetId: overrides.assetId ?? overrides.ticker.toLowerCase(),
    ...overrides,
  };
}

const ENTRIES: DividendCalendarEntry[] = [
  makeEntry({
    assetId: 'asset-fiip11',
    ticker: 'FIIP11',
    assetClass: 'FII',
    date: '2026-12-15',
    exDate: '2026-12-01',
    amount: '10.00',
    status: 'Confirmado',
  }),
  makeEntry({
    assetId: 'asset-bank4',
    ticker: 'BANK4',
    assetClass: 'STOCK',
    date: '2026-12-20',
    exDate: '2026-11-28',
    amount: '5.50',
    status: 'Confirmado',
  }),
  makeEntry({
    assetId: 'asset-fiit11',
    ticker: 'FIIT11',
    assetClass: 'FII',
    date: '2026-12-10',
    amount: '8.25',
    status: 'Projetado',
  }),
  makeEntry({
    assetId: 'asset-ener3',
    ticker: 'ENER3',
    assetClass: 'STOCK',
    date: '2026-11-05',
    exDate: '2026-11-01',
    amount: '3.00',
    status: 'Projetado',
  }),
  makeEntry({
    assetId: 'asset-etfx',
    ticker: 'ETFX',
    assetClass: 'ETF',
    date: '2026-12-22',
    amount: '1.00',
    status: 'Confirmado',
  }),
];

function makeDividend(
  overrides: Partial<DividendEvent> & Pick<DividendEvent, 'payDate' | 'perUnitGross'>,
): DividendEvent {
  return {
    id: overrides.id ?? `div-${overrides.payDate}`,
    assetId: overrides.assetId ?? a('asset-fiip11'),
    type: 'FII_YIELD',
    grossAmount: d('10.00'),
    withholdingTax: d('0.00'),
    netAmount: d('10.00'),
    taxRate: d('0.00'),
    qtyAtExDate: d('10'),
    ...overrides,
  };
}

describe('DividendCalendar weekday grid alignment (civil-date safe)', () => {
  it('exposes exactly 7 weekday labels starting DOM with SEG included', () => {
    expect(WEEKDAY_LABELS).toHaveLength(7);
    expect(WEEKDAY_LABELS).toEqual([
      'DOM',
      'SEG',
      'TER',
      'QUA',
      'QUI',
      'SEX',
      'SÁB',
    ]);
  });

  it('places 2026-12-01 (Tuesday) at column 2 and 2026-11-01 (Sunday) at column 0', () => {
    const december = getCalendarMonthGrid('2026-12');
    expect(december).not.toBeNull();
    expect(december?.leadingBlanks).toBe(2);
    expect(december?.firstWeekdayIndex).toBe(2);
    expect(december?.firstWeekdayLabel).toBe('TER');
    expect(december?.daysInMonth).toBe(31);
    expect(december?.weekdayLabels).toEqual(WEEKDAY_LABELS);

    const november = getCalendarMonthGrid('2026-11');
    expect(november).not.toBeNull();
    expect(november?.leadingBlanks).toBe(0);
    expect(november?.firstWeekdayIndex).toBe(0);
    expect(november?.firstWeekdayLabel).toBe('DOM');
    expect(november?.daysInMonth).toBe(30);
  });

  it('derives weekday columns from pure civil epoch math (never Date parsing)', () => {
    expect(civilDateWeekdayColumn('2026-12-01')).toBe(2);
    expect(civilDateWeekdayColumn('2026-11-01')).toBe(0);
    expect(civilDateWeekdayColumn('2026-01-01')).toBe(4);
    expect(civilDateWeekdayColumn('2026-12-26')).toBe(6);
    expect(civilDateWeekdayColumn('2026-02-30')).toBeNull();

    const january = getCalendarMonthGrid('2026-01');
    expect(january?.leadingBlanks).toBe(4);
    expect(january?.firstWeekdayLabel).toBe('QUI');
    expect(january?.daysInMonth).toBe(31);
  });

  it('handles leap years and rejects malformed month keys', () => {
    expect(getCalendarMonthGrid('2028-02')?.daysInMonth).toBe(29);
    expect(getCalendarMonthGrid('2026-02')?.daysInMonth).toBe(28);
    expect(getCalendarMonthGrid('2026-13')).toBeNull();
    expect(getCalendarMonthGrid('2026-00')).toBeNull();
    expect(getCalendarMonthGrid('2026-1')).toBeNull();
    expect(getCalendarMonthGrid('banana')).toBeNull();
  });

  it('aligns every day of 2026-12 into its 7-column row', () => {
    const grid = getCalendarMonthGrid('2026-12');
    expect(grid).not.toBeNull();
    const columnOfDay = (day: number) =>
      ((grid?.leadingBlanks ?? 0) + day - 1) % 7;
    // 2026-12-01 is Tuesday (TER = 2); 2026-12-06 is Sunday (DOM = 0).
    expect(columnOfDay(1)).toBe(2);
    expect(columnOfDay(6)).toBe(0);
    expect(columnOfDay(31)).toBe(4);
  });
});

describe('DividendCalendar filters (date mode + asset class)', () => {
  it('filters by payment date vs Data-Com (ex-date) month', () => {
    const decemberPayment = filterEntriesForMonth(ENTRIES, '2026-12', {
      mode: 'payment',
    });
    expect(decemberPayment.map((entry) => entry.ticker)).toEqual([
      'FIIT11',
      'FIIP11',
      'BANK4',
      'ETFX',
    ]);

    const decemberExDate = filterEntriesForMonth(ENTRIES, '2026-12', {
      mode: 'exDate',
    });
    // BANK4 ex-date is 2026-11-28; FIIT11/ETFX have no exDate and fall back to pay date.
    expect(decemberExDate.map((entry) => entry.ticker)).toEqual([
      'FIIP11',
      'FIIT11',
      'ETFX',
    ]);

    const novemberExDate = filterEntriesForMonth(ENTRIES, '2026-11', {
      mode: 'exDate',
    });
    expect(novemberExDate.map((entry) => entry.ticker)).toEqual([
      'ENER3',
      'BANK4',
    ]);

    const novemberPayment = filterEntriesForMonth(ENTRIES, '2026-11', {
      mode: 'payment',
    });
    expect(novemberPayment.map((entry) => entry.ticker)).toEqual(['ENER3']);

    expect(entryEffectiveDate(ENTRIES[1]!, 'payment')).toBe('2026-12-20');
    expect(entryEffectiveDate(ENTRIES[1]!, 'exDate')).toBe('2026-11-28');
    expect(entryEffectiveDate(ENTRIES[2]!, 'exDate')).toBe('2026-12-10');
  });

  it('filters Todos / FIIs / Ações', () => {
    expect(filterCalendarEntries(ENTRIES, { classFilter: 'all' })).toHaveLength(
      5,
    );
    expect(
      filterCalendarEntries(ENTRIES, { classFilter: 'fii' }).map(
        (entry) => entry.ticker,
      ),
    ).toEqual(['FIIP11', 'FIIT11']);
    expect(
      filterCalendarEntries(ENTRIES, { classFilter: 'stock' }).map(
        (entry) => entry.ticker,
      ),
    ).toEqual(['BANK4', 'ENER3']);

    const decemberFiis = filterEntriesForMonth(ENTRIES, '2026-12', {
      mode: 'payment',
      classFilter: 'fii',
    });
    expect(decemberFiis.map((entry) => entry.ticker)).toEqual([
      'FIIT11',
      'FIIP11',
    ]);

    const decemberStocks = filterEntriesForMonth(ENTRIES, '2026-12', {
      mode: 'payment',
      classFilter: 'stock',
    });
    expect(decemberStocks.map((entry) => entry.ticker)).toEqual(['BANK4']);

    const novemberStocksEx = filterEntriesForMonth(ENTRIES, '2026-11', {
      mode: 'exDate',
      classFilter: 'stock',
    });
    expect(novemberStocksEx.map((entry) => entry.ticker)).toEqual([
      'ENER3',
      'BANK4',
    ]);

    const novemberFiisEx = filterEntriesForMonth(ENTRIES, '2026-11', {
      mode: 'exDate',
      classFilter: 'fii',
    });
    expect(novemberFiisEx).toEqual([]);
  });
});

describe('DividendCalendar monthly and annual totals', () => {
  it('sums Confirmado + Projetado with exact decimal arithmetic', () => {
    const totals = summarizeEntries(ENTRIES);
    expect(totals).toEqual({
      confirmed: '16.50',
      projected: '11.25',
      total: '27.75',
      count: 5,
    });

    const decimalSafety = summarizeEntries([
      makeEntry({
        ticker: 'A11',
        date: '2026-12-01',
        amount: '0.1',
        status: 'Confirmado',
      }),
      makeEntry({
        ticker: 'B11',
        date: '2026-12-02',
        amount: '0.2',
        status: 'Confirmado',
      }),
    ]);
    expect(decimalSafety.confirmed).toBe('0.30');
    expect(decimalSafety.total).toBe('0.30');
    expect(decimalSafety.projected).toBe('0.00');
  });

  it('computes the selected month total for Confirmado + Projetado', () => {
    expect(summarizeMonth(ENTRIES, '2026-12', { mode: 'payment' })).toEqual({
      confirmed: '16.50',
      projected: '8.25',
      total: '24.75',
      count: 4,
    });
    expect(
      summarizeMonth(ENTRIES, '2026-12', {
        mode: 'payment',
        classFilter: 'fii',
      }),
    ).toEqual({
      confirmed: '10.00',
      projected: '8.25',
      total: '18.25',
      count: 2,
    });
    expect(summarizeMonth(ENTRIES, '2026-09', { mode: 'payment' })).toEqual({
      confirmed: '0.00',
      projected: '0.00',
      total: '0.00',
      count: 0,
    });
  });

  it('builds the 12-month annual summary for the selected year and filters', () => {
    const rows = buildAnnualSummary(ENTRIES, 2026, { mode: 'payment' });
    expect(rows).toHaveLength(12);
    expect(rows[0]?.monthKey).toBe('2026-01');
    expect(rows[11]?.monthKey).toBe('2026-12');
    expect(rows[11]).toMatchObject({
      month: 12,
      confirmed: '16.50',
      projected: '8.25',
      total: '24.75',
      count: 4,
    });
    expect(rows[10]).toMatchObject({
      month: 11,
      confirmed: '0.00',
      projected: '3.00',
      total: '3.00',
      count: 1,
    });
    // Months outside 2026 are not included.
    expect(summarizeAnnualRows(rows)).toEqual({
      confirmed: '16.50',
      projected: '11.25',
      total: '27.75',
      count: 5,
    });

    const fiiRows = buildAnnualSummary(ENTRIES, 2026, {
      mode: 'payment',
      classFilter: 'fii',
    });
    expect(fiiRows[11]).toMatchObject({
      confirmed: '10.00',
      projected: '8.25',
      total: '18.25',
      count: 2,
    });
    expect(summarizeAnnualRows(fiiRows).total).toBe('18.25');

    const exDateRows = buildAnnualSummary(ENTRIES, 2026, {
      mode: 'exDate',
      classFilter: 'all',
    });
    expect(exDateRows[10]).toMatchObject({
      confirmed: '5.50',
      projected: '3.00',
      total: '8.50',
      count: 2,
    });
    expect(exDateRows[11]).toMatchObject({
      confirmed: '11.00',
      projected: '8.25',
      total: '19.25',
      count: 3,
    });
  });
});

describe('Dividend entry builders and projections', () => {
  it('maps recorded dividends into confirmed entries with ex-date and class', () => {
    const dividends: DividendEvent[] = [
      makeDividend({
        id: 'div-1',
        assetId: a('asset-fiip11'),
        payDate: c('2026-12-15'),
        exDate: c('2026-12-01'),
        netAmount: d('12.00'),
      }),
    ];
    const entries = buildConfirmedEntries(
      dividends,
      () => 'FIIP11',
      () => 'FII',
    );
    expect(entries).toEqual([
      {
        date: '2026-12-15',
        exDate: '2026-12-01',
        status: 'Confirmado',
        assetId: 'asset-fiip11',
        ticker: 'FIIP11',
        assetClass: 'FII',
        amount: '12.00',
      },
    ]);
  });

  it('computes the median per-unit amount over the last 12 months', () => {
    const dividends: DividendEvent[] = [
      makeDividend({
        id: 'div-1',
        payDate: c('2026-10-10'),
        perUnitGross: d('0.80'),
      }),
      makeDividend({
        id: 'div-2',
        payDate: c('2026-11-10'),
        perUnitGross: d('1.00'),
      }),
      makeDividend({
        id: 'div-3',
        payDate: c('2026-12-10'),
        perUnitGross: d('0.90'),
      }),
      makeDividend({
        id: 'old',
        payDate: c('2025-01-10'),
        perUnitGross: d('9.99'),
      }),
    ];
    const median = medianPerUnitLast12m(dividends, '2026-12-26');
    expect(median?.toFixed(2)).toBe('0.90');
  });

  it('projects future months on the typical payment day with the asset class', () => {
    const dividends: DividendEvent[] = [
      makeDividend({
        id: 'div-1',
        payDate: c('2026-09-10'),
        perUnitGross: d('1.00'),
      }),
      makeDividend({
        id: 'div-2',
        payDate: c('2026-10-10'),
        perUnitGross: d('1.00'),
      }),
      makeDividend({
        id: 'div-3',
        payDate: c('2026-11-10'),
        perUnitGross: d('1.00'),
      }),
    ];
    const projected = buildProjectedEntries(
      [
        {
          assetId: 'asset-fiip11',
          ticker: 'FIIP11',
          qty: '100',
          dividends,
          assetClass: 'FII',
        },
      ],
      [],
      '2026-11-15',
      3,
    );
    expect(projected.map((entry) => entry.date)).toEqual([
      '2026-12-10',
      '2027-01-10',
    ]);
    expect(projected[0]).toMatchObject({
      status: 'Projetado',
      ticker: 'FIIP11',
      assetClass: 'FII',
      amount: '100.00',
    });
  });

  it('skips projecting a month that already has a confirmed payment for the asset', () => {
    const dividends: DividendEvent[] = [
      makeDividend({
        id: 'div-1',
        payDate: c('2026-10-10'),
        perUnitGross: d('1.00'),
      }),
      makeDividend({
        id: 'div-2',
        payDate: c('2026-11-10'),
        perUnitGross: d('1.00'),
      }),
    ];
    const confirmed: DividendCalendarEntry[] = [
      makeEntry({
        assetId: 'asset-fiip11',
        ticker: 'FIIP11',
        assetClass: 'FII',
        date: '2026-12-10',
        amount: '100.00',
        status: 'Confirmado',
      }),
    ];
    const projected = buildProjectedEntries(
      [
        {
          assetId: 'asset-fiip11',
          ticker: 'FIIP11',
          qty: '100',
          dividends,
          assetClass: 'FII',
        },
      ],
      confirmed,
      '2026-11-15',
      3,
    );
    expect(projected.map((entry) => entry.date)).toEqual(['2027-01-10']);
  });
});

describe('FII public market fallback estimation', () => {
  it('converts public dpa12m into a monthly per-unit estimate', () => {
    expect(monthlyPerUnitFromPublicDpa('1.20')?.toFixed(2)).toBe('0.10');
    expect(monthlyPerUnitFromPublicDpa('0')).toBeNull();
    expect(monthlyPerUnitFromPublicDpa(null)).toBeNull();
    expect(monthlyPerUnitFromPublicDpa('not-a-number')).toBeNull();
  });

  it('estimates monthly income as qty × dpa12m / 12 with exact decimals', () => {
    expect(estimateMonthlyIncome(new Decimal('0.10'), '50')?.toFixed(2)).toBe(
      '5.00',
    );
    expect(
      estimateMonthlyIncomeFromPublicDpa('1.20', '50')?.toFixed(2),
    ).toBe('5.00');
    expect(estimateMonthlyIncomeFromPublicDpa('1.00', '3')?.toFixed(2)).toBe(
      '0.25',
    );
    expect(estimateMonthlyIncomeFromPublicDpa('1.20', '0')).toBeNull();
    expect(estimateMonthlyIncomeFromPublicDpa('1.20', '')).toBeNull();
    expect(estimateMonthlyIncomeFromPublicDpa('0', '50')).toBeNull();
    expect(estimateMonthlyIncome(null, '50')).toBeNull();
  });
});

describe('calendar asset class typing', () => {
  it('accepts FII and STOCK asset classes used by the filters', () => {
    const classes: AssetClass[] = ['FII', 'STOCK'];
    expect(classes).toEqual(['FII', 'STOCK']);
    expect(t('FIIP11')).toBe('FIIP11');
  });
});
