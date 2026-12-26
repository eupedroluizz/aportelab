import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import {
  installMarketMocks,
  navigateToSection,
  waitForAppReady,
} from './fixtures/market-mocks';

interface PageHealthMonitor {
  consoleErrors: string[];
  pageErrors: string[];
  httpErrors: string[];
  assertNoMobileOverflow: () => Promise<void>;
  assertClean: () => Promise<void>;
}

/**
 * Reusable page-health monitor attached to every pre-launch QA E2E journey:
 * - Captures `console.error`, uncaught `pageerror`, and unexpected HTTP >= 400.
 * - Verifies zero horizontal overflow (`scrollWidth <= innerWidth`) on mobile (`375×812`).
 */
function attachPageHealthMonitor(page: Page): PageHealthMonitor {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const httpErrors: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });

  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  page.on('response', (response) => {
    if (response.status() >= 400) {
      httpErrors.push(`${response.status()} ${response.url()}`);
    }
  });

  const assertNoMobileOverflow = async () => {
    const viewport = page.viewportSize();
    if (!viewport || viewport.width > 480) {
      return;
    }

    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    expect(
      metrics.scrollWidth,
      `Horizontal overflow detected on mobile viewport (${metrics.scrollWidth}px > ${metrics.innerWidth}px)`,
    ).toBeLessThanOrEqual(metrics.innerWidth);
  };

  const assertClean = async () => {
    await assertNoMobileOverflow();
    expect(consoleErrors, 'Expected zero console.error messages').toEqual([]);
    expect(pageErrors, 'Expected zero uncaught pageerror exceptions').toEqual(
      [],
    );
    expect(httpErrors, 'Expected zero unexpected HTTP >= 400 responses').toEqual(
      [],
    );
  };

  return {
    consoleErrors,
    pageErrors,
    httpErrors,
    assertNoMobileOverflow,
    assertClean,
  };
}

test.describe('Pre-Launch Exploratory QA Suite (Cases A-E)', () => {
  test('Case A: empty onboarding bypasses WelcomeGate and shows custom portfolio name', async ({
    page,
  }) => {
    await installMarketMocks(page);
    const health = attachPageHealthMonitor(page);

    await page.goto('/');
    await waitForAppReady(page);
    await health.assertNoMobileOverflow();

    await expect(page.getByTestId('welcome-gate')).toBeVisible();
    await page.getByTestId('welcome-scratch-btn').click();
    await expect(page.getByTestId('quick-start-wizard')).toBeVisible();

    await page
      .getByTestId('quick-start-name-input')
      .fill('Carteira QA Pré-Lançamento');
    // Leave optional first asset ticker intentionally blank
    await expect(page.getByTestId('quick-start-ticker-input')).toHaveValue('');
    await page.getByTestId('quick-start-submit-btn').click();

    await expect(page.getByTestId('quick-start-wizard')).toBeHidden();
    await expect(page.getByTestId('welcome-gate')).toBeHidden();
    await expect(page.getByTestId('home-dashboard')).toBeVisible();

    const nameBadge = page.getByTestId('portfolio-name-badge');
    await expect(nameBadge).toBeVisible();
    await expect(nameBadge).toContainText('Carteira QA Pré-Lançamento');
    await expect(page.getByTestId('kpi-patrimonio')).toBeVisible();
    await expect(page.getByTestId('kpi-caixinha')).toBeVisible();

    await health.assertClean();
  });

  test('Case B: /mercado tabs, class & search filters, and Add Asset with Name & Sector in Demo mode', async ({
    page,
  }) => {
    const tracker = await installMarketMocks(page);
    const health = attachPageHealthMonitor(page);

    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('demo-banner')).toBeVisible();
    await health.assertNoMobileOverflow();

    await navigateToSection(page, 'mercado');
    await expect(page.getByTestId('mercado-page')).toBeVisible();
    await expect(page.getByTestId('valuation-section')).toBeVisible();
    await health.assertNoMobileOverflow();

    // 1. Switch tabs: Carteira -> Radar (Watchlist) -> Todos
    await expect(page.getByTestId('asset-row-FIIP11')).toBeVisible();
    await expect(page.getByTestId('asset-row-BANK4')).toBeVisible();
    await expect(page.getByTestId('asset-row-TECH11')).toHaveCount(0);

    await page.getByTestId('tab-watchlist').click();
    await expect(page.getByTestId('asset-row-TECH11')).toBeVisible();
    await expect(page.getByTestId('asset-row-FIIP11')).toHaveCount(0);

    await page.getByTestId('tab-all').click();
    await expect(page.getByTestId('asset-row-FIIP11')).toBeVisible();
    await expect(page.getByTestId('asset-row-TECH11')).toBeVisible();

    // 2. Filter by Class 'FII' and verify status filter control is available
    await expect(page.getByTestId('market-status-filter')).toBeVisible();
    await page.getByTestId('market-class-filter').selectOption('FII');
    await expect(page.getByTestId('asset-row-FIIP11')).toBeVisible();
    await expect(page.getByTestId('asset-row-FIIT11')).toBeVisible();
    await expect(page.getByTestId('asset-row-BANK4')).toHaveCount(0);
    await expect(page.getByTestId('asset-row-TECH11')).toHaveCount(0);

    // 3. Narrow further by ticker search
    await page.getByTestId('market-search-input').fill('FIIP11');
    await expect(page.getByTestId('asset-row-FIIP11')).toBeVisible();
    await expect(page.getByTestId('asset-row-FIIT11')).toHaveCount(0);

    // 4. Clear filters and confirm full list returns
    await page.getByTestId('market-search-input').fill('');
    await page.getByTestId('market-class-filter').selectOption('ALL');
    await expect(page.getByTestId('asset-row-BANK4')).toBeVisible();
    await expect(page.getByTestId('asset-row-FIIP11')).toBeVisible();

    // 5. Open Add Asset dialog, fill fictional Ticker + Name + Sector, save, and verify
    await page.getByTestId('add-asset-button').click();
    await expect(page.getByTestId('add-asset-ticker')).toBeVisible();

    await page.getByTestId('add-asset-ticker').fill('QAAT4');
    await page
      .getByTestId('add-asset-name-input')
      .fill('QA Ativo Setorial S.A.');
    await page.getByTestId('add-asset-sector-input').fill('Utilidade Pública');
    await page.getByTestId('add-asset-submit').click();

    await expect(page.getByTestId('add-asset-ticker')).toBeHidden();
    await expect(page.getByTestId('asset-row-QAAT4')).toBeVisible();

    // Verify the new asset is searchable by its saved Sector and Name
    await page.getByTestId('market-search-input').fill('Utilidade Pública');
    await expect(page.getByTestId('asset-row-QAAT4')).toBeVisible();
    await expect(page.getByTestId('asset-row-FIIP11')).toHaveCount(0);

    await page.getByTestId('market-search-input').fill('');
    await expect(page.getByTestId('asset-row-QAAT4')).toBeVisible();

    // Demo mode must never trigger /api/market/* network requests
    expect(tracker.requests).toEqual([]);
    await health.assertClean();
  });

  test('Case C: / positions filters + /ativos/FIIP11 Raio-X (5 KPIs, chart, orders, dividends)', async ({
    page,
  }) => {
    const tracker = await installMarketMocks(page);
    const health = attachPageHealthMonitor(page);

    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('demo-banner')).toBeVisible();
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await health.assertNoMobileOverflow();

    // Filter "Posições em carteira" by HELD and Class FII
    const positionsSection = page.locator(
      'section[aria-label="Posições da carteira"]',
    );
    await expect(page.getByTestId('positions-sort-select')).toBeVisible();
    await page.getByTestId('positions-holding-filter').selectOption('HELD');
    await page.getByTestId('positions-class-filter').selectOption('FII');
    await page.getByTestId('positions-sort-select').selectOption('marketValue');

    await expect(positionsSection.getByTestId('asset-row-FIIP11')).toBeVisible();
    await expect(positionsSection.getByTestId('asset-row-FIIT11')).toBeVisible();
    await expect(positionsSection.getByTestId('asset-row-BANK4')).toHaveCount(0);

    // Navigate to /ativos/FIIP11 Raio-X
    await positionsSection.getByTestId('asset-row-FIIP11').click();
    await expect(page).toHaveURL(/\/ativos\/FIIP11$/);
    await expect(page.getByTestId('asset-detail-page')).toBeVisible();
    await expect(page.getByTestId('asset-detail-page')).toHaveAttribute(
      'data-ticker',
      'FIIP11',
    );
    await health.assertNoMobileOverflow();

    // Verify all 5 asset KPIs
    await expect(page.getByTestId('asset-kpi-quote')).toBeVisible();
    await expect(page.getByTestId('asset-kpi-position')).toBeVisible();
    await expect(page.getByTestId('asset-kpi-return')).toBeVisible();
    await expect(page.getByTestId('asset-kpi-criteria')).toBeVisible();
    await expect(page.getByTestId('asset-kpi-goal')).toBeVisible();

    // Verify historical chart container (dynamically loaded client-side)
    await expect(page.getByTestId('history-demo-badge')).toBeVisible();
    await expect(page.getByTestId('asset-history-chart')).toBeVisible();

    // Verify orders and dividends tables
    await expect(page.getByTestId('asset-orders-table')).toBeVisible();
    await expect(page.getByTestId('asset-orders-table')).toContainText('Compra');
    await expect(page.getByTestId('asset-dividends-table')).toBeVisible();
    await expect(page.getByTestId('asset-dividends-table')).toContainText(
      'Rendimento FII',
    );

    expect(tracker.requests).toEqual([]);
    await health.assertClean();
  });

  test('Case D: /lancamentos DEPOSIT + BUY + JCP updates / KPIs and /metas goal progress', async ({
    page,
  }) => {
    await installMarketMocks(page);
    const health = attachPageHealthMonitor(page);

    // 1. Fresh portfolio with 1 asset (ITSA4, targetWeightPct = 100%, mocked price = R$ 12,50)
    await page.goto('/');
    await waitForAppReady(page);
    await health.assertNoMobileOverflow();

    await page.getByTestId('welcome-scratch-btn').click();
    await expect(page.getByTestId('quick-start-wizard')).toBeVisible();
    await page.getByTestId('quick-start-name-input').fill('Carteira QA Fluxo');
    await page.getByTestId('quick-start-ticker-input').fill('ITSA4');
    await page
      .getByTestId('quick-start-asset-class-select')
      .selectOption('STOCK');
    await page.getByTestId('quick-start-submit-btn').click();

    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(page.getByTestId('asset-row-ITSA4')).toBeVisible();

    // 2. Navigate to /lancamentos and log DEPOSIT (R$ 1.000,00)
    await navigateToSection(page, 'lancamentos');
    await expect(page.getByTestId('lancamentos-page')).toBeVisible();
    await health.assertNoMobileOverflow();

    await page.getByTestId('new-transaction-btn').click();
    await expect(page.getByTestId('transaction-form')).toBeVisible();
    await page.getByTestId('transaction-kind-cash').click();
    await page.getByTestId('cash-type-select').selectOption('DEPOSIT');
    await page.getByTestId('cash-date-input').fill('2026-12-10');
    await page.getByTestId('cash-amount-input').fill('1000,00');
    await page.getByTestId('cash-note-input').fill('Aporte QA Caixinha');
    await page.getByTestId('transaction-form-submit').click();

    await expect(page.getByTestId('transaction-form')).toBeHidden();
    await expect(page.getByTestId('transactions-list')).toContainText(
      'Aporte QA Caixinha',
    );

    // 3. Log BUY order (20 ITSA4 @ R$ 10,00, fees 0 -> R$ 200,00 debit, R$ 800,00 cash remaining)
    await page.getByTestId('new-transaction-btn').click();
    await expect(page.getByTestId('transaction-form')).toBeVisible();
    await page.getByTestId('transaction-kind-order').click();
    await page.getByTestId('order-side-select').selectOption('BUY');
    await page.getByTestId('order-date-input').fill('2026-12-10');
    await page.getByTestId('order-qty-input').fill('20');
    await page.getByTestId('order-unit-price-input').fill('10,00');
    await page.getByTestId('order-fees-input').fill('0');
    await page.getByTestId('order-note-input').fill('Compra QA ITSA4');
    await page.getByTestId('transaction-form-submit').click();

    await expect(page.getByTestId('transaction-form')).toBeHidden();
    await expect(page.getByTestId('transactions-list')).toContainText(
      'Compra QA ITSA4',
    );

    // 4. Log JCP dividend in 2026 (gross R$ 100,00 -> 17.5% IRRF = R$ 17,50 -> net R$ 82,50 credited to Caixinha)
    await page.getByTestId('new-transaction-btn').click();
    await expect(page.getByTestId('transaction-form')).toBeVisible();
    await page.getByTestId('transaction-kind-dividend').click();
    await page.getByTestId('dividend-type-select').selectOption('JCP');
    await page.getByTestId('dividend-pay-date-input').fill('2026-12-15');
    await page.getByTestId('dividend-gross-input').fill('100,00');
    await expect(page.getByTestId('dividend-tax-rate-input')).toHaveValue(
      '17,5%',
    );
    await expect(page.getByTestId('dividend-net-input')).toHaveValue('82.50');
    await page.getByTestId('dividend-note-input').fill('JCP QA 2026 ITSA4');
    await page.getByTestId('transaction-form-submit').click();

    await expect(page.getByTestId('transaction-form')).toBeHidden();
    await expect(page.getByTestId('transactions-list')).toContainText(
      'JCP QA 2026 ITSA4',
    );

    // 5. Verify updated KPIs on /:
    //    Caixinha = 1000.00 - 200.00 + 82.50 = R$ 882,50
    //    ITSA4 market value = 20 * 12.50 = R$ 250,00
    //    Patrimonio = 250.00 + 882.50 = R$ 1.132,50
    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await health.assertNoMobileOverflow();

    await expect(page.getByTestId('kpi-caixinha')).toContainText('882,50');
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('1.132,50');
    await expect(page.getByTestId('kpi-proventos')).toContainText('82,50');
    await expect(page.getByTestId('kpi-metas')).toContainText('22,1%');

    // 6. Verify /metas reflects updated shares and goal progress (250 / 1132.50 = 22.08%)
    await navigateToSection(page, 'metas');
    await expect(page.getByTestId('metas-page')).toBeVisible();
    await expect(page.getByTestId('goals-manager')).toBeVisible();
    await health.assertNoMobileOverflow();

    const goalCard = page.getByTestId('goal-card-ITSA4');
    await expect(goalCard).toBeVisible();
    await expect(
      page.getByTestId('goal-current-shares-ITSA4'),
    ).toContainText('20');
    await expect(goalCard).toContainText('22,08%');
    await expect(goalCard).toContainText('1.132,50');
    await expect(goalCard).toContainText('882,50');

    await health.assertClean();
  });

  test('Case E: backup JSON export -> Settings reset -> import via BackupModal restores full integrity', async ({
    page,
  }, testInfo) => {
    await installMarketMocks(page);
    const health = attachPageHealthMonitor(page);

    // 1. Create user portfolio + DEPOSIT + BUY order
    await page.goto('/');
    await waitForAppReady(page);
    await health.assertNoMobileOverflow();

    await page.getByTestId('welcome-scratch-btn').click();
    await expect(page.getByTestId('quick-start-wizard')).toBeVisible();
    await page.getByTestId('quick-start-name-input').fill('Carteira QA Backup');
    await page.getByTestId('quick-start-ticker-input').fill('ITSA4');
    await page
      .getByTestId('quick-start-asset-class-select')
      .selectOption('STOCK');
    await page.getByTestId('quick-start-submit-btn').click();
    await expect(page.getByTestId('home-dashboard')).toBeVisible();

    await navigateToSection(page, 'lancamentos');
    await expect(page.getByTestId('lancamentos-page')).toBeVisible();

    // Deposit R$ 1.000,00
    await page.getByTestId('new-transaction-btn').click();
    await page.getByTestId('transaction-kind-cash').click();
    await page.getByTestId('cash-date-input').fill('2026-12-10');
    await page.getByTestId('cash-amount-input').fill('1000,00');
    await page.getByTestId('cash-note-input').fill('Deposito QA Backup');
    await page.getByTestId('transaction-form-submit').click();
    await expect(page.getByTestId('transaction-form')).toBeHidden();

    // Buy 10 ITSA4 @ R$ 10,00
    await page.getByTestId('new-transaction-btn').click();
    await page.getByTestId('transaction-kind-order').click();
    await page.getByTestId('order-date-input').fill('2026-12-10');
    await page.getByTestId('order-qty-input').fill('10');
    await page.getByTestId('order-unit-price-input').fill('10,00');
    await page.getByTestId('order-fees-input').fill('0');
    await page.getByTestId('order-note-input').fill('Ordem QA Backup');
    await page.getByTestId('transaction-form-submit').click();
    await expect(page.getByTestId('transaction-form')).toBeHidden();

    // 2. Open Configurações in /lancamentos -> open BackupModal -> export .aportelab.json
    await page.getByTestId('tab-settings').click();
    await expect(page.getByTestId('settings-panel')).toBeVisible();
    await expect(page.getByTestId('settings-backup-section')).toBeVisible();
    await health.assertNoMobileOverflow();

    await page.getByTestId('open-backup-modal-btn').click();
    await expect(page.getByTestId('backup-modal')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('backup-export-btn').click();
    const download = await downloadPromise;

    const suggestedFilename = download.suggestedFilename();
    expect(suggestedFilename).toMatch(
      /^aportelab-backup-\d{4}-\d{2}-\d{2}\.aportelab\.json$/,
    );

    const backupFilePath = testInfo.outputPath(suggestedFilename);
    await download.saveAs(backupFilePath);

    const exportedRaw = await readFile(backupFilePath, 'utf-8');
    const exportedEnvelope = JSON.parse(exportedRaw) as {
      app: string;
      schemaVersion: number;
      payload: {
        portfolio: { name: string };
        assets: unknown[];
        orders: unknown[];
        cashLedger: unknown[];
      };
    };
    expect(exportedEnvelope.app).toBe('aportelab');
    expect(exportedEnvelope.schemaVersion).toBe(1);
    expect(exportedEnvelope.payload.portfolio.name).toBe('Carteira QA Backup');
    expect(exportedEnvelope.payload.assets).toHaveLength(1);
    expect(exportedEnvelope.payload.orders).toHaveLength(1);
    expect(exportedEnvelope.payload.cashLedger).toHaveLength(2);

    // Close BackupModal after export
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('backup-modal')).toBeHidden();

    // 3. Reset portfolio via Settings reset flow
    await page.getByTestId('reset-portfolio-btn').click();
    await expect(page.getByTestId('reset-confirm-modal')).toBeVisible();
    await page.getByTestId('confirm-reset-btn').click();
    await expect(page.getByTestId('reset-confirm-modal')).toBeHidden();

    // Confirm state was wiped to empty defaults
    await expect(page.getByTestId('settings-name-input')).toHaveValue(
      'Minha Carteira',
    );

    // 4. Re-import exported JSON via BackupModal from Settings
    await page.getByTestId('open-backup-modal-btn').click();
    await expect(page.getByTestId('backup-modal')).toBeVisible();

    await page
      .getByTestId('backup-modal')
      .getByRole('tab', { name: 'Importar' })
      .click();
    await page.getByTestId('backup-import-input').setInputFiles(backupFilePath);

    await expect(page.getByTestId('backup-modal')).toContainText(
      'Carteira QA Backup',
    );
    await page.getByTestId('backup-import-confirm-btn').click();
    await expect(page.getByTestId('backup-modal')).toBeHidden();

    // 5. Verify full data integrity is restored across Settings, Lançamentos, and Visão Geral
    await expect(page.getByTestId('settings-name-input')).toHaveValue(
      'Carteira QA Backup',
    );

    await page.getByTestId('tab-lancamentos').click();
    await expect(page.getByTestId('transactions-list')).toContainText(
      'Ordem QA Backup',
    );
    await expect(page.getByTestId('transactions-list')).toContainText(
      'Deposito QA Backup',
    );

    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(page.getByTestId('portfolio-name-badge')).toContainText(
      'Carteira QA Backup',
    );
    await expect(page.getByTestId('asset-row-ITSA4')).toBeVisible();
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('1.025,00');
    await expect(page.getByTestId('kpi-caixinha')).toContainText('900,00');

    await health.assertClean();
  });
});
