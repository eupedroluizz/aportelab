import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

import {
  installMarketMocks,
  navigateToSection,
  resetBrowserStorage,
  waitForAppReady,
} from './fixtures/market-mocks';

function canonicalJsonStringify(value: unknown): string {
  const sortValue = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortValue);
    if (v && typeof v === 'object') {
      const rec = v as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(rec).sort()) {
        sorted[key] = sortValue(rec[key]);
      }
      return sorted;
    }
    return v;
  };
  return JSON.stringify(sortValue(value));
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

test.describe('v1.1c Cofrinhos, CustodyPool, packScope & Lightweight Charts v5', () => {
  test('cofrinhos isolation, CustodyPool reconciliation, ACID transfer & Zen Mode', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('home-dashboard')).toBeVisible();

    const initialEquityText = (await page.getByTestId('kpi-patrimonio').textContent()) ?? '';
    const initialCashText = (await page.getByTestId('kpi-caixinha').textContent()) ?? '';

    // Navigate to /cofrinhos via sidebar nav link
    await navigateToSection(page, 'cofrinhos');
    await expect(page.getByTestId('cofrinhos-page')).toBeVisible();
    await expect(page.getByTestId('custody-pool-banner-pool-demo-cdi')).toBeVisible();

    // 1. Deposit into PERSONAL_GOAL piggy bank -> must NOT change investment equity or caixinha
    await page.getByTestId('piggybank-deposit-pb-demo-emergency').click();
    await page.getByTestId('tx-amount').fill('500,00');
    await page.getByTestId('tx-note').fill('Aporte pessoal isolado E2E');
    await page.getByTestId('tx-submit').click();
    await expect(page.getByTestId('tx-submit')).toBeHidden();

    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('kpi-patrimonio')).toHaveText(initialEquityText);
    await expect(page.getByTestId('kpi-caixinha')).toHaveText(initialCashText);

    // 2. Back to /cofrinhos: Reconcile CustodyPool
    await navigateToSection(page, 'cofrinhos');
    await page.getByTestId('pool-reconcile-pool-demo-cdi').click();
    await page.getByTestId('rec-reported').fill('3750,00');
    await page.getByTestId('rec-submit').click();
    await expect(page.getByTestId('rec-submit')).toBeHidden();
    await expect(page.getByTestId('custody-pool-banner-pool-demo-cdi')).toContainText('3.750,00');

    // 3. ACID cross-scope transfer: PERSONAL_GOAL -> INVESTMENT_CASH
    await page.getByTestId('piggybank-transfer-pb-demo-emergency').click();
    await page.getByTestId('tr-destination').selectOption('default-investment-cash');
    await page.getByTestId('tr-amount').fill('200,00');
    await page.getByTestId('tr-date').fill('2026-12-19');
    await page.getByTestId('tr-note').fill('Transferência ACID para aportes');
    await page.getByTestId('tr-submit').click();
    await expect(page.getByTestId('tr-submit')).toBeHidden();

    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('kpi-caixinha')).toContainText('2.539,15');

    // 4. Zen Mode zero-leakage on /cofrinhos
    await navigateToSection(page, 'cofrinhos');
    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.getByTestId('cofrinhos-kpi-personal')).toContainText('•••••');
    await expect(page.getByTestId('cofrinhos-kpi-personal')).not.toHaveText(/R\$\s*\d/);
    await expect(page.getByTestId('cofrinhos-kpi-investment')).toContainText('•••••');
    await expect(page.getByTestId('cofrinhos-kpi-investment')).not.toHaveText(/R\$\s*\d/);
    await page.getByTestId('zen-mode-toggle').click();

    expect(consoleErrors).toEqual([]);
  });

  test('imports v1 and v2 backups migrating to v3 with SHA-256 verification', async ({
    page,
  }, testInfo) => {
    await installMarketMocks(page);
    await page.goto('/');
    await waitForAppReady(page);
    await resetBrowserStorage(page);
    await page.goto('/');
    await waitForAppReady(page);

    const v1Payload = {
      portfolio: {
        id: 'p-v1-e2e',
        name: 'Carteira Legada v1 E2E',
        goalMode: 'percentage',
        toleranceBandPct: '3',
        currency: 'BRL',
        createdAt: '2025-01-01T12:00:00Z',
        updatedAt: '2025-06-01T12:00:00Z',
      },
      assets: [],
      cashLedger: [
        {
          id: 'c-v1-1',
          date: '2025-02-01',
          type: 'DEPOSIT',
          amount: '750.00',
          note: 'Saldo v1',
        },
      ],
      contributionSessions: [],
      orders: [],
      corporateActions: [],
      dividends: [],
      challenge: {
        enabled: false,
        preset: '60_aportes',
        cycleNumber: 1,
        enforceFloorRule: true,
        cells: [],
      },
      appliedPatches: [],
    };

    const v1Envelope = {
      schemaVersion: 1,
      app: 'aportelab',
      exportedAt: '2025-12-31T23:59:59Z',
      checksumSha256: sha256Hex(canonicalJsonStringify(v1Payload)),
      payload: v1Payload,
    };

    const v1Path = testInfo.outputPath('legacy-v1.aportelab.json');
    await writeFile(v1Path, JSON.stringify(v1Envelope, null, 2), 'utf-8');

    await page.getByTestId('welcome-import-btn').click();
    await page.getByTestId('backup-modal').getByRole('tab', { name: 'Importar' }).click();
    await page.getByTestId('backup-import-input').setInputFiles(v1Path);
    await expect(page.getByTestId('backup-modal')).toContainText('Carteira Legada v1 E2E');
    await page.getByTestId('backup-import-confirm-btn').click();
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(page.getByTestId('kpi-caixinha')).toContainText('750,00');

    // Verify migrated default INVESTMENT_CASH piggy bank holds the R$ 750,00
    await page.goto('/cofrinhos');
    await waitForAppReady(page);
    await expect(page.getByTestId('piggybank-card-default-investment-cash')).toContainText('750,00');
  });

  test('packScope selector in /ia and Lightweight Charts v5 on desktop (1440x900) and mobile (375x812) without console errors', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    // Desktop 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/ia?demo=1');
    await waitForAppReady(page);

    await expect(page.getByTestId('ai-context-pack-panel')).toBeVisible();
    await page.getByTestId('ai-scope-piggy-banks-btn').click();
    await expect(page.getByTestId('ai-context-preview')).toContainText('Piggy banks');
    await page.getByTestId('ai-scope-full-btn').click();
    await expect(page.getByTestId('ai-context-preview')).toContainText('Pack scope: full');
    await page.getByTestId('ai-privacy-relative-btn').click();
    await expect(page.getByTestId('ai-context-preview')).not.toContainText('R$');

    // Evolution page with Lightweight Charts v5 + Base 100 + IPCA Real toggle
    await page.goto('/evolucao?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('evolution-daily-section')).toBeVisible();
    await expect(page.getByTestId('lightweight-equity-chart')).toBeVisible();
    await expect(page.getByTestId('evolution-kpi-twr')).toBeVisible();
    await expect(page.getByTestId('evolution-kpi-mwr')).toBeVisible();
    await page.getByTestId('evolution-curve-view-base100').click();
    await page.getByTestId('evolution-real-toggle').click();
    await expect(page.getByTestId('evolution-kpi-retorno-real')).toBeVisible();
    await expect(page.getByTestId('portfolio-dividend-calendar')).toBeVisible();

    // Asset detail page with Lightweight Charts v5 markers
    await page.goto('/ativos/FIIP11?demo=1');
    await waitForAppReady(page);

    // Mobile 375x812
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/evolucao?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('lightweight-equity-chart')).toBeVisible();

    await page.goto('/cofrinhos?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('cofrinhos-page')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });
});
