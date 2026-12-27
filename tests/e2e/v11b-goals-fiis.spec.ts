import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

import {
  installMarketMocks,
  resetBrowserStorage,
  waitForAppReady,
} from './fixtures/market-mocks';

function canonicalJsonStringify(value: unknown): string {
  const sortValue = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortValue);
    if (v && typeof v === 'object') {
      const record = v as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(record).sort()) {
        sorted[key] = sortValue(record[key]);
      }
      return sorted;
    }
    return v;
  };
  return JSON.stringify(sortValue(value));
}

test.describe('v1.1b: Schema v2, Metas v2, Carteira, FIIs, Lançamentos & Personalização', () => {
  test('imports a legacy v1 backup (SHA-256 on v1 payload) and migrates cleanly to v2', async ({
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
        id: 'portfolio-v1-legacy',
        name: 'Carteira Migrada v1',
        goalMode: 'percentage',
        toleranceBandPct: '3',
        currency: 'BRL',
        createdAt: '2025-01-01T12:00:00Z',
        updatedAt: '2025-12-31T18:00:00Z',
      },
      assets: [
        {
          id: 'asset-itsa4',
          ticker: 'ITSA4',
          tickerHistory: [],
          name: 'Itaúsa S.A.',
          sector: 'Holdings',
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: {
            type: 'BAZIN',
            targetDyPct: '6',
            bazinBasis: 'AVG_5Y',
            proximityBandPct: '5',
          },
          targetWeightPct: '100',
        },
      ],
      cashLedger: [
        {
          id: 'cash-v1-1',
          date: '2025-06-10',
          type: 'DEPOSIT',
          amount: '500.00',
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

    const checksumSha256 = createHash('sha256')
      .update(canonicalJsonStringify(v1Payload))
      .digest('hex');

    const v1Envelope = {
      schemaVersion: 1,
      app: 'aportelab',
      exportedAt: '2025-12-31T18:00:00Z',
      checksumSha256,
      payload: v1Payload,
    };

    const v1FilePath = testInfo.outputPath('legacy-backup-v1.json');
    await writeFile(v1FilePath, JSON.stringify(v1Envelope, null, 2), 'utf-8');

    await expect(page.getByTestId('welcome-gate')).toBeVisible();
    await page.getByTestId('welcome-import-btn').click();
    await expect(page.getByTestId('backup-modal')).toBeVisible();
    await page.getByRole('tab', { name: 'Importar' }).click();

    await page.getByTestId('backup-import-input').setInputFiles(v1FilePath);
    await expect(page.getByText('Carteira Migrada v1')).toBeVisible();
    await page.getByTestId('backup-import-confirm-btn').click();

    await waitForAppReady(page);
    await expect(page.getByTestId('portfolio-name-badge')).toContainText(
      'Carteira Migrada v1',
    );
  });

  test('switches /metas layouts, configures SHARES goal with targetDate, and switches /carteira layouts & columns', async ({
    page,
  }) => {
    await installMarketMocks(page);

    // 1. /metas layouts + SHARES goal + targetDate + Custom Goals section
    await page.goto('/metas?demo=1');
    await waitForAppReady(page);

    await expect(page.getByTestId('goals-manager')).toBeVisible();
    await expect(page.getByTestId('custom-goals-section')).toBeVisible();
    await expect(page.getByTestId('passive-income-run-rate')).toBeVisible();

    await page.getByTestId('goals-layout-grid').click();
    await expect(page.getByTestId('goals-list')).toHaveAttribute(
      'data-layout',
      'grid',
    );
    await page.getByTestId('goals-layout-list').click();
    await expect(page.getByTestId('goals-list')).toHaveAttribute(
      'data-layout',
      'list',
    );
    await page.getByTestId('goals-layout-cards').click();
    await expect(page.getByTestId('goals-list')).toHaveAttribute(
      'data-layout',
      'cards',
    );

    // Configure SHARES goal + targetDate for FIIP11
    await page.getByTestId('goal-input-basis-FIIP11').selectOption('SHARES');
    await page.getByTestId('goal-input-shares-FIIP11').fill('100');
    await page.getByTestId('goal-input-date-FIIP11').fill('2027-12-31');
    await page.getByTestId('goal-save-FIIP11').click();

    await expect(page.getByTestId('goal-basis-badge-FIIP11')).toContainText(
      /Cotas/i,
    );
    await expect(page.getByTestId('goal-pace-badge-FIIP11')).toBeVisible();

    // 2. /carteira layouts + visible columns popover
    await page.goto('/carteira?demo=1');
    await waitForAppReady(page);

    await expect(page.getByTestId('wallet-page')).toBeVisible();
    await page.getByTestId('wallet-layout-table').click();
    await expect(page.getByTestId('wallet-asset-row-FIIP11')).toBeVisible();

    await page.getByTestId('wallet-layout-grid').click();
    await expect(page.getByTestId('wallet-asset-row-FIIP11')).toBeVisible();

    await page.getByTestId('wallet-columns-btn').click();
    const sectorToggle = page.getByTestId('wallet-column-toggle-sector');
    await expect(sectorToggle).toBeVisible();
    await sectorToggle.click();
  });

  test('verifies top Sidebar toggle, Header + Adicionar Ativo, CommandPalette, and FII income calendar', async ({
    page,
    isMobile,
  }) => {
    await installMarketMocks(page);

    // 1. Header + Adicionar Ativo & top Sidebar toggle
    await page.goto('/?demo=1');
    await waitForAppReady(page);

    await expect(page.getByTestId('header-add-asset-btn')).toBeVisible();
    await page.getByTestId('header-add-asset-btn').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    if (!isMobile) {
      const toggleBtn = page.getByTestId('sidebar-toggle').first();
      const firstNav = page.getByTestId('nav-link-visao-geral');
      await expect(toggleBtn).toBeVisible();
      const toggleBox = await toggleBtn.boundingBox();
      const navBox = await firstNav.boundingBox();
      expect(toggleBox).not.toBeNull();
      expect(navBox).not.toBeNull();
      if (toggleBox && navBox) {
        // Expand/collapse button is now at the TOP of the Sidebar, above nav items.
        expect(toggleBox.y).toBeLessThan(navBox.y);
      }

      // CommandPalette opens with Ctrl+K
      await page.keyboard.press('Control+k');
      await expect(page.getByTestId('command-palette')).toBeVisible();
      await page.getByTestId('command-palette-input').fill('FIIP11');
      await page.keyboard.press('Escape');
    }

    // 2. FII Detail: "Quanto recebo e quando?" + Dividend Calendar (DOM–SÁB)
    await page.goto('/ativos/FIIP11?demo=1');
    await waitForAppReady(page);

    await expect(page.getByTestId('asset-income-when')).toBeVisible();
    await expect(page.getByTestId('asset-dividend-calendar')).toBeVisible();
    await expect(page.getByTestId('dividend-calendar-month')).toBeVisible();
  });

  test('uses AssetAutocomplete & custom funding category in /lancamentos and saves personalization in Settings', async ({
    page,
  }) => {
    const marketRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/market/')) {
        marketRequests.push(req.url());
      }
    });

    await page.goto('/lancamentos?demo=1');
    await waitForAppReady(page);

    // 1. TransactionForm: AssetAutocomplete (zero /api/market/* in Demo) + custom funding category
    await page.getByTestId('new-transaction-btn').click();
    await expect(page.getByTestId('transaction-form')).toBeVisible();

    await page.getByTestId('order-asset-select').selectOption('__new__');
    const newTickerInput = page.getByTestId('order-new-ticker-input');
    await expect(newTickerInput).toBeVisible();
    await newTickerInput.fill('ITSA4');

    await page
      .getByTestId('order-funded-by-select')
      .selectOption('__new_custom_category__');
    await expect(page.getByTestId('new-funding-category-row')).toBeVisible();
    await page.getByTestId('new-funding-category-input').fill('Restituição IR');
    await page.getByTestId('new-funding-category-save').click();

    await expect(page.getByTestId('order-funded-by-select')).toHaveValue(
      'cat:Restituição IR',
    );
    await page.getByTestId('transaction-form-cancel').click();

    // Demo mode must still make ZERO /api/market/* calls
    expect(marketRequests).toHaveLength(0);

    // 2. Corporate Actions tab is accessible
    await page.getByTestId('tab-corporate').click();
    await expect(page.getByTestId('corporate-action-form')).toBeVisible();

    // 3. Settings Personalization: toggle optional nav & home widget
    await page.getByTestId('tab-settings').click();
    await expect(page.getByTestId('settings-panel')).toBeVisible();
    await expect(page.getByTestId('toggle-widget-watchlist')).toBeVisible();
    await page.getByTestId('toggle-widget-watchlist').click();
    await page.getByTestId('settings-save-btn').click();
  });
});
