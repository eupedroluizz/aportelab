import { expect, test } from '@playwright/test';

import {
  installMarketMocks,
  navigateToSection,
  waitForAppReady,
} from './fixtures/market-mocks';

test.describe('Portfolio CRUD, Challenge toggle, and Undo workflow', () => {
  test('creates portfolio from scratch, logs DEPOSIT + BUY, toggles Challenge cell, and undoes deletion', async ({
    page,
  }) => {
    await installMarketMocks(page);

    await page.goto('/');
    await waitForAppReady(page);

    // 1. Start from empty state via WelcomeGate -> QuickStartWizard
    await expect(page.getByTestId('welcome-gate')).toBeVisible();
    await page.getByTestId('welcome-scratch-btn').click();
    await expect(page.getByTestId('quick-start-wizard')).toBeVisible();

    await page.getByTestId('quick-start-name-input').fill('Carteira E2E AporteLab');
    await page.getByTestId('quick-start-ticker-input').fill('ITSA4');
    await page.getByTestId('quick-start-asset-class-select').selectOption('STOCK');
    await page.getByTestId('quick-start-challenge-checkbox').check();
    await page.getByTestId('quick-start-submit-btn').click();

    await expect(page.getByTestId('quick-start-wizard')).toBeHidden();
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(page.getByTestId('asset-row-ITSA4')).toBeVisible();

    // 2. Navigate to /lancamentos and register a DEPOSIT in Caixinha
    await navigateToSection(page, 'lancamentos');
    await expect(page.getByTestId('lancamentos-page')).toBeVisible();

    await page.getByTestId('new-transaction-btn').click();
    await expect(page.getByTestId('transaction-form')).toBeVisible();

    await page.getByTestId('transaction-kind-cash').click();
    await page.getByTestId('cash-type-select').selectOption('DEPOSIT');
    await page.getByTestId('cash-date-input').fill('2026-12-10');
    await page.getByTestId('cash-amount-input').fill('1000,00');
    await page.getByTestId('cash-note-input').fill('Deposito inicial E2E');
    await page.getByTestId('transaction-form-submit').click();

    await expect(page.getByTestId('transaction-form')).toBeHidden();
    await expect(page.getByTestId('transactions-list')).toContainText('Deposito inicial E2E');
    await expect(page.getByTestId('transactions-list')).toContainText('1.000,00');

    // 3. Register a BUY order for ITSA4 (10 shares @ R$ 10,00 -> R$ 100,00 debit)
    await page.getByTestId('new-transaction-btn').click();
    await expect(page.getByTestId('transaction-form')).toBeVisible();

    await page.getByTestId('transaction-kind-order').click();
    await page.getByTestId('order-side-select').selectOption('BUY');
    await page.getByTestId('order-date-input').fill('2026-12-10');
    await page.getByTestId('order-qty-input').fill('10');
    await page.getByTestId('order-unit-price-input').fill('10,00');
    await page.getByTestId('order-fees-input').fill('0');
    await page.getByTestId('order-note-input').fill('Compra inicial ITSA4 E2E');
    await page.getByTestId('transaction-form-submit').click();

    await expect(page.getByTestId('transaction-form')).toBeHidden();
    await expect(page.getByTestId('transactions-list')).toContainText('Compra inicial ITSA4 E2E');
    await expect(page.getByTestId('transactions-list')).toContainText('ITSA4');

    // 4. Verify KPIs reflect DEPOSIT + BUY on / (10 * R$ 12,50 = R$ 125,00 + R$ 900,00 cash = R$ 1.025,00)
    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('home-dashboard')).toBeVisible();
    await expect(page.getByTestId('kpi-caixinha')).toContainText('900,00');
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('1.025,00');

    // 5. Navigate to /metas and toggle a Challenge cell
    await navigateToSection(page, 'metas');
    await expect(page.getByTestId('metas-page')).toBeVisible();
    await expect(page.getByTestId('challenge-grid')).toBeVisible();

    const cell1 = page.getByTestId('challenge-cell-1');
    await expect(cell1).toHaveAttribute('data-status', 'OPEN');
    await cell1.click();

    const confirmCellBtn = page.getByTestId('challenge-cell-confirm');
    await expect(confirmCellBtn).toBeVisible();
    await confirmCellBtn.click();

    await expect(cell1).toHaveAttribute('data-status', 'COMPLETED');
    await expect(cell1).toHaveAttribute('aria-pressed', 'true');

    // 6. Navigate back to /lancamentos, delete the BUY order, and click Undo ("Desfazer") in sonner toast
    await navigateToSection(page, 'lancamentos');
    await expect(page.getByTestId('lancamentos-page')).toBeVisible();

    const orderItem = page
      .getByTestId('transactions-list')
      .locator('li[data-testid^="transaction-item-order-"]', {
        hasText: 'Compra inicial ITSA4 E2E',
      });
    await expect(orderItem).toBeVisible();

    await orderItem.getByRole('button', { name: /Excluir ordem de ITSA4/i }).click();
    await expect(page.getByTestId('delete-transaction-modal')).toBeVisible();
    await page.getByTestId('confirm-delete-btn').click();

    await expect(page.getByTestId('delete-transaction-modal')).toBeHidden();
    await expect(orderItem).toHaveCount(0);

    // Click "Desfazer" inside the Sonner toast and verify the deleted order is restored
    const deleteToast = page
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'Lançamento excluído.' })
      .last();
    await expect(deleteToast).toBeVisible();
    await deleteToast.getByRole('button', { name: 'Desfazer' }).click();

    await expect(orderItem).toBeVisible();
  });
});
