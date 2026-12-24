import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

import {
  installMarketMocks,
  navigateToSection,
  resetBrowserStorage,
  waitForAppReady,
} from './fixtures/market-mocks';

test.describe('Backup export and restore fidelity', () => {
  test('exports .aportelab.json backup, wipes IndexedDB, and restores portfolio via BackupModal', async ({
    page,
  }, testInfo) => {
    await installMarketMocks(page);

    // 1. Create a user portfolio with an asset, DEPOSIT, and BUY order
    await page.goto('/');
    await waitForAppReady(page);

    await page.getByTestId('welcome-scratch-btn').click();
    await expect(page.getByTestId('quick-start-wizard')).toBeVisible();

    await page.getByTestId('quick-start-name-input').fill('Carteira Backup E2E');
    await page.getByTestId('quick-start-ticker-input').fill('ITSA4');
    await page.getByTestId('quick-start-asset-class-select').selectOption('STOCK');
    await page.getByTestId('quick-start-submit-btn').click();
    await expect(page.getByTestId('home-dashboard')).toBeVisible();

    await navigateToSection(page, 'lancamentos');
    await expect(page.getByTestId('lancamentos-page')).toBeVisible();

    // Deposit R$ 1.000,00
    await page.getByTestId('new-transaction-btn').click();
    await page.getByTestId('transaction-kind-cash').click();
    await page.getByTestId('cash-date-input').fill('2026-12-10');
    await page.getByTestId('cash-amount-input').fill('1000,00');
    await page.getByTestId('cash-note-input').fill('Reserva backup E2E');
    await page.getByTestId('transaction-form-submit').click();
    await expect(page.getByTestId('transaction-form')).toBeHidden();

    // Buy 10 ITSA4 @ R$ 10,00
    await page.getByTestId('new-transaction-btn').click();
    await page.getByTestId('transaction-kind-order').click();
    await page.getByTestId('order-date-input').fill('2026-12-10');
    await page.getByTestId('order-qty-input').fill('10');
    await page.getByTestId('order-unit-price-input').fill('10,00');
    await page.getByTestId('order-fees-input').fill('0');
    await page.getByTestId('order-note-input').fill('Ordem backup E2E');
    await page.getByTestId('transaction-form-submit').click();
    await expect(page.getByTestId('transaction-form')).toBeHidden();

    // Verify KPIs before export
    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('1.025,00');
    await expect(page.getByTestId('kpi-caixinha')).toContainText('900,00');
    await expect(page.getByTestId('asset-row-ITSA4')).toBeVisible();

    // 2. Open BackupModal from Settings & export JSON download
    await navigateToSection(page, 'lancamentos');
    await page.getByTestId('tab-settings').click();
    await expect(page.getByTestId('settings-backup-section')).toBeVisible();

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
    const exportedJson = JSON.parse(exportedRaw) as {
      app: string;
      schemaVersion: number;
      payload: {
        portfolio: { name: string };
        assets: unknown[];
        orders: unknown[];
      };
    };
    expect(exportedJson.app).toBe('aportelab');
    expect(exportedJson.schemaVersion).toBe(1);
    expect(exportedJson.payload.portfolio.name).toBe('Carteira Backup E2E');
    expect(exportedJson.payload.assets).toHaveLength(1);
    expect(exportedJson.payload.orders).toHaveLength(1);

    // 3. Wipe IndexedDB and reload -> WelcomeGate empty state must return
    await resetBrowserStorage(page);
    await page.goto('/');
    await waitForAppReady(page);

    await expect(page.getByTestId('welcome-gate')).toBeVisible();

    // 4. Open BackupModal from WelcomeGate, upload exported JSON, and confirm restore
    await page.getByTestId('welcome-import-btn').click();
    await expect(page.getByTestId('backup-modal')).toBeVisible();

    await page
      .getByTestId('backup-modal')
      .getByRole('tab', { name: 'Importar' })
      .click();
    await page.getByTestId('backup-import-input').setInputFiles(backupFilePath);

    await expect(page.getByTestId('backup-modal')).toContainText(
      'Carteira Backup E2E',
    );
    await page.getByTestId('backup-import-confirm-btn').click();
    await expect(page.getByTestId('backup-modal')).toBeHidden();

    // 5. Confirm faithful restoration of assets, KPIs, and orders
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(page.getByTestId('asset-row-ITSA4')).toBeVisible();
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('1.025,00');
    await expect(page.getByTestId('kpi-caixinha')).toContainText('900,00');

    await navigateToSection(page, 'lancamentos');
    await expect(page.getByTestId('transactions-list')).toContainText(
      'Ordem backup E2E',
    );
    await expect(page.getByTestId('transactions-list')).toContainText(
      'Reserva backup E2E',
    );
  });
});
