import { expect, test } from '@playwright/test';

import { waitForAppReady } from './fixtures/market-mocks';

test.describe('v1.2c-polish: Zen Hardening, Financial Truth & Home/TickerBar UX', () => {
  test('desktop 1440x900: 8 KPIs + 3-mode Patrimonial chart, TickerBar customization + XFIX11 proxy, Zen persistence & zero-leak, BRL USD composition, /mercado US$ & /simulador redirect (0 /api/market/* in Demo)', async ({
    page,
  }) => {
    const marketApiRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/market/')) {
        marketApiRequests.push(req.url());
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Home (/): 8 symmetric KPIs including Valor Investido + 3-mode Patrimonial chart
    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('home-dashboard')).toBeVisible();

    const kpiIds = [
      'kpi-patrimonio',
      'kpi-valor-em-ativos',
      'kpi-valor-investido',
      'kpi-caixinha',
      'kpi-retorno-total',
      'kpi-proventos',
      'kpi-yoc',
      'kpi-metas',
    ];
    for (const id of kpiIds) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    await expect(page.getByTestId('kpi-valor-investido')).toContainText(
      'Valor Investido',
    );

    // 3-mode Patrimonial selector
    await expect(page.getByTestId('home-patrimonial-chart')).toBeVisible();
    await expect(page.getByTestId('home-patrimonial-consolidated')).toBeVisible();

    await page.getByTestId('home-patrimonial-mode-assets').click();
    await expect(page.getByTestId('home-patrimonial-assets')).toBeVisible();
    await expect(page.getByTestId('home-patrimonial-assets')).toContainText(
      /Exterior|Ações|FIIs/i,
    );

    await page.getByTestId('home-patrimonial-mode-piggybanks').click();
    await expect(page.getByTestId('home-patrimonial-piggybanks')).toBeVisible();

    await page.getByTestId('home-patrimonial-mode-consolidated').click();
    await expect(page.getByTestId('home-patrimonial-consolidated')).toBeVisible();

    // 2. TickerBar: XFIX11 (Proxy IFIX) in R$ + Personalizar (hide/show + persist across reload)
    const tickerBar = page.getByTestId('ticker-bar');
    await expect(tickerBar).toBeVisible();
    await expect(page.getByTestId('ticker-item-IFIX')).toContainText(
      'XFIX11 (Proxy IFIX)',
    );
    await expect(page.getByTestId('ticker-item-IFIX')).toContainText('R$');
    await expect(page.getByTestId('ticker-item-IPCA')).toBeVisible();

    await page.getByTestId('tickerbar-customize-btn').click();
    await expect(page.getByTestId('tickerbar-toggle-IPCA')).toBeVisible();
    await page.getByTestId('tickerbar-toggle-IPCA').click();
    await page.getByTestId('tickerbar-save-btn').click();
    await expect(page.getByTestId('ticker-item-IPCA')).toHaveCount(0);

    // Persist across reload
    await page.reload();
    await waitForAppReady(page);
    await expect(page.getByTestId('ticker-item-IPCA')).toHaveCount(0);

    // Restore default
    await page.getByTestId('tickerbar-customize-btn').click();
    await page.getByTestId('tickerbar-reset-btn').click();
    await page.getByTestId('tickerbar-save-btn').click();
    await expect(page.getByTestId('ticker-item-IPCA')).toBeVisible();

    // 3. Zen Mode persistence across routes + zero-leak in progressbars, checklist, challenge & percentages
    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'true');

    // Home progressbar must be masked to 0
    const homeProgressBars = page.locator('[role="progressbar"]');
    const homeBarCount = await homeProgressBars.count();
    for (let i = 0; i < homeBarCount; i++) {
      await expect(homeProgressBars.nth(i)).toHaveAttribute('aria-valuenow', '0');
    }

    // Navigate to /metas: Zen persists, progressbars = 0, challenge count masked
    await page.goto('/metas?demo=1');
    await waitForAppReady(page);
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'true');
    const metasMain = (await page.locator('main').textContent()) ?? '';
    expect(metasMain).not.toContain('TELA 4');
    expect(metasMain).not.toContain('Invariante contábil');
    expect(metasMain).not.toContain('alvos táteis');

    const metasProgressBars = page.locator('[role="progressbar"]');
    const metasBarCount = await metasProgressBars.count();
    for (let i = 0; i < metasBarCount; i++) {
      await expect(metasProgressBars.nth(i)).toHaveAttribute('aria-valuenow', '0');
    }
    const challengeCount = page.getByTestId('challenge-completed-count');
    if ((await challengeCount.count()) > 0) {
      await expect(challengeCount).toContainText('••');
    }

    // Navigate to /cofrinhos: Zen persists, checklist inputs masked & disabled
    await page.goto('/cofrinhos?demo=1');
    await waitForAppReady(page);
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'true');
    const cofrinhosMain = (await page.locator('main').textContent()) ?? '';
    expect(cofrinhosMain).not.toContain('pools de custódia conciliáveis');

    const planningTab = page.getByRole('tab', { name: /Planejamento|Checklist/i });
    if ((await planningTab.count()) > 0) {
      await planningTab.first().click();
      const checklistInputs = page.locator('[data-testid^="checklist-amount-input-"]');
      const inputCount = await checklistInputs.count();
      for (let i = 0; i < inputCount; i++) {
        await expect(checklistInputs.nth(i)).toHaveValue('');
        await expect(checklistInputs.nth(i)).toBeDisabled();
      }
    }

    // Navigate to /carteira: Zen persists, then turn OFF and verify it stays OFF on /
    await page.goto('/carteira?demo=1');
    await waitForAppReady(page);
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'true');

    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'false');

    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'false');

    // 4. /evolucao?tab=composicao: Internacional in BRL (R$ 1.219,50, never R$ 225,00)
    await page.goto('/evolucao?tab=composicao&demo=1');
    await waitForAppReady(page);
    const evolucaoMain = (await page.locator('main').textContent()) ?? '';
    expect(evolucaoMain).toContain('1.219,50');
    expect(evolucaoMain).not.toContain('R$ 225,00');
    expect(evolucaoMain).not.toContain('LOCF');

    // 5. /mercado: USADEMO in US$ (never R$ 112,50), no internal "Tela 2" label
    await page.goto('/mercado?demo=1');
    await waitForAppReady(page);
    const mercadoMain = (await page.locator('main').textContent()) ?? '';
    expect(mercadoMain).not.toContain('Tela 2 · O que posso ter');
    expect(mercadoMain).toMatch(/US\$\s*112,50/);
    expect(mercadoMain).not.toContain('R$ 112,50');

    // 6. /simulador redirects to /mercado (no 404)
    await page.goto('/simulador');
    await expect(page).toHaveURL(/\/mercado/);

    // 7. Strict Demo Mode isolation: ZERO /api/market/* calls
    expect(marketApiRequests).toEqual([]);
  });
});
