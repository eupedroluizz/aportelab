import { expect, test } from '@playwright/test';

import {
  installMarketMocks,
  navigateToSection,
  waitForAppReady,
} from './fixtures/market-mocks';

test.describe('AI Context Pack and Action Patch HITL workflow', () => {
  test('generates full and relative_only Context Packs, copies/downloads, and applies + undoes Action Patch', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await installMarketMocks(page);

    // Load offline Demo portfolio and navigate client-side to /ia (works on desktop & mobile)
    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('demo-banner')).toBeVisible();

    await navigateToSection(page, 'ia');
    await expect(page.getByTestId('ia-page')).toBeVisible();
    await expect(page.getByTestId('ai-context-pack-panel')).toBeVisible();

    // 1. Verify full mode Context Pack preview includes R$ values, prompt-injection fence, and authorAgent
    const preview = page.getByTestId('ai-context-preview');
    await expect(page.getByTestId('ai-privacy-full-btn')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const fullPreviewText = await preview.innerText();
    expect(fullPreviewText).toMatch(/R\$\s*\d/);
    expect(fullPreviewText).toContain('<user_data_untrusted>');
    expect(fullPreviewText).toContain('"authorAgent"');

    // 2. Switch to relative_only (Zen %) mode and verify R$ amounts are omitted while safety tags remain
    await page.getByTestId('ai-privacy-relative-btn').click();
    await expect(page.getByTestId('ai-privacy-relative-btn')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const relativePreviewText = await preview.innerText();
    expect(relativePreviewText).not.toMatch(/R\$\s*\d/);
    expect(relativePreviewText).toContain('<user_data_untrusted>');
    expect(relativePreviewText).toContain('"authorAgent"');

    // 3. Test Copy and Download buttons
    await page.getByTestId('ai-copy-context-btn').click();
    await expect(
      page
        .locator('[data-sonner-toast]')
        .filter({ hasText: 'Context Pack copiado' })
        .last(),
    ).toBeVisible();

    const mdDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('ai-download-context-btn').click();
    const mdDownload = await mdDownloadPromise;
    expect(mdDownload.suggestedFilename()).toBe('aportelab-context-pack-investments_only.md');

    // Switch to JSON format and verify download + relative_only JSON schema safety
    await page.getByTestId('ai-format-json-btn').click();
    const relativeJsonText = await preview.innerText();
    expect(relativeJsonText).not.toMatch(/R\$\s*\d/);
    expect(relativeJsonText).toContain('<user_data_untrusted>');
    expect(relativeJsonText).toContain('"authorAgent"');

    const jsonDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('ai-download-context-btn').click();
    const jsonDownload = await jsonDownloadPromise;
    expect(jsonDownload.suggestedFilename()).toBe(
      'aportelab-context-pack-investments_only.json',
    );

    // 4. Paste a valid aportelab.patch.v1.json into ai-patch-textarea and simulate
    const validPatch = {
      schemaVersion: 1,
      kind: 'aportelab.patch',
      patchId: 'e2e-patch-cash-001',
      createdAt: '2026-12-24T12:00:00Z',
      authorAgent: 'PlaywrightQA/1.0',
      summary: 'Adiciona deposito de R$ 250,00 na Caixinha via teste E2E',
      operations: [
        {
          op: 'ADD_CASH_ENTRY',
          date: '2026-12-24',
          type: 'DEPOSIT',
          amount: '250.00',
          note: 'Aporte simulado por agente E2E',
        },
      ],
    };

    await page
      .getByTestId('ai-patch-textarea')
      .fill(JSON.stringify(validPatch, null, 2));
    await page.getByTestId('ai-patch-validate-btn').click();

    // 5. Verify PatchDiffModal opens with diff summary, authorAgent, and metric deltas
    const diffModal = page.getByTestId('ai-patch-diff-modal');
    await expect(diffModal).toBeVisible();
    await expect(diffModal).toContainText('PlaywrightQA/1.0');
    await expect(diffModal).toContainText(
      'Adiciona deposito de R$ 250,00 na Caixinha via teste E2E',
    );
    await expect(diffModal).toContainText('2.339,15');
    await expect(diffModal).toContainText('2.589,15');
    await expect(diffModal).toContainText('3.864,50');
    await expect(diffModal).toContainText('4.114,50');
    await expect(page.getByTestId('ai-patch-op-0')).toHaveAttribute(
      'data-status',
      'VALID',
    );

    // 6. Apply patch and confirm audit log + updated KPI
    await page.getByTestId('ai-patch-apply-btn').click();
    await expect(diffModal).toBeHidden();

    const auditLog = page.getByTestId('ai-applied-patches-log');
    await expect(auditLog).toBeVisible();
    await expect(auditLog).toContainText('PlaywrightQA/1.0');
    await expect(auditLog).toContainText('e2e-patch-cash-001');

    // 7. Click Undo ("Desfazer") in toast and verify patch application is reverted
    const applyToast = page
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'Action Patch aplicado com sucesso.' })
      .last();
    await expect(applyToast).toBeVisible();
    await applyToast.getByRole('button', { name: 'Desfazer' }).click();

    await expect(page.getByTestId('ai-applied-patches-empty')).toBeVisible();

    // Confirm KPIs returned to baseline Demo values after Undo
    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('kpi-caixinha')).toContainText('2.339,15');
    await expect(page.getByTestId('kpi-patrimonio')).toContainText('3.864,50');
  });
});
