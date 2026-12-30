import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

import {
  completeQuickStartWizard,
  installMarketMocks,
  navigateToSection,
  resetBrowserStorage,
  waitForAppReady,
} from './fixtures/market-mocks';

test.describe('v1.2d Encrypted Backup (.aportelab.enc), BYOK/Ollama Chat & Phase 0 Fixes', () => {
  test('exports and imports .aportelab.enc round-trip and rejects wrong passphrase', async ({
    page,
  }, testInfo) => {
    await installMarketMocks(page);

    await page.goto('/');
    await waitForAppReady(page);

    await page.getByTestId('welcome-scratch-btn').click();
    await expect(page.getByTestId('quick-start-wizard')).toBeVisible();
    await completeQuickStartWizard(page, {
      name: 'Carteira Enc E2E',
      tickers: ['ITSA4'],
    });
    await expect(page.getByTestId('home-dashboard')).toBeVisible();

    await navigateToSection(page, 'lancamentos');
    await page.getByTestId('tab-settings').click();
    await expect(page.getByTestId('encrypted-backup-section')).toBeVisible();

    const passphrase = 'Senha-Forte-E2E-2026!';
    await page.getByTestId('enc-export-passphrase').fill(passphrase);
    await page.getByTestId('enc-export-confirm').fill(passphrase);

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('enc-export-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.aportelab\.enc$/);

    const savedPath = testInfo.outputPath(download.suggestedFilename());
    await download.saveAs(savedPath);
    const encRaw = await readFile(savedPath, 'utf-8');
    const encParsed = JSON.parse(encRaw) as {
      format?: string;
      version?: number;
      kdf?: { iterations?: number };
      cipher?: { algorithm?: string };
    };
    expect(encParsed.format).toBe('aportelab.encrypted-backup');
    expect(encParsed.version).toBe(1);
    expect(encParsed.kdf?.iterations).toBeGreaterThanOrEqual(600_000);
    expect(encParsed.cipher?.algorithm).toBe('AES-256-GCM');
    expect(encRaw).not.toContain('Carteira Enc E2E');

    // Wipe browser storage and start fresh with a different portfolio
    await resetBrowserStorage(page);
    await page.goto('/');
    await waitForAppReady(page);
    await page.getByTestId('welcome-scratch-btn').click();
    await completeQuickStartWizard(page, {
      name: 'Carteira Temporaria',
      tickers: ['BBAS3'],
    });
    await expect(page.getByTestId('home-dashboard')).toBeVisible();

    await navigateToSection(page, 'lancamentos');
    await page.getByTestId('tab-settings').click();
    await expect(page.getByTestId('encrypted-backup-section')).toBeVisible();

    // 1. Wrong passphrase must be rejected
    await page.getByTestId('enc-import-file').setInputFiles(savedPath);
    await page.getByTestId('enc-import-passphrase').fill('Senha-Errada-123!');
    await page.getByTestId('enc-import-btn').click();
    await expect(page.getByTestId('enc-import-error')).toBeVisible();

    // 2. Correct passphrase restores original portfolio
    await page.getByTestId('enc-import-passphrase').fill(passphrase);
    await page.getByTestId('enc-import-btn').click();
    await expect(page.getByTestId('enc-import-error')).toBeHidden();

    await navigateToSection(page, 'visao-geral');
    await expect(page.getByTestId('asset-row-ITSA4')).toBeVisible();
  });

  test('chat in /ia enforces Zen Mode relative_only and sends Action Patch to HITL panel without mutating DB', async ({
    page,
  }) => {
    await installMarketMocks(page);

    const capturedBodies: string[] = [];
    const proposedPatch = {
      schemaVersion: 4,
      kind: 'aportelab.patch',
      patchId: 'e2e-chat-hitl-001',
      createdAt: '2026-12-30T15:00:00Z',
      authorAgent: 'Ollama/llama3.2',
      summary: 'Atualizar banda de tolerância para revisão humana',
      operations: [
        {
          op: 'UPDATE_PORTFOLIO_GOALS',
          toleranceBandPct: '3.0',
        },
      ],
    };

    await page.route('**/api/chat', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers': 'content-type, authorization',
          },
        });
        return;
      }
      const postData = route.request().postData() ?? '';
      capturedBodies.push(postData);
      await route.fulfill({
        status: 200,
        headers: {
          'access-control-allow-origin': '*',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            role: 'assistant',
            content:
              'Segue proposta matemática para revisão humana (HITL):\n\n```json\n' +
              JSON.stringify(proposedPatch, null, 2) +
              '\n```',
          },
        }),
      });
    });

    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await navigateToSection(page, 'ia');
    await expect(page.getByTestId('ai-chat-panel')).toBeVisible();
    await expect(page.getByTestId('ai-chat-ram-notice')).toBeVisible();

    // Activate Zen Mode via header toggle and verify chat forces relative_only
    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.getByTestId('ai-chat-zen-lock')).toBeVisible();
    await expect(page.getByTestId('ai-chat-privacy-full')).toBeDisabled();

    // Send a chat message through mocked Ollama
    await page.getByTestId('ai-chat-input').fill('Proponha ajuste de tolerância');
    await page.getByTestId('ai-chat-send-btn').click();

    await expect(page.getByTestId('ai-chat-review-patch-btn')).toBeVisible();
    expect(capturedBodies.length).toBe(1);
    // In Zen Mode, payload must NEVER leak R$ or US$ figures
    expect(capturedBodies[0]).not.toMatch(/R\$\s*\d/);
    expect(capturedBodies[0]).not.toMatch(/US\$\s*\d/);

    // Before clicking review button, ActionPatchPanel textarea must still be empty
    // and no patch was applied automatically (HITL)
    await expect(page.getByTestId('ai-applied-patches-empty')).toBeVisible();

    // Click HITL review button -> fills ActionPatchPanel textarea
    await page.getByTestId('ai-chat-review-patch-btn').click();
    await expect(page.getByTestId('ai-patch-textarea')).toHaveValue(
      /e2e-chat-hitl-001/,
    );
    await expect(page.getByTestId('ai-applied-patches-empty')).toBeVisible();
  });

  test('Phase 0 reconciliation fixes: unallocated pool yield on Home, Consolidated Total and USADEMO BRL on /evolucao', async ({
    page,
  }) => {
    await installMarketMocks(page);

    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('home-patrimonial-chart')).toBeVisible();

    // Switch to "Apenas Cofrinhos" and verify unallocated pool yield (R$ 90,50)
    await page.getByTestId('home-patrimonial-mode-piggybanks').click();
    const piggySection = page.getByTestId('home-patrimonial-piggybanks');
    await expect(piggySection).toContainText('Rendimento não alocado (Pools)');
    await expect(piggySection).toContainText('90,50');

    // Navigate to /evolucao?tab=composicao&demo=1 and verify Total Consolidado & USADEMO BRL
    await page.goto('/evolucao?tab=composicao&demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('evolution-page')).toBeVisible();
    await expect(page.getByTestId('evolution-page')).toContainText('9.777,40');
    await expect(page.getByTestId('evolution-page')).toContainText('USADEMO');
    // USADEMO net US$ 7.00 converted by FX (5.40 = R$ 37,80), must not show R$ 7,00
    const usademoRow = page
      .locator('[data-testid="evolution-page"] li, [data-testid="evolution-page"] tr, [data-testid="evolution-page"] div')
      .filter({ hasText: 'USADEMO' })
      .last();
    await expect(usademoRow).not.toContainText('7,00');
  });

  test('mobile 375x812 layout has zero horizontal overflow on /ia and /lancamentos?tab=settings', async ({
    page,
  }) => {
    await installMarketMocks(page);
    await page.setViewportSize({ width: 375, height: 812 });

    await page.goto('/ia?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('ai-chat-panel')).toBeVisible();
    const iaOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(iaOverflow).toBeLessThanOrEqual(1);

    await page.goto('/lancamentos?tab=settings&demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('encrypted-backup-section')).toBeVisible();
    const settingsOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(settingsOverflow).toBeLessThanOrEqual(1);
  });
});
