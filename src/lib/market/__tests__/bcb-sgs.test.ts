import { describe, expect, it } from 'vitest';
import {
  annualizeDailyBcbRate,
  buildBcbSeriesUrl,
  compoundMonthlySeriesPct,
  fetchBcbSeries,
  fetchBrasilApiTaxas,
  fetchIbgeIpcaFallback,
  formatBcbDate,
  parseBcbDate,
  splitDateWindowByYears,
} from '../providers/bcb-sgs';
import { createMockFetch, d, dt, fakeJsonResponse, FIXED_NOW } from './helpers';

describe('bcb-sgs provider', () => {
  it('parses dd/MM/yyyy into canonical CivilDate YYYY-MM-DD', () => {
    expect(parseBcbDate('05/12/2026')).toBe('2026-12-05');
    expect(parseBcbDate('01/01/2024')).toBe('2024-01-01');
    expect(formatBcbDate(dt('2026-12-05'))).toBe('05/12/2026');
    expect(() => parseBcbDate('2026-12-05')).toThrow();
    expect(() => parseBcbDate('31/02/2026')).toThrow();
  });

  it('splits long ranges into chunks of at most 10 years', () => {
    const windows = splitDateWindowByYears(
      dt('2014-01-01'),
      dt('2026-12-24'),
    );
    expect(windows).toEqual([
      { start: '2014-01-01', end: '2023-12-31' },
      { start: '2024-01-01', end: '2026-12-24' },
    ]);
    for (const window of windows) {
      expect(window.end < dt(`${Number(window.start.slice(0, 4)) + 10}${window.start.slice(4)}`)).toBe(true);
    }

    const leap = splitDateWindowByYears(dt('2016-02-29'), dt('2026-03-05'));
    expect(leap[0]).toEqual({ start: '2016-02-29', end: '2026-02-27' });
    expect(leap[1]).toEqual({ start: '2026-02-28', end: '2026-03-05' });
  });

  it('builds allowlisted BCB URLs with encoded dates via new URL()', () => {
    const url = buildBcbSeriesUrl(
      '432',
      dt('2024-01-01'),
      dt('2026-12-24'),
    );
    expect(url.origin).toBe('https://api.bcb.gov.br');
    expect(url.pathname).toBe('/dados/serie/bcdata.sgs.432/dados');
    expect(url.searchParams.get('formato')).toBe('json');
    expect(url.searchParams.get('dataInicial')).toBe('01/01/2024');
    expect(url.searchParams.get('dataFinal')).toBe('24/12/2026');
    expect(() =>
      buildBcbSeriesUrl('9999', dt('2024-01-01'), dt('2024-02-01')),
    ).toThrow();
  });

  it('chunks >10y requests (never HTTP 406), sorts ascending and filters future dates for 432', async () => {
    const requestedUrls: string[] = [];
    const fetchImpl = createMockFetch((rawUrl) => {
      const url = new URL(rawUrl);
      requestedUrls.push(rawUrl);
      const start = url.searchParams.get('dataInicial') ?? '';
      const end = url.searchParams.get('dataFinal') ?? '';
      // Simulate BCB HTTP 406 whenever a window exceeds 10 years.
      const [sd, sm, sy] = start.split('/').map(Number) as [number, number, number];
      const [ed, em, ey] = end.split('/').map(Number) as [number, number, number];
      const startDate = new Date(Date.UTC(sy, sm - 1, sd));
      const endDate = new Date(Date.UTC(ey, em - 1, ed));
      if (endDate.getTime() - startDate.getTime() > 10 * 365.25 * 86400000) {
        return fakeJsonResponse({ error: 'window too long' }, 406);
      }
      if (start === '01/01/2014') {
        return fakeJsonResponse([
          { data: '02/01/2023', valor: '13.75' },
          { data: '03/01/2014', valor: '10.00' },
          { data: '15/06/2019', valor: '6.00' },
        ]);
      }
      return fakeJsonResponse([
        { data: '25/12/2026', valor: '99.00' },
        { data: '24/12/2026', valor: '15.00' },
        { data: '01/01/2024', valor: '11.75' },
      ]);
    });

    const points = await fetchBcbSeries({
      series: '432',
      startDate: dt('2014-01-01'),
      endDate: dt('2026-12-24'),
      now: FIXED_NOW,
      fetchImpl,
    });

    expect(requestedUrls).toHaveLength(2);
    expect(points.map((point) => point.date)).toEqual([
      '2014-01-03',
      '2019-06-15',
      '2023-01-02',
      '2024-01-01',
      '2026-12-24',
    ]);
    expect(points.some((point) => point.date === '2026-12-25')).toBe(false);
    expect(points[points.length - 1]?.value).toBe('15');
  });

  it('always sorts out-of-order 4389 points ascending', async () => {
    const fetchImpl = createMockFetch(() =>
      fakeJsonResponse([
        { data: '20/12/2026', valor: '14.95' },
        { data: '18/12/2026', valor: '14.90' },
        { data: '19/12/2026', valor: '14.91' },
      ]),
    );
    const points = await fetchBcbSeries({
      series: '4389',
      startDate: dt('2026-12-01'),
      endDate: dt('2026-12-24'),
      now: FIXED_NOW,
      fetchImpl,
    });
    expect(points).toEqual([
      { date: '2026-12-18', value: '14.9' },
      { date: '2026-12-19', value: '14.91' },
      { date: '2026-12-20', value: '14.95' },
    ]);
  });

  it('rejects series outside the BCB allowlist', async () => {
    const fetchImpl = createMockFetch(() => fakeJsonResponse([]));
    await expect(
      fetchBcbSeries({
        series: '9999',
        startDate: dt('2026-01-01'),
        endDate: dt('2026-02-01'),
        fetchImpl,
      }),
    ).rejects.toThrow();
  });

  it('annualizes series 12 daily rates and compounds monthly series', () => {
    expect(annualizeDailyBcbRate(d('0'))).toBe('0');
    const annual = Number(annualizeDailyBcbRate(d('0.05')));
    expect(annual).toBeCloseTo((Math.pow(1.0005, 252) - 1) * 100, 2);
    const compounded = compoundMonthlySeriesPct(
      Array.from({ length: 12 }, () => d('0.5')),
    );
    expect(compounded).not.toBeNull();
    expect(Number(compounded)).toBeCloseTo((Math.pow(1.005, 12) - 1) * 100, 2);
  });

  it('parses BrasilAPI taxas and IBGE SIDRA 1737 IPCA fallbacks', async () => {
    const taxasFetch = createMockFetch(() =>
      fakeJsonResponse([
        { nome: 'Selic', valor: 15 },
        { nome: 'CDI', valor: 14.9 },
      ]),
    );
    const taxas = await fetchBrasilApiTaxas(taxasFetch);
    expect(taxas.selic).toBe('15');
    expect(taxas.cdi).toBe('14.9');

    const serie: Record<string, string> = {};
    for (let month = 1; month <= 12; month += 1) {
      serie[`2026${String(month).padStart(2, '0')}`] = '0.50';
    }
    const ibgeFetch = createMockFetch(() =>
      fakeJsonResponse([
        {
          id: '63',
          resultados: [
            {
              classificacoes: [],
              series: [{ localidade: { id: '1' }, serie }],
            },
          ],
        },
      ]),
    );
    const ibge = await fetchIbgeIpcaFallback(ibgeFetch);
    expect(ibge.monthlySeries).toHaveLength(12);
    expect(ibge.monthlySeries[0]).toEqual({
      date: '2026-01-01',
      value: '0.5',
    });
    expect(ibge.last12mPct).not.toBeNull();
    expect(Number(ibge.last12mPct)).toBeCloseTo(
      (Math.pow(1.005, 12) - 1) * 100,
      2,
    );
  });
});
