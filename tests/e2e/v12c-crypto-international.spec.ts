import { expect, test } from '@playwright/test';

import { waitForAppReady } from './fixtures/market-mocks';

test.describe('v1.2c Crypto, International & Multi-Market Experience', () => {
  test('desktop 1440x900: Demo v7 BTCDEMO (8dp, no Bazin/Graham/Magic Number) & USADEMO (USD + BRL), multi-class autocomplete, AddAssetDialog currency/custody, Wallet filters & Zen zero-leak, 0 /api/market/* calls', async ({
    page,
  }) => {
    const marketApiRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/market/')) {
        marketApiRequests.push(req.url());
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. BTCDEMO Raio-X: 8dp quantity, custody & DARF 4600 card, no Bazin/Graham/Magic Number
    await page.goto('/ativos/BTCDEMO?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('asset-detail-page')).toBeVisible();
    const btcMainText = (await page.locator('main').textContent()) ?? '';
    expect(btcMainText).toContain('0,0025');
    expect(btcMainText).not.toMatch(/\bMagic Number\b/i);
    expect(btcMainText).not.toMatch(/Preço Teto \(Bazin\)/i);
    expect(btcMainText).not.toMatch(/\bGraham\b/i);
    await expect(page.getByTestId('asset-fiscal-enquadramento')).toContainText(
      /DARF 4600/i,
    );

    // 2. USADEMO Raio-X: USD + BRL equivalent, Lei 14.754/2023 + Withholding 30%, no Bazin/Graham/Magic Number
    await page.goto('/ativos/USADEMO?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('asset-detail-page')).toBeVisible();
    const usaMainText = (await page.locator('main').textContent()) ?? '';
    expect(usaMainText).toMatch(/US\$|USD/);
    expect(usaMainText).toMatch(/R\$/);
    expect(usaMainText).not.toMatch(/\bMagic Number\b/i);
    expect(usaMainText).not.toMatch(/Preço Teto \(Bazin\)/i);
    await expect(page.getByTestId('asset-fiscal-enquadramento')).toContainText(
      /14\.754\/2023/i,
    );

    // 3. Multi-class Autocomplete & AddAssetDialog currency + custody selectors
    await page.goto('/carteira?demo=1');
    await waitForAppReady(page);
    await page.getByTestId('wallet-add-asset-btn').click();
    await expect(page.getByTestId('add-asset-ticker')).toBeVisible();

    // Filter Cripto -> BTC
    await page.getByTestId('autocomplete-filter-cripto').click();
    await page.getByTestId('add-asset-ticker').fill('BTC');
    const btcOption = page.getByTestId('autocomplete-item-BTC');
    await expect(btcOption).toBeVisible();
    await expect(btcOption).toContainText(/Cripto/i);
    await btcOption.click();
    await expect(page.getByTestId('add-asset-currency')).toBeVisible();
    await expect(page.getByTestId('add-asset-custody')).toBeVisible();

    // Filter EUA -> VOO
    await page.getByTestId('autocomplete-filter-eua').click();
    await page.getByTestId('add-asset-ticker').fill('VOO');
    const vooOption = page.getByTestId('autocomplete-item-VOO');
    await expect(vooOption).toBeVisible();
    await expect(vooOption).toContainText(/EUA/i);
    await vooOption.click();
    await expect(page.getByTestId('add-asset-currency')).toHaveValue('USD');
    await expect(page.getByTestId('add-asset-custody')).toHaveValue(
      'FOREIGN_EXCHANGE',
    );

    // Close dialog via Escape
    await page.keyboard.press('Escape');

    // 4. /carteira filters: Cripto & Exterior
    await page.getByTestId('wallet-class-filter').selectOption('CRYPTO');
    await expect(page.locator('main')).toContainText('BTCDEMO');
    await expect(page.locator('main')).not.toContainText('USADEMO');

    await page.getByTestId('wallet-class-filter').selectOption('INTERNATIONAL');
    await expect(page.locator('main')).toContainText('USADEMO');
    await expect(page.locator('main')).not.toContainText('BTCDEMO');

    await page.getByTestId('wallet-class-filter').selectOption('ALL');

    // 5. Zen Mode zero-leak on /carteira (no patrimonial R$ or US$ numeric amounts)
    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'true');
    const walletZenText = (await page.locator('main').textContent()) ?? '';
    expect(walletZenText).not.toContain('1.300,00');
    expect(walletZenText).not.toContain('1.219,50');
    expect(walletZenText).not.toContain('225,00');
    expect(walletZenText).not.toContain('0,0025');
    expect(walletZenText).not.toMatch(/US\$\s*[\d.,]+/);
    expect(walletZenText).toContain('•••••');

    // Zen Mode zero-leak on USADEMO Raio-X (no patrimonial R$ or US$ values)
    await page.goto('/ativos/USADEMO?demo=1');
    await waitForAppReady(page);
    const usaZenText = (await page.locator('main').textContent()) ?? '';
    expect(usaZenText).not.toContain('1.219,50');
    expect(usaZenText).not.toContain('225,00');
    expect(usaZenText).not.toContain('1.082,70');
    expect(usaZenText).toContain('•••••');

    // Disable Zen Mode
    await page.getByTestId('zen-mode-toggle').click();

    // 5b. /impostos?tab=bens: BTCDEMO displays 0,0025 (8dp, never truncated to 0)
    await page.goto('/impostos?tab=bens&demo=1');
    await waitForAppReady(page);
    const btcBensRow = page.locator('tr', { hasText: 'BTCDEMO' }).first();
    await expect(btcBensRow).toBeVisible();
    await expect(btcBensRow).toContainText('0,0025');

    // 5c. /impostos?tab=dividends: USADEMO USD dividend converted to BRL in foreign card, not mixed raw into Dividendos isentos
    await page.goto('/impostos?tab=dividends&demo=1');
    await waitForAppReady(page);
    const foreignCard = page.getByTestId('foreign-dividends-gross-brl');
    await expect(foreignCard).toBeVisible();
    await expect(foreignCard).toContainText(/54,00/);
    const exemptCard = page
      .getByTestId('tab-tax-dividends-content')
      .locator('div.rounded-lg', { hasText: 'Dividendos isentos' })
      .first();
    await expect(exemptCard).toBeVisible();
    const exemptText = (await exemptCard.textContent()) ?? '';
    expect(exemptText).not.toContain('54,00');

    // 6. Demo mode MUST make zero /api/market/* calls
    expect(marketApiRequests).toEqual([]);
  });

  test('mobile 375x812: zero horizontal overflow on /carteira, /ativos/BTCDEMO, /ativos/USADEMO and header legibility', async ({
    page,
  }) => {
    const marketApiRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/market/')) {
        marketApiRequests.push(req.url());
      }
    });

    await page.setViewportSize({ width: 375, height: 812 });

    for (const path of [
      '/carteira?demo=1',
      '/ativos/BTCDEMO?demo=1',
      '/ativos/USADEMO?demo=1',
    ]) {
      await page.goto(path);
      await waitForAppReady(page);
      const hasOverflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth + 1,
      );
      expect(hasOverflow, `Horizontal overflow on ${path}`).toBe(false);

      // Header Mobile 375x812: zero overlap between portfolio-name-badge and header-add-asset-btn
      const badge = page.getByTestId('portfolio-name-badge');
      const addBtn = page.getByTestId('header-add-asset-btn');
      await expect(badge).toBeVisible();
      await expect(addBtn).toBeVisible();
      const badgeBox = await badge.boundingBox();
      const addBtnBox = await addBtn.boundingBox();
      expect(badgeBox).not.toBeNull();
      expect(addBtnBox).not.toBeNull();
      if (badgeBox && addBtnBox) {
        const overlaps =
          badgeBox.x < addBtnBox.x + addBtnBox.width &&
          badgeBox.x + badgeBox.width > addBtnBox.x &&
          badgeBox.y < addBtnBox.y + addBtnBox.height &&
          badgeBox.y + badgeBox.height > addBtnBox.y;
        expect(overlaps, `Header badge overlaps add-asset button on ${path}`).toBe(false);
      }
    }

    expect(marketApiRequests).toEqual([]);
  });
});
