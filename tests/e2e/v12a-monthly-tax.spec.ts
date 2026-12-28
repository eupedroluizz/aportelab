import { expect, test } from '@playwright/test';

import {
  navigateToSection,
  waitForAppReady,
} from './fixtures/market-mocks';

test.describe('v1.2a Monthly Planning, Multi-Class Taxes (/impostos) & Zen Mode', () => {
  test('desktop 1440x900: sidebar sub-tabs, /cofrinhos tabs & CRUD, /impostos summary & demo sale, Zen zero-leakage & Context Pack', async ({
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

    // 0. Expand sidebar and check expandable sub-tabs
    await page.getByTestId('sidebar-toggle').click();
    await expect(page.getByTestId('nav-toggle-cofrinhos')).toBeVisible();
    await expect(page.getByTestId('nav-toggle-impostos')).toBeVisible();
    await expect(page.getByTestId('nav-toggle-lancamentos')).toBeVisible();

    await page.getByTestId('nav-toggle-cofrinhos').click();
    await expect(page.getByTestId('nav-sub-cofrinhos-planejamento')).toBeVisible();

    // 1. Cofrinhos -> click sub-tab Planejamento Mensal via sidebar
    await page.getByTestId('nav-sub-cofrinhos-planejamento').click();
    await expect(page).toHaveURL(/\/cofrinhos\?tab=planejamento/);
    await expect(page.getByTestId('cofrinhos-page')).toBeVisible();
    await expect(page.getByTestId('tab-cofrinhos')).toBeVisible();
    await expect(page.getByTestId('tab-extrato')).toBeVisible();
    await expect(page.getByTestId('tab-planejamento')).toBeVisible();
    await expect(page.getByTestId('monthly-planning-tab')).toBeVisible();
    await expect(page.getByTestId('monthly-shield-badge')).toBeVisible();

    // 1a. Execute Waterfall + Undo
    const globalBefore = (await page.getByTestId('cofrinhos-kpi-global').textContent()) ?? '';
    await page.getByTestId('execute-monthly-distribution-btn').click();
    await expect(page.getByTestId('waterfall-execution-panel')).toBeVisible();
    await page.getByTestId('waterfall-amount-input').fill('1000.00');
    await page.getByTestId('confirm-monthly-distribution-btn').click();
    await expect(page.getByTestId('waterfall-execution-panel')).toBeHidden();
    await expect(page.getByTestId('cofrinhos-kpi-global')).not.toHaveText(globalBefore);

    await page.getByTestId('monthly-undo-btn').click();
    await expect(page.getByTestId('cofrinhos-kpi-global')).toHaveText(globalBefore);

    // 1b. Inline Waterfall CRUD (create new waterfall)
    await page.getByTestId('create-waterfall-btn').click();
    await expect(page.getByTestId('waterfall-editor-form')).toBeVisible();
    await page.getByTestId('waterfall-name-input').fill('Cascata Teste E2E');
    await page.getByTestId('save-waterfall-btn').click();
    await expect(page.getByTestId('waterfall-crud-section')).toContainText('Cascata Teste E2E');

    // 1c. Checklist month navigation
    const monthBefore = (await page.getByTestId('checklist-current-month').textContent()) ?? '';
    await page.getByTestId('month-nav-next').click();
    await expect(page.getByTestId('checklist-current-month')).not.toHaveText(monthBefore);
    await page.getByTestId('month-nav-prev').click();
    await expect(page.getByTestId('checklist-current-month')).toHaveText(monthBefore);

    // 1d. Shield alerts expandable button (if > 8 alerts in demo)
    const toggleAlertsBtn = page.getByTestId('toggle-all-shield-alerts-btn');
    if (await toggleAlertsBtn.isVisible().catch(() => false)) {
      await toggleAlertsBtn.click();
      await expect(toggleAlertsBtn).toContainText('Mostrar menos');
    }

    // 2. Navigate to /impostos -> verify Resumo Simples, live demo 2026-03 row, Escape popover & all 4 tabs
    await page.getByTestId('nav-toggle-impostos').click();
    await page.getByTestId('nav-sub-impostos-b3').click();
    await expect(page).toHaveURL(/\/impostos\?tab=b3/);
    await expect(page.getByTestId('impostos-page')).toBeVisible();
    await expect(page.getByTestId('tax-compliance-banner')).toBeVisible();
    await expect(page.getByTestId('tax-compliance-banner')).toContainText('CVM');
    await expect(page.getByTestId('impostos-page')).toContainText('Resumo Simples da sua Situação Fiscal');
    await expect(page.getByTestId('tab-tax-b3-content')).toBeVisible();

    // Verify GlossaryHelp popover closes immediately with Escape
    await page.getByTestId('glossary-help-darf_6015').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // Demo sale (BANK4 in 2026-03) renders a real row in DARF 6015 monthly table
    await expect(page.getByTestId('tab-tax-b3-content')).toContainText('03/2026');

    await page.getByTestId('tab-tax-domains').click();
    await expect(page).toHaveURL(/\/impostos\?tab=domains/);
    await expect(page.getByTestId('tab-tax-domains-content')).toBeVisible();
    await expect(page.getByTestId('tab-tax-domains-content')).toContainText('DARF 4600');
    await expect(page.getByTestId('tab-tax-domains-content')).toContainText('14.754');
    await expect(page.getByTestId('tab-tax-domains-content')).toContainText('Registrar operação em Lançamentos');

    await page.getByTestId('tab-tax-dividends').click();
    await expect(page).toHaveURL(/\/impostos\?tab=dividends/);
    await expect(page.getByTestId('tab-tax-dividends-content')).toBeVisible();
    await expect(page.getByTestId('tab-tax-dividends-content')).toContainText('17,5%');

    await page.getByTestId('tab-tax-bens').click();
    await expect(page).toHaveURL(/\/impostos\?tab=bens/);
    await expect(page.getByTestId('tab-tax-bens-content')).toBeVisible();
    await expect(page.getByTestId('bens-row-FIIP11')).toBeVisible();

    // 2b. Verify /lancamentos?tab=settings direct navigation
    await page.goto('/lancamentos?tab=settings&demo=1');
    await waitForAppReady(page);
    await expect(page).toHaveURL(/\/lancamentos\?tab=settings/);

    // 3. Activate Zen Mode -> verify zero monetary leakage on /impostos and /cofrinhos
    await page.goto('/impostos?tab=bens&demo=1');
    await waitForAppReady(page);
    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.locator('main[data-zen-mode="true"]')).toBeVisible();

    // Copy button in Bens e Direitos must be disabled in Zen Mode
    await expect(page.getByTestId('copy-bens-FIIP11')).toBeDisabled();
    const impostosText = (await page.getByTestId('impostos-page').textContent()) ?? '';
    expect(impostosText).not.toMatch(/R\$\s*\d/);

    await page.goto('/cofrinhos?tab=planejamento&demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('monthly-planning-tab')).toBeVisible();
    const monthlyText = (await page.getByTestId('monthly-planning-tab').textContent()) ?? '';
    expect(monthlyText).not.toMatch(/R\$\s*\d/);

    // 4. AI Context Pack in Zen Mode (relative_only) for piggy_banks_only and full -> zero R$
    await navigateToSection(page, 'ia');
    await expect(page.getByTestId('ai-context-pack-panel')).toBeVisible();

    await page.getByTestId('ai-scope-piggy-banks-btn').click();
    await expect(page.getByTestId('ai-context-preview')).toContainText('Monthly planning');
    await expect(page.getByTestId('ai-context-preview')).not.toContainText('R$');

    await page.getByTestId('ai-scope-full-btn').click();
    await expect(page.getByTestId('ai-context-preview')).toContainText('Monthly planning');
    await expect(page.getByTestId('ai-context-preview')).toContainText('Tax summary');
    await expect(page.getByTestId('ai-context-preview')).not.toContainText('R$');

    expect(consoleErrors).toEqual([]);
  });

  test('mobile 375x812: zero horizontal overflow in /cofrinhos and /impostos', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/?demo=1');
    await waitForAppReady(page);

    await page.goto('/cofrinhos?tab=planejamento&demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('monthly-planning-tab')).toBeVisible();
    const cofrinhosOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(cofrinhosOverflow).toBeLessThanOrEqual(2);

    await page.goto('/impostos?tab=b3&demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('impostos-page')).toBeVisible();
    const impostosOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(impostosOverflow).toBeLessThanOrEqual(2);
  });
});
