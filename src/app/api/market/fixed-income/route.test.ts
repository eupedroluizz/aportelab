import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { GET } from './route';

const mockFetchTesouro = vi.hoisted(() => vi.fn());

vi.mock('@/lib/market/providers/snapshot-cdn', () => ({
  fetchTesouroDiretoFromCdn: mockFetchTesouro,
}));

function dataset(records: Record<string, unknown>) {
  return { generatedAt: '2026-12-19T18:00:00Z', records };
}

const UNAVAILABLE_BODY = {
  error: {
    code: 'TESOURO_UNAVAILABLE',
    message:
      'Dados ao vivo do Tesouro Direto indisponíveis no momento. Sua carteira local continua intacta; se o problema persistir, reporte no suporte.',
  },
};

describe('/api/market/fixed-income', () => {
  beforeEach(() => {
    mockFetchTesouro.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns HTTP 503 + Cache-Control: no-store + TESOURO_UNAVAILABLE when CDN returns null', async () => {
    mockFetchTesouro.mockResolvedValue(null);

    const res = await GET();

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(body).toEqual(UNAVAILABLE_BODY);
  });

  it('returns HTTP 503 when CDN returns an empty dataset', async () => {
    mockFetchTesouro.mockResolvedValue(dataset({}));

    const res = await GET();

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(body.error.code).toBe('TESOURO_UNAVAILABLE');
  });

  it('does not serve any hardcoded/invented seed outside demo mode', async () => {
    mockFetchTesouro.mockResolvedValue(null);

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.error.code).toBe('TESOURO_UNAVAILABLE');
    expect(JSON.stringify(body)).not.toContain('TESOURO_SELIC_2029');
    expect(JSON.stringify(body)).not.toContain('2026-12-19');
  });

  it('returns HTTP 200 with the CDN dataset when it is available', async () => {
    mockFetchTesouro.mockResolvedValue(
      dataset({
        TESOURO_SELIC_2029: {
          code: 'TESOURO_SELIC_2029',
          title: 'Tesouro Selic 2029',
          maturityDate: '2029-03-01',
          buyPrice: '16420.50',
          sellPrice: '16405.20',
          buyRatePct: '0.10',
          sellRatePct: '0.11',
          referenceDate: '2026-12-19',
          freshness: {
            source: 'CDN',
            fetchedAt: '2026-12-19T18:00:00Z',
            referenceDate: '2026-12-19',
            isStale: false,
            label: 'CDN',
          },
        },
      }),
    );

    const res = await GET();

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.records).toHaveProperty('TESOURO_SELIC_2029');
  });
});
