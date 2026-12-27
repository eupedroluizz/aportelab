import type { Page, Route } from '@playwright/test';

import {
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
} from '@/lib/domain/types';
import type {
  AssetHistorySeries,
  DataFreshnessMeta,
  FiiCvmDataset,
  MarketQuote,
  MarketQuotesMap,
} from '@/lib/market/contracts';
import { createDemoMarketContext } from '@/lib/storage/demo-fixtures';
import { getSeedB3Catalog } from '@/lib/market/b3-catalog-seed';

const MOCK_FETCHED_AT = '2026-12-19T18:00:00Z';
const MOCK_REF_DATE = asCivilDate('2026-12-19');

const MOCK_FRESHNESS: DataFreshnessMeta = {
  source: 'ETL_SNAPSHOT',
  fetchedAt: MOCK_FETCHED_AT,
  referenceDate: MOCK_REF_DATE,
  isStale: false,
  label: 'Mock determinístico E2E',
};

/**
 * Deterministic mock quotes for user-mode tests (plus all fictional Demo tickers).
 * Never triggers external network calls.
 */
const EXTRA_MOCK_QUOTES: MarketQuotesMap = {
  ITSA4: {
    ticker: asTickerSymbol('ITSA4'),
    name: 'Itausa Demo PN',
    currency: 'BRL',
    price: asDecimalString('12.50'),
    previousClose: asDecimalString('12.40'),
    changePct: asDecimalString('0.81'),
    fundamentals: {
      dy12mPct: asDecimalString('8.2'),
      dpa12m: asDecimalString('1.02'),
      dpaAvg5y: asDecimalString('0.90'),
      pvp: asDecimalString('1.15'),
      lpa: asDecimalString('1.45'),
      vpa: asDecimalString('10.87'),
    },
    freshness: MOCK_FRESHNESS,
  },
  MXRF11: {
    ticker: asTickerSymbol('MXRF11'),
    name: 'Maxi Renda Mock FII',
    currency: 'BRL',
    price: asDecimalString('10.00'),
    previousClose: asDecimalString('9.95'),
    changePct: asDecimalString('0.50'),
    fundamentals: {
      dy12mPct: asDecimalString('11.4'),
      dpa12m: asDecimalString('1.14'),
      pvp: asDecimalString('1.01'),
    },
    freshness: MOCK_FRESHNESS,
  },
  BBAS3: {
    ticker: asTickerSymbol('BBAS3'),
    name: 'Banco Mock ON',
    currency: 'BRL',
    price: asDecimalString('24.00'),
    previousClose: asDecimalString('23.80'),
    changePct: asDecimalString('0.84'),
    fundamentals: {
      dy12mPct: asDecimalString('9.1'),
      dpa12m: asDecimalString('2.18'),
      dpaAvg5y: asDecimalString('1.95'),
      pvp: asDecimalString('0.82'),
      lpa: asDecimalString('5.80'),
      vpa: asDecimalString('29.27'),
    },
    freshness: MOCK_FRESHNESS,
  },
};

function buildMockQuote(ticker: string): MarketQuote {
  const demoContext = createDemoMarketContext();
  const normalized = ticker.trim().toUpperCase();
  const existing =
    EXTRA_MOCK_QUOTES[normalized] ?? demoContext.quotes[normalized];
  if (existing) {
    return existing;
  }

  return {
    ticker: asTickerSymbol(normalized),
    name: `${normalized} Mock`,
    currency: 'BRL',
    price: asDecimalString('20.00'),
    previousClose: asDecimalString('19.80'),
    changePct: asDecimalString('1.01'),
    fundamentals: {
      dy12mPct: asDecimalString('6.5'),
      dpa12m: asDecimalString('1.30'),
      dpaAvg5y: asDecimalString('1.20'),
      pvp: asDecimalString('1.00'),
      lpa: asDecimalString('2.10'),
      vpa: asDecimalString('20.00'),
    },
    freshness: MOCK_FRESHNESS,
  };
}

function buildMockHistory(ticker: string): AssetHistorySeries {
  const normalized = ticker.trim().toUpperCase();
  const quote = buildMockQuote(normalized);
  const basePrice = Number(quote.price);
  const prevPrice = Number(quote.previousClose ?? quote.price);

  return {
    ticker: asTickerSymbol(normalized),
    interval: '1d',
    bars: [
      {
        date: asCivilDate('2026-12-10'),
        open: asDecimalString(prevPrice.toFixed(2)),
        high: asDecimalString((basePrice * 1.01).toFixed(2)),
        low: asDecimalString((prevPrice * 0.99).toFixed(2)),
        close: asDecimalString(prevPrice.toFixed(2)),
        adjClose: asDecimalString(prevPrice.toFixed(2)),
        volume: asDecimalString('1500000'),
      },
      {
        date: asCivilDate('2026-12-18'),
        open: asDecimalString(prevPrice.toFixed(2)),
        high: asDecimalString((basePrice * 1.02).toFixed(2)),
        low: asDecimalString((prevPrice * 0.99).toFixed(2)),
        close: asDecimalString(basePrice.toFixed(2)),
        adjClose: asDecimalString(basePrice.toFixed(2)),
        volume: asDecimalString('1800000'),
      },
      {
        date: asCivilDate('2026-12-19'),
        open: asDecimalString(basePrice.toFixed(2)),
        high: asDecimalString((basePrice * 1.01).toFixed(2)),
        low: asDecimalString((basePrice * 0.99).toFixed(2)),
        close: asDecimalString(basePrice.toFixed(2)),
        adjClose: asDecimalString(basePrice.toFixed(2)),
        volume: asDecimalString('1650000'),
      },
    ],
    splits: [],
    dividends: [],
    hasSplitAfterStart: false,
    freshness: MOCK_FRESHNESS,
  };
}

export interface MarketMockTracker {
  requests: string[];
  reset: () => void;
}

async function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify(body),
  });
}

/**
 * Intercepts 100% of `/api/market/**` endpoints with fast, deterministic JSON
 * responses so E2E tests never touch live Yahoo Finance, BCB, AwesomeAPI, or CVM.
 */
export async function installMarketMocks(page: Page): Promise<MarketMockTracker> {
  const demoContext = createDemoMarketContext();
  const requests: string[] = [];

  await page.route('**/api/market/**', async (route) => {
    const requestUrl = route.request().url();
    requests.push(requestUrl);

    const parsed = new URL(requestUrl);
    const { pathname, searchParams } = parsed;

    if (pathname === '/api/market/macro') {
      await fulfillJson(route, demoContext.macro);
      return;
    }

    if (pathname === '/api/market/fii-cvm') {
      const dataset: FiiCvmDataset = {
        generatedAt: MOCK_FETCHED_AT,
        records: demoContext.fiiCvm ?? {},
      };
      await fulfillJson(route, dataset);
      return;
    }

    if (pathname === '/api/market/quotes') {
      const rawTickers = (searchParams.get('tickers') ?? '')
        .split(',')
        .map((item) => item.trim().toUpperCase())
        .filter((item) => item.length > 0);

      const quotes: MarketQuotesMap = {};
      for (const ticker of rawTickers) {
        quotes[ticker] = buildMockQuote(ticker);
      }

      await fulfillJson(route, { quotes, missing: [] });
      return;
    }

    const singleQuoteMatch = /^\/api\/market\/quote\/([^/]+)$/.exec(pathname);
    if (singleQuoteMatch?.[1]) {
      const ticker = decodeURIComponent(singleQuoteMatch[1]);
      await fulfillJson(route, buildMockQuote(ticker));
      return;
    }

    if (pathname === '/api/market/catalog') {
      await fulfillJson(route, getSeedB3Catalog());
      return;
    }

    const historyMatch = /^\/api\/market\/history\/([^/]+)$/.exec(pathname);
    if (historyMatch?.[1]) {
      const ticker = decodeURIComponent(historyMatch[1]);
      await fulfillJson(route, buildMockHistory(ticker));
      return;
    }

    await fulfillJson(route, { error: 'UNMOCKED_MARKET_ROUTE', pathname }, 404);
  });

  return {
    requests,
    reset: () => {
      requests.length = 0;
    },
  };
}

/**
 * Waits for IndexedDB hydration to complete (`main[data-loading="false"]`)
 * before interacting with the UI.
 */
export async function waitForAppReady(page: Page): Promise<void> {
  await page.locator('main[data-loading="false"]').waitFor({
    state: 'visible',
    timeout: 15_000,
  });
}

/**
 * Cleanly wipes both AporteLab IndexedDB databases (`aportelab_user_db`,
 * `aportelab_demo_db`), `localStorage`, and `sessionStorage`.
 * Navigates briefly to a lightweight same-origin static asset so Dexie releases
 * open handles before `indexedDB.deleteDatabase` runs.
 */
export async function resetBrowserStorage(page: Page): Promise<void> {
  await page.goto('/llms.txt', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();

    const dbNames = ['aportelab_user_db', 'aportelab_demo_db'];
    await Promise.all(
      dbNames.map(
        (name) =>
          new Promise<void>((resolve) => {
            const request = window.indexedDB.deleteDatabase(name);
            const fallback = window.setTimeout(() => resolve(), 2_000);
            const done = () => {
              window.clearTimeout(fallback);
              resolve();
            };
            request.onsuccess = done;
            request.onerror = done;
            request.onblocked = done;
          }),
      ),
    );
  });
}

export type AppSection =
  | 'visao-geral'
  | 'mercado'
  | 'metas'
  | 'cofrinhos'
  | 'impostos'
  | 'lancamentos'
  | 'ia';

/**
 * Navigates via client-side Next.js controls across both desktop (`1440×900`
 * Sidebar) and mobile (`375×812` BottomNav / Header) without losing in-memory
 * workspace state such as Demo mode.
 */
export async function navigateToSection(
  page: Page,
  section: AppSection,
): Promise<void> {
  if (section === 'ia') {
    await page.getByTestId('header-ai-link').click();
    return;
  }

  const desktopLink = page.getByTestId(`nav-link-${section}`);
  if (await desktopLink.isVisible()) {
    await desktopLink.click();
    return;
  }

  await page.getByTestId(`bottom-nav-${section}`).click();
}

export interface QuickStartOptions {
  name: string;
  tickers?: string[];
  enableChallenge?: boolean;
}

/**
 * Walks through the 4-step v1.1a QuickStartWizard cleanly.
 */
export async function completeQuickStartWizard(
  page: Page,
  options: QuickStartOptions,
): Promise<void> {
  // Step 1: Profile & Wallet Name
  await page.getByTestId('quick-start-name-input').fill(options.name);
  await page.getByTestId('quick-start-next-btn').click();

  // Step 2: Optional initial assets via B3 autocomplete
  if (options.tickers && options.tickers.length > 0) {
    const tickerInput = page.getByTestId('quick-start-ticker-input');
    for (const ticker of options.tickers) {
      await tickerInput.fill(ticker);
      await page.getByRole('button', { name: new RegExp(ticker, 'i') }).first().click();
    }
  }
  await page.getByTestId('quick-start-next-btn').click();

  // Step 3: Goals & Challenge
  if (options.enableChallenge) {
    await page.getByTestId('quick-start-challenge-checkbox').check();
  }
  await page.getByTestId('quick-start-next-btn').click();

  // Step 4: Summary & Submit
  await page.getByTestId('quick-start-submit-btn').click();
}
