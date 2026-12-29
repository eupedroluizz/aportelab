import { expect, test } from '@playwright/test';

import { waitForAppReady } from './fixtures/market-mocks';

// Minimal pure-Node stored-ZIP + OOXML builder for a valid .xlsx file (0 external deps).
function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildStoredZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.from(file.content, 'utf8');
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, dataBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSyntheticB3XlsxBuffer(rows: string[][]): Buffer {
  const sheetRowsXml = rows
    .map((cols, rIdx) => {
      const cells = cols
        .map((val, cIdx) => {
          const colLetter = String.fromCharCode(65 + cIdx);
          return `<c r="${colLetter}${rIdx + 1}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rIdx + 1}">${cells}</row>`;
    })
    .join('');

  return buildStoredZip([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="Negociacao" sheetId="1" r:id="rId1"/></sheets>' +
        '</workbook>',
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        `<sheetData>${sheetRowsXml}</sheetData>` +
        '</worksheet>',
    },
  ]);
}

test.describe('v1.2b B3 .xlsx Import, Fixed Income & Funds, and Daily Curve', () => {
  test('desktop 1440x900: B3 .xlsx import + dedup + Undo, RF & Fund CRUD + Zen zero-leak, and /evolucao Demo zero external requests', async ({
    page,
  }) => {
    const marketApiRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/market/')) {
        marketApiRequests.push(req.url());
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. B3 .xlsx Import in Demo Mode -> /lancamentos?tab=import
    await page.goto('/lancamentos?tab=import&demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('b3-import-dropzone')).toBeVisible();
    await expect(
      page.getByText(
        'Processamento 100% local no seu navegador — seus arquivos nunca são enviados a servidores.',
      ),
    ).toBeVisible();

    const b3Xlsx = buildSyntheticB3XlsxBuffer([
      [
        'Data do Negócio',
        'Tipo de Movimentação',
        'Código de Negociação',
        'Quantidade',
        'Preço',
        'Valor',
      ],
      ['15/06/2026', 'Compra', 'BANK4F', '10', '9,25', '92,50'],
      ['18/06/2026', 'Compra', 'ENER3', '5', '15,00', '75,00'],
    ]);

    const fileInput = page.getByTestId('b3-xlsx-file-input');
    await fileInput.setInputFiles({
      name: 'negociacao-b3-teste.xlsx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: b3Xlsx,
    });

    await expect(page.getByTestId('b3-summary-new')).toContainText('2');
    await expect(page.getByTestId('b3-summary-duplicates')).toContainText('0');

    // Confirm import
    await page.getByTestId('b3-import-confirm-btn').click();
    await expect(page.getByText(/2 registros da B3 importados/i)).toBeVisible();

    // Return to Importar B3 tab (panel switches to transactions after confirming)
    await page.getByRole('tab', { name: /Importar B3/i }).click();
    await expect(page.getByTestId('b3-import-dropzone')).toBeVisible();

    // 2nd upload of the exact same file -> 2 duplicates detected, 0 new
    await fileInput.setInputFiles({
      name: 'negociacao-b3-teste.xlsx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: b3Xlsx,
    });
    await expect(page.getByTestId('b3-summary-new')).toContainText('0');
    await expect(page.getByTestId('b3-summary-duplicates')).toContainText('2');

    // Undo via toast (re-import a fresh file with 1 new row and undo it)
    const b3UndoXlsx = buildSyntheticB3XlsxBuffer([
      [
        'Data do Negócio',
        'Tipo de Movimentação',
        'Código de Negociação',
        'Quantidade',
        'Preço',
        'Valor',
      ],
      ['22/06/2026', 'Compra', 'SANE4', '3', '12,10', '36,30'],
    ]);
    await fileInput.setInputFiles({
      name: 'negociacao-undo.xlsx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: b3UndoXlsx,
    });
    await expect(page.getByTestId('b3-summary-new')).toContainText('1');
    await page.getByTestId('b3-import-confirm-btn').click();
    const undoBtn = page.getByRole('button', { name: 'Desfazer' }).last();
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();
    await expect(page.getByText(/Importação da B3 desfeita/i)).toBeVisible();

    // 2. Register Fixed Income (CDB 110% CDI) + Fund (CNPJ 14 digits) via AddAssetDialog
    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await page.getByTestId('header-add-asset-btn').first().click();

    await page.getByTestId('add-asset-class').selectOption('FIXED_INCOME');
    await page.getByTestId('add-asset-ticker').fill('CDB110E2E');
    await page.getByTestId('add-fi-subtype').selectOption('CDB');
    await page.getByTestId('add-fi-indexer').selectOption('CDI');
    await page.getByTestId('add-fi-rate-mode').selectOption('PCT_CDI');
    await page.getByTestId('add-fi-rate-pct').fill('110');
    await page.getByTestId('add-fi-manual-pu').fill('1050.00');
    await page.getByTestId('add-asset-submit').click();
    await expect(page.getByTestId('add-asset-submit')).toBeHidden();

    // Navigate to CDB110E2E Raio-X and edit manual PU inline
    await page.goto('/ativos/CDB110E2E?demo=1');
    await waitForAppReady(page);
    const fiSection = page.getByTestId('fixed-income-detail-section');
    await expect(fiSection).toBeVisible();
    await expect(fiSection).toContainText('110');
    await expect(fiSection).toContainText('1.050,00');

    await page.getByRole('button', { name: 'Editar PU manual' }).click();
    await page.getByRole('textbox', { name: 'PU manual' }).fill('1075.50');
    await page.getByRole('button', { name: /Salvar PU manual/i }).click();
    await expect(fiSection).toContainText('1.075,50');

    // Register Fund (CNPJ 14 digits) and check Raio-X + Zen Mode zero leakage
    await page.goto('/?demo=1');
    await waitForAppReady(page);
    await page.getByTestId('header-add-asset-btn').first().click();
    await page.getByTestId('add-asset-class').selectOption('FUND');
    await page.getByTestId('add-asset-ticker').fill('FUNDE2E');
    await page.getByTestId('add-fund-cnpj').fill('12.345.678/0001-90');
    await page.getByTestId('add-fund-tax-regime').selectOption('LONG_TERM');
    await page.getByTestId('add-asset-submit').click();
    await expect(page.getByTestId('add-asset-submit')).toBeHidden();

    await page.goto('/ativos/FIMDEMO?demo=1');
    await waitForAppReady(page);
    const fundSection = page.getByTestId('fund-detail-section');
    await expect(fundSection).toBeVisible();
    await expect(fundSection).toContainText('00.000.000/0001-91');

    // Enable Zen Mode and verify ZERO monetary/CNPJ digit leakage in Fund detail section
    await page.getByTestId('zen-mode-toggle').click();
    const fundTextInZen = (await fundSection.textContent()) ?? '';
    expect(fundTextInZen).not.toContain('11,45');
    expect(fundTextInZen).not.toContain('85.000.000');
    expect(fundTextInZen).not.toContain('00.000.000/0001-91');
    expect(fundTextInZen).toContain('•••••');
    // Disable Zen Mode
    await page.getByTestId('zen-mode-toggle').click();

    // 3. /evolucao with daily curve + benchmark source badge + 0 external requests in Demo Mode
    await page.goto('/evolucao?demo=1');
    await waitForAppReady(page);
    await expect(page.getByText(/Estimativa offline\/Demo/i)).toBeVisible();
    expect(marketApiRequests).toEqual([]);
  });

  test('v1.2b-polish desktop 1440x900: Zen zero-leak on CDBDEMO & FIMDEMO, class-aware Raio-X, solid Wallet popover & filters, Evolution 3 tabs & Sidebar, Demo reset recovery', async ({
    page,
  }) => {
    const marketApiRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/market/')) {
        marketApiRequests.push(req.url());
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. /ativos/CDBDEMO: class-aware Raio-X (no Bazin / Magic Number) + Zen zero R$ leak
    await page.goto('/ativos/CDBDEMO?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('fixed-income-detail-section')).toBeVisible();
    await expect(page.getByText(/Resumo de Renda Fixa/i)).toBeVisible();
    const cdbMainText = (await page.locator('main').textContent()) ?? '';
    expect(cdbMainText).not.toMatch(/\bMagic Number\b/i);
    expect(cdbMainText).not.toMatch(/Preço Teto \(Bazin\)/i);

    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'true');
    const cdbZenText = (await page.locator('main').textContent()) ?? '';
    expect(cdbZenText).not.toMatch(/R\$\s*[\d.,]+/);
    expect(cdbZenText).toContain('•••••');

    // 2. /ativos/FIMDEMO in Zen Mode: zero R$ leak + no Bazin / Magic Number
    await page.goto('/ativos/FIMDEMO?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('fund-detail-section')).toBeVisible();
    const fimZenText = (await page.locator('main').textContent()) ?? '';
    expect(fimZenText).not.toMatch(/R\$\s*[\d.,]+/);
    expect(fimZenText).not.toMatch(/\bMagic Number\b/i);
    expect(fimZenText).toContain('•••••');

    // Disable Zen Mode
    await page.getByTestId('zen-mode-toggle').click();
    await expect(page.locator('main')).toHaveAttribute('data-zen-mode', 'false');

    // 3. /carteira: solid opaque "Colunas e detalhes visíveis" popover + new filters + subtotal bar
    await page.goto('/carteira?demo=1');
    await waitForAppReady(page);
    await page.getByTestId('wallet-columns-btn').click();
    const popover = page.getByTestId('wallet-columns-popover');
    await expect(popover).toBeVisible();
    const popoverBg = await popover.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return { bg: style.backgroundColor, opacity: style.opacity };
    });
    expect(popoverBg.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(popoverBg.bg).not.toBe('transparent');
    expect(Number(popoverBg.opacity)).toBeGreaterThanOrEqual(0.99);
    await page.keyboard.press('Escape');

    // Filter by goal (Com meta) -> subtotal bar appears
    await page.getByTestId('wallet-goal-filter').selectOption('HAS_GOAL');
    await expect(page.getByTestId('wallet-subtotal-bar')).toBeVisible();
    await page.getByTestId('wallet-ceiling-filter').selectOption('BELOW_CEILING');
    await expect(page.getByTestId('wallet-ceiling-filter-badge')).toBeVisible();
    await page.getByTestId('wallet-clear-filters-btn').click();

    // Verify RF/Fund PU does not leak in Zen Mode on /carteira
    await page.getByTestId('zen-mode-toggle').click();
    const cdbWalletRowText =
      (await page.getByTestId('wallet-asset-row-CDBDEMO').textContent()) ?? '';
    expect(cdbWalletRowText).not.toMatch(/R\$\s*[\d.,]+/);
    await page.getByTestId('zen-mode-toggle').click();

    // 4. /evolucao: 3 disjoint tabs (?tab=retornos|composicao|projecoes) + expandable Sidebar
    await page.goto('/evolucao?demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('evolution-kpi-max-drawdown')).toBeVisible();
    // Ensure Calendário de Proventos and Composição are NOT duplicated in retornos tab
    await expect(page.getByTestId('portfolio-dividend-calendar-section')).toHaveCount(0);
    await expect(page.getByTestId('evolution-class-breakdown')).toHaveCount(0);

    await page.getByTestId('evolution-tab-composicao').click();
    await expect(page).toHaveURL(/tab=composicao/);
    await expect(page.getByTestId('evolution-class-breakdown')).toBeVisible();
    await expect(page.getByText(/Mapa de Liquidez/i)).toBeVisible();
    await expect(page.getByText(/Fundos, Cripto e Internacional/i)).toBeVisible();

    await page.getByTestId('evolution-tab-projecoes').click();
    await expect(page).toHaveURL(/tab=projecoes/);
    await expect(page.getByTestId('portfolio-dividend-calendar-section')).toBeVisible();
    await expect(page.getByText(/Agenda de Vencimentos de Renda Fixa/i)).toBeVisible();

    // Verify AddAssetDialog Tesouro selector renders valid options + custom input with 0 market API calls
    await page.getByTestId('header-add-asset-btn').first().click();
    await page.getByTestId('add-asset-class').selectOption('FIXED_INCOME');
    await page.getByTestId('add-fi-subtype').selectOption('TESOURO_SELIC');
    const tesouroSelect = page.getByTestId('add-fi-tesouro-selector');
    await expect(tesouroSelect).toBeVisible();
    await expect(page.getByTestId('add-fi-tesouro-custom')).toBeVisible();
    await tesouroSelect.selectOption('TESOURO_SELIC_2029');
    await expect(tesouroSelect).toHaveValue('TESOURO_SELIC_2029');
    await page.keyboard.press('Escape');

    // Expand Sidebar and verify Evolução sub-items are visible
    const sidebarToggle = page.getByTestId('sidebar-toggle').first();
    await sidebarToggle.click();
    await expect(page.getByText('Minha Carteira')).toBeVisible();

    // 5. Demo Reset button returns to normal label after reset
    const resetBtn = page.getByTestId('demo-reset-btn');
    await expect(resetBtn).toBeVisible();
    await resetBtn.click();
    await expect(resetBtn).toHaveText(/Resetar demo/i, { timeout: 10000 });
    await expect(resetBtn).toBeEnabled();

    expect(marketApiRequests).toEqual([]);
  });

  test('mobile 375x812: /carteira, /evolucao, /lancamentos?tab=import and /ativos/CDBDEMO render without horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });

    for (const route of [
      '/carteira?demo=1',
      '/evolucao?demo=1',
      '/lancamentos?tab=import&demo=1',
      '/ativos/CDBDEMO?demo=1',
    ]) {
      await page.goto(route);
      await waitForAppReady(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow, `Unexpected horizontal overflow on ${route}`).toBe(false);
    }

    await page.goto('/lancamentos?tab=import&demo=1');
    await waitForAppReady(page);
    await expect(page.getByTestId('b3-import-dropzone')).toBeVisible();
  });
});
