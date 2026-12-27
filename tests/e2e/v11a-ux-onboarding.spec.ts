import { expect, test } from '@playwright/test';

import {
  installMarketMocks,
  waitForAppReady,
} from './fixtures/market-mocks';

test.describe('v1.1a UX: Expandable Sidebar, /carteira, 4-step Onboarding & /ajuda', () => {
  test('toggles expandable desktop sidebar, persists state, and opens GlossaryHelp on Sem backup', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Desktop sidebar toggle only renders on desktop viewports.');
    await installMarketMocks(page);

    await page.goto('/?demo=1');
    await waitForAppReady(page);

    const sidebarToggle = page.getByTestId('sidebar-toggle');
    await expect(sidebarToggle).toBeVisible();

    // Toggle sidebar expanded state and verify persistence across reload.
    await sidebarToggle.click();
    await expect(page.getByText('Minha Carteira').first()).toBeVisible();

    await page.reload();
    await waitForAppReady(page);
    await expect(page.getByText('Minha Carteira').first()).toBeVisible();

    // GlossaryHelp next to "Sem backup" badge opens explanation popover.
    const backupHelp = page.getByTestId('glossary-help-sem_backup');
    if (await backupHelp.isVisible()) {
      await backupHelp.click();
      await expect(page.getByText(/cópia de segurança/i)).toBeVisible();
    }
  });

  test('navigates /carteira with Comprados, Favoritos (Radar), Todos tabs and search filter', async ({
    page,
  }) => {
    await installMarketMocks(page);

    await page.goto('/carteira?demo=1');
    await waitForAppReady(page);

    await expect(page.getByTestId('wallet-page')).toBeVisible();
    await expect(page.getByTestId('wallet-tab-owned')).toBeVisible();
    await expect(page.getByTestId('wallet-tab-watchlist')).toBeVisible();
    await expect(page.getByTestId('wallet-tab-all')).toBeVisible();

    // Owned tab should show demo portfolio assets (e.g. FIIP11).
    await page.getByTestId('wallet-tab-owned').click();
    await expect(page.getByTestId('wallet-asset-row-FIIP11')).toBeVisible();

    // Watchlist tab should show demo radar assets (e.g. TECH11).
    await page.getByTestId('wallet-tab-watchlist').click();
    await expect(page.getByTestId('wallet-asset-row-TECH11')).toBeVisible();

    // Search filter narrows down results cleanly.
    await page.getByTestId('wallet-tab-all').click();
    const searchInput = page.getByTestId('wallet-search-input');
    await searchInput.fill('BANK4');
    await expect(page.getByTestId('wallet-asset-row-BANK4')).toBeVisible();
    await expect(page.getByTestId('wallet-asset-row-FIIP11')).toHaveCount(0);
  });

  test('completes 4-step QuickStartWizard with PIN + mixed portfolio/watchlist assets and shows zero-qty asset in /carteira Todos', async ({
    page,
  }) => {
    await installMarketMocks(page);

    await page.goto('/');
    await waitForAppReady(page);

    await expect(page.getByTestId('welcome-gate')).toBeVisible();
    await page.getByTestId('welcome-scratch-btn').click();
    await expect(page.getByTestId('quick-start-wizard')).toBeVisible();
    await expect(page.getByTestId('quick-start-close-btn')).toBeVisible();

    // Step 1: Profile & optional local PIN (must auto-unlock current session on finish)
    await page.locator('#wiz-display-name').fill('Investidor Teste');
    await page.locator('#wiz-wallet-name').fill('Carteira v1.1a');
    await page.locator('#wiz-pin').fill('1234');
    await page.getByTestId('quick-start-next-btn').click();

    // Step 2: Mixed destination selection via B3 autocomplete (ITSA4 -> portfolio, MXRF11 -> watchlist)
    const autocompleteInput = page.getByTestId('quick-start-ticker-input');
    const statusSelect = page.locator('select').first();

    await statusSelect.selectOption('portfolio');
    await autocompleteInput.fill('ITSA4');
    await page.getByRole('button', { name: /ITSA4/i }).first().click();

    await statusSelect.selectOption('watchlist');
    await autocompleteInput.fill('MXRF11');
    await page.getByRole('button', { name: /MXRF11/i }).first().click();

    await expect(page.getByTestId('wizard-chip-ITSA4')).toContainText('Carteira');
    await expect(page.getByTestId('wizard-chip-MXRF11')).toContainText('Radar');
    await page.getByTestId('quick-start-next-btn').click();

    // Step 3: Goals & Challenge
    await expect(page.getByText('Metas & Desafios')).toBeVisible();
    await page.getByTestId('quick-start-next-btn').click();

    // Step 4: Summary & Finish
    await expect(page.getByText('Tudo Pronto!')).toBeVisible();
    await expect(page.getByText('2 ativos')).toBeVisible();
    await page.getByTestId('quick-start-submit-btn').click();

    // Session is unlocked immediately despite PIN being set
    await waitForAppReady(page);
    await expect(page.getByTestId('local-lock-gate')).toHaveCount(0);
    await expect(page.getByTestId('home-dashboard')).toBeVisible();

    // Navigate to /carteira and verify zero-qty portfolio asset (ITSA4) appears in "Todos"
    await page.goto('/carteira');
    await waitForAppReady(page);
    await expect(page.getByTestId('wallet-page')).toBeVisible();

    // Comprados (qty > 0) is empty before first buy
    await page.getByTestId('wallet-tab-owned').click();
    await expect(page.getByTestId('wallet-asset-row-ITSA4')).toHaveCount(0);

    // Favoritos (Radar) shows MXRF11 only
    await page.getByTestId('wallet-tab-watchlist').click();
    await expect(page.getByTestId('wallet-asset-row-MXRF11')).toBeVisible();
    await expect(page.getByTestId('wallet-asset-row-ITSA4')).toHaveCount(0);

    // Todos shows BOTH zero-qty portfolio asset ITSA4 and watchlist asset MXRF11
    await page.getByTestId('wallet-tab-all').click();
    await expect(page.getByTestId('wallet-asset-row-ITSA4')).toBeVisible();
    await expect(page.getByTestId('wallet-asset-row-MXRF11')).toBeVisible();
  });

  test('renders /ajuda visual tutorial and filters searchable glossary cleanly', async ({
    page,
  }) => {
    await installMarketMocks(page);

    await page.goto('/ajuda?demo=1');
    await waitForAppReady(page);

    await expect(page.getByTestId('help-tutorial-page')).toBeVisible();
    await expect(page.getByTestId('glossary-item-bazin')).toBeVisible();
    await expect(page.getByTestId('glossary-item-sem_backup')).toBeVisible();

    const search = page.getByTestId('glossary-search');
    await search.fill('SHA-256');
    await expect(page.getByTestId('glossary-item-sem_backup')).toBeVisible();
    await expect(page.getByTestId('glossary-item-bazin')).toHaveCount(0);
  });
});
