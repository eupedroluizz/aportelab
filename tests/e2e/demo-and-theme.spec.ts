import { expect, test } from '@playwright/test';

import {
  installMarketMocks,
  waitForAppReady,
} from './fixtures/market-mocks';

test.describe('Demo mode, theme toggle, and Zen Mode anti-leakage', () => {
  test('enters Demo mode in 1 click from WelcomeGate with zero /api/market/* calls', async ({
    page,
  }) => {
    const tracker = await installMarketMocks(page);

    await page.goto('/');
    await waitForAppReady(page);

    await expect(page.getByTestId('welcome-gate')).toBeVisible();

    // Ignore the initial empty-user-mode mount requests; Demo mode itself must make zero market calls.
    tracker.reset();

    await page.getByTestId('welcome-demo-btn').click();
    await waitForAppReady(page);

    await expect(page.getByTestId('demo-banner')).toBeVisible();
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('6.341,90');
    await expect(page.getByTestId('kpi-retorno-total')).toBeVisible();
    await expect(page.getByTestId('kpi-caixinha')).toContainText('2.339,15');

    expect(tracker.requests).toEqual([]);
  });

  test('activates Demo mode via /?demo=1 deep-link with strictly zero /api/market/* network requests', async ({
    page,
  }) => {
    const tracker = await installMarketMocks(page);

    await page.goto('/?demo=1');
    await waitForAppReady(page);

    await expect(page.getByTestId('demo-banner')).toBeVisible();
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('6.341,90');
    await expect(page.getByTestId('kpi-retorno-total')).toBeVisible();
    await expect(page.getByTestId('kpi-caixinha')).toContainText('2.339,15');
    await expect(page.getByTestId('asset-row-FIIP11')).toBeVisible();

    expect(tracker.requests).toEqual([]);
  });

  test('toggles Dark -> Light -> Dark cleanly via theme-toggle', async ({
    page,
  }) => {
    await installMarketMocks(page);

    await page.goto('/?demo=1');
    await waitForAppReady(page);

    const html = page.locator('html');
    const themeToggle = page.getByTestId('theme-toggle');

    await expect(html).toHaveClass(/\bdark\b/);

    await themeToggle.click();
    await expect(html).not.toHaveClass(/\bdark\b/);
    await expect(html).toHaveClass(/\blight\b/);

    await themeToggle.click();
    await expect(html).toHaveClass(/\bdark\b/);
  });

  test('enforces Zen Mode anti-leakage in KPIs/positions and preserves state across reload with zero FOUC', async ({
    page,
  }) => {
    await installMarketMocks(page);

    await page.goto('/?demo=1');
    await waitForAppReady(page);

    // Confirm real demo monetary figures are visible before activating Zen Mode.
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('6.341,90');
    await expect(page.getByTestId('kpi-caixinha')).toContainText('2.339,15');

    const zenToggle = page.getByTestId('zen-mode-toggle');
    await zenToggle.click();

    const html = page.locator('html');
    const main = page.locator('main[data-loading="false"]');

    await expect(html).toHaveAttribute('data-zen-mode', 'true');
    await expect(main).toHaveAttribute('data-zen-mode', 'true');
    await expect(zenToggle).toHaveAttribute('aria-pressed', 'true');

    const assertAntiLeakage = async () => {
      const sensitiveKpis = [
        'kpi-patrimonio',
        'kpi-valor-em-ativos',
        'kpi-valor-investido',
        'kpi-caixinha',
        'kpi-retorno-total',
        'kpi-proventos',
        'kpi-yoc',
        'kpi-metas',
      ];

      for (const testId of sensitiveKpis) {
        const text = (await page.getByTestId(testId).innerText()).trim();
        expect(text).toContain('•••');
        expect(text).not.toMatch(/R\$\s*\d/);
        expect(text).not.toContain('6.341,90');
        expect(text).not.toContain('2.339,15');
        expect(text).not.toContain('1.525,35');
        expect(text).not.toContain('3.700,00');
        expect(text).not.toContain('119,85');
      }

      // Verify owned quantities and sensitive position values are masked in the DOM.
      const sensitiveMoneyValues = main.locator('[data-money-value][data-zen-masked="true"]');
      const maskedCount = await sensitiveMoneyValues.count();
      expect(maskedCount).toBeGreaterThan(10);

      const quantityNodes = main.locator('[data-money-kind="quantity"]');
      const qtyCount = await quantityNodes.count();
      expect(qtyCount).toBeGreaterThanOrEqual(6);
      for (let i = 0; i < qtyCount; i += 1) {
        const node = quantityNodes.nth(i);
        await expect(node).toHaveAttribute('data-zen-masked', 'true');
        await expect(node).toHaveText('••••');
      }

      const positionsSection = page.locator('section[aria-label="Posições da carteira"]');
      const positionsText = await positionsSection.innerText();
      expect(positionsText).toContain('••••');
      for (const secretAmount of [
        '211,00',
        '320,00',
        '252,60',
        '292,00',
        '301,25',
        '148,50',
      ]) {
        expect(positionsText).not.toContain(secretAmount);
      }
    };

    await assertAntiLeakage();

    // Reload and confirm zero FOUC: Zen Mode stays active from pre-hydration script through hydration.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(html).toHaveAttribute('data-zen-mode', 'true');
    await waitForAppReady(page);
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(main).toHaveAttribute('data-zen-mode', 'true');
    await expect(zenToggle).toHaveAttribute('aria-pressed', 'true');

    await assertAntiLeakage();
  });
});
