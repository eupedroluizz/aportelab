import { expect, test } from '@playwright/test';

import {
  navigateToSection,
  waitForAppReady,
} from './fixtures/market-mocks';

test.describe('v1.2a Monthly Planning, Multi-Class Taxes (/impostos) & Zen Mode', () => {
  test('desktop 1440x900: monthly waterfall execution + undo, /impostos tabs, Zen zero-leakage & Context Pack', async ({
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

    // 1. Cofrinhos -> Monthly Planning (enabled in demo) -> Execute Waterfall + Undo
    await navigateToSection(page, 'cofrinhos');
    await expect(page.getByTestId('cofrinhos-page')).toBeVisible();
    await expect(page.getByTestId('monthly-planning-tab')).toBeVisible();
    await expect(page.getByTestId('monthly-shield-badge')).toBeVisible();

    const globalBefore = (await page.getByTestId('cofrinhos-kpi-global').textContent()) ?? '';
    await page.getByTestId('execute-monthly-distribution-btn').click();
    await expect(page.getByTestId('waterfall-execution-panel')).toBeVisible();
    await page.getByTestId('waterfall-amount-input').fill('1000.00');
    await page.getByTestId('confirm-monthly-distribution-btn').click();
    await expect(page.getByTestId('waterfall-execution-panel')).toBeHidden();

    // Balance should change after distribution
    await expect(page.getByTestId('cofrinhos-kpi-global')).not.toHaveText(globalBefore);

    // Undo restores previous balance
    await page.getByTestId('monthly-undo-btn').click();
    await expect(page.getByTestId('cofrinhos-kpi-global')).toHaveText(globalBefore);

    // 2. Navigate to /impostos -> verify educational banner & all 4 tabs
    await navigateToSection(page, 'impostos');
    await expect(page.getByTestId('impostos-page')).toBeVisible();
    await expect(page.getByTestId('tax-compliance-banner')).toBeVisible();
    await expect(page.getByTestId('tax-compliance-banner')).toContainText('CVM');

    await expect(page.getByTestId('tab-tax-b3-content')).toBeVisible();

    await page.getByTestId('tab-tax-domains').click();
    await expect(page.getByTestId('tab-tax-domains-content')).toBeVisible();
    await expect(page.getByTestId('tab-tax-domains-content')).toContainText('DARF 4600');
    await expect(page.getByTestId('tab-tax-domains-content')).toContainText('14.754');

    await page.getByTestId('tab-tax-dividends').click();
    await expect(page.getByTestId('tab-tax-dividends-content')).toBeVisible();
    await expect(page.getByTestId('tab-tax-dividends-content')).toContainText('17,5%');

    await page.getByTestId('tab-tax-bens').click();
    await expect(page.getByTestId('tab-tax-bens-content')).toBeVisible();
    await expect(page.getByTestId('bens-row-FIIP11')).toBeVisible();

    // 3. Activate Zen Mode -> verify zero monetary leakage on /impostos and /cofrinhos
    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.locator('[data-zen-mode="true"]')).toBeVisible();

    // Copy button in Bens e Direitos must be disabled in Zen Mode
    await expect(page.getByTestId('copy-bens-FIIP11')).toBeDisabled();
    const impostosText = (await page.getByTestId('impostos-page').textContent()) ?? '';
    expect(impostosText).not.toMatch(/R\$\s*\d/);

    await navigateToSection(page, 'cofrinhos');
    await expect(page.getByTestId('monthly-planning-tab')).toBeVisible();
    const monthlyText = (await page.getByTestId('monthly-planning-tab').textContent()) ?? '';
    expect(monthlyText).not.toMatch(/R\$\s*\d/);

    // 4. AI Context Pack in Zen Mode (relative_only) for piggy_banks_only and full -> zero R$
    await navigateToSection(page, 'ia');
    await expect(page.getByTestId('ai-hub-page')).toBeVisible();

    const scopeSelect = page.getByTestId('ai-pack-scope-select');
    if (await scopeSelect.isVisible()) {
      await scopeSelect.selectOption('piggy_banks_only');
      const previewPiggy = (await page.getByTestId('ai-context-preview').textContent()) ?? '';
      expect(previewPiggy).toContain('Monthly planning');
      expect(previewPiggy).not.toContain('R$');

      await scopeSelect.selectOption('full');
      const previewFull = (await page.getByTestId('ai-context-preview').textContent()) ?? '';
      expect(previewFull).toContain('Monthly planning');
      expect(previewFull).toContain('Tax summary');
      expect(previewFull).not.toContain('R$');
    }

    expect(consoleErrors).toEqual([]);
  });

  test('mobile 375x812: zero horizontal overflow in /cofrinhos and /impostos', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/?demo=1');
    await waitForAppReady(page);

    await page.goto('/cofrinhos?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('monthly-planning-tab')).toBeVisible();
    const cofrinhosOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(cofrinhosOverflow).toBeLessThanOrEqual(2);

    await page.goto('/impostos?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('impostos-page')).toBeVisible();
    const impostosOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(impostosOverflow).toBeLessThanOrEqual(2);
  });
});
