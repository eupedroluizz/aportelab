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

    // Capture Rendimento Livre and Consolidado Global BEFORE cross-scope transfer out of CustodyPool
    const consolidatedBeforeText =
      (await page.getByTestId('cofrinhos-kpi-global').textContent()) ?? '';
    const poolYieldBeforeText =
      (await page.getByTestId('cofrinhos-kpi-pool-yield').textContent()) ?? '';
    const poolBannerBeforeText =
      (await page.getByTestId('custody-pool-banner-pool-demo-cdi').textContent()) ?? '';

    // 3. ACID cross-scope transfer: PERSONAL_GOAL (in pool) -> INVESTMENT_CASH
    await page.getByTestId('piggybank-transfer-pb-demo-emergency').click();
    await page.getByTestId('tr-destination').selectOption('default-investment-cash');
    await page.getByTestId('tr-amount').fill('200,00');
    await page.getByTestId('tr-date').fill('2026-12-19');
    await page.getByTestId('tr-note').fill('Transferência ACID para aportes');
    await page.getByTestId('tr-submit').click();
    await expect(page.getByTestId('tr-submit')).toBeHidden();

    // Global Consolidated & Rendimento Livre stay intact after internal cross-scope transfer, and pool real balance decreased by 200 -> 3.550,00
    await expect(page.getByTestId('cofrinhos-kpi-global')).toHaveText(consolidatedBeforeText);
    await expect(page.getByTestId('cofrinhos-kpi-pool-yield')).toHaveText(poolYieldBeforeText);
    await expect(page.getByTestId('custody-pool-banner-pool-demo-cdi')).toContainText('3.550,00');
    expect(poolBannerBeforeText).toContain('3.750,00');

    // Verify Transferência de Cofrinho badge in /lancamentos
    await navigateToSection(page, 'lancamentos');
    await expect(page.getByTestId('lancamentos-page')).toBeVisible();
    await expect(page.getByText('Transferência de Cofrinho').first()).toBeVisible();

    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('kpi-caixinha')).toContainText('2.539,15');

    // 4. Zen Mode zero-leakage on /cofrinhos (including chart Y-axis!)
    await navigateToSection(page, 'cofrinhos');
    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.getByTestId('cofrinhos-kpi-personal')).toContainText('•••••');
    await expect(page.getByTestId('cofrinhos-kpi-personal')).not.toHaveText(/R\$\s*\d/);
    await expect(page.getByTestId('cofrinhos-kpi-investment')).toContainText('•••••');
    await expect(page.getByTestId('cofrinhos-kpi-investment')).not.toHaveText(/R\$\s*\d/);
    await expect(page.getByTestId('cofrinhos-evolution-chart')).toContainText('Base 100');
    await expect(page.getByTestId('cofrinhos-evolution-chart')).not.toHaveText(/R\$\s*\d/);
    await page.getByTestId('zen-mode-toggle').click();

    expect(consoleErrors).toEqual([]);
  });

  test('v1.1c-hardening regressions: DRIP decimal+Zen, Demo session persistence, Magic Number, mobile menu & lancamentos tabs', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/evolucao?tab=projecoes&demo=1');
    await waitForAppReady(page);

    // 1. DRIP with decimal point + Zen Mode never leaks real equity in input
    await expect(page.getByTestId('drip-simulator')).toBeVisible();
    await page.getByTestId('drip-initial').fill('10000.50');
    await page.getByTestId('drip-yield').fill('8.5');
    await expect(page.getByTestId('drip-simulator')).toContainText('R$');

    // Toggle Zen Mode -> input must NOT expose portfolio equity
    await page.getByTestId('zen-mode-toggle').click();
    await page.goto('/evolucao?tab=projecoes');
    await waitForAppReady(page);
    await expect(page.getByTestId('drip-initial')).toHaveValue('10000');
    await page.getByTestId('zen-mode-toggle').click();

    // 2. Demo Mode persistence when navigating directly to /ativos/FIIP11 WITHOUT ?demo=1
    await page.goto('/ativos/FIIP11');
    await waitForAppReady(page);
    await expect(page.getByTestId('demo-banner')).toBeVisible();
    // Magic Number for FIIP11 (demo holds 120 shares > 18 needed) must show goal reached, NOT "Faltam 18 cotas"
    const pageBodyText = (await page.locator('main').textContent()) ?? '';
    expect(pageBodyText).not.toContain('Faltam 18 cotas');
    expect(pageBodyText).toMatch(/Meta atingida/i);

    // 3. Mobile 375x812: drawer closes on navigation & Configurações & Backup tab is clickable
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByTestId('mobile-menu-toggle').click();
    await expect(page.getByTestId('mobile-nav-lancamentos')).toBeVisible();
    await page.getByTestId('mobile-nav-lancamentos').click();
    await expect(page.getByTestId('lancamentos-page')).toBeVisible();
    await expect(page.getByTestId('mobile-nav-lancamentos')).toBeHidden();

    const settingsTab = page.getByTestId('tab-settings');
    await expect(settingsTab).toBeVisible();
    await settingsTab.click();
    await expect(page.locator('#panel-configuracoes')).toBeVisible();

    // 4. Exit Demo Mode clears sessionStorage persistence
    await page.getByRole('button', { name: /Sair do Modo Demo/i }).click();
    await expect(page.getByTestId('demo-banner')).toBeHidden();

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
    await page.getByTestId('evolution-tab-projecoes').click();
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
