import { describe, expect, it } from 'vitest';
import type {
  AssetConfig,
  CivilDate,
  Order,
  PortfolioState,
} from '@/lib/domain/types';
import {
  asAssetId,
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
} from '@/lib/domain/types';
import {
  parseB3BrazilianNumber,
  parseB3Date,
  parseB3XlsxFiles,
  parseB3XlsxRows,
  sanitizeB3Text,
  applyB3ImportBatch,
  type B3ImportFile,
  type B3ImportItem,
} from '../b3-xlsx-parser';

const cd = asCivilDate;
const ds = asDecimalString;

function makeState(assets: AssetConfig[] = [], orders: Order[] = []): PortfolioState {
  return {
    portfolio: {
      id: 'p1',
      name: 'Test',
      goalMode: 'fixed_cycle',
      toleranceBandPct: ds('3'),
      currency: 'BRL',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-12-28T00:00:00Z',
    },
    assets,
    cashLedger: [],
    contributionSessions: [],
    orders,
    corporateActions: [],
    dividends: [],
    challenge: { enabled: false, preset: 'custom', cycleNumber: 1, enforceFloorRule: false, cells: [] },
    customGoals: [],
    piggyBanks: [],
    custodyPools: [],
    piggyBankEntries: [],
    monthlyPlanning: {
      enabled: false,
      defaultWithdrawalDay: 5,
      incomeSources: [],
      waterfalls: [],
      expenseRules: [],
      planTemplates: [],
      executions: [],
    },
    appliedPatches: [],
  };
}

function existingAsset(ticker: string, id?: string): AssetConfig {
  return {
    id: asAssetId(id ?? `asset-${ticker.toLowerCase()}`),
    ticker: asTickerSymbol(ticker),
    tickerHistory: [],
    assetClass: 'STOCK',
    status: 'portfolio',
    valuationProfile: 'GENERIC_DCA',
    valuationRule: { type: 'DCA_ONLY' },
    targetWeightPct: ds('10'),
  };
}

function existingOrder(
  ticker: string,
  date: CivilDate,
  side: Order['side'],
  qty: string,
  price: string,
  assetId?: string,
): Order {
  return {
    id: asAssetId(`order-${ticker}-${date}`),
    assetId: asAssetId(assetId ?? `asset-${ticker.toLowerCase()}`),
    date,
    side,
    qty: ds(qty),
    unitPrice: ds(price),
    fees: ds('0'),
    isEstimatedPrice: false,
    fundedBy: 'NEW_CASH',
    currency: 'BRL',
  };
}

describe('sanitizeB3Text', () => {
  it('strips formula injection prefixes repeatedly', () => {
    expect(sanitizeB3Text('=CMD|/C calc')).toBe('CMD|/C calc');
    expect(sanitizeB3Text('+1+1')).toBe('1+1');
    expect(sanitizeB3Text('-2+3')).toBe('2+3');
    expect(sanitizeB3Text('@SUM(1,2)')).toBe('SUM(1,2)');
    expect(sanitizeB3Text('==+abc')).toBe('abc');
    expect(sanitizeB3Text('\t=1+1')).toBe('1+1');
    expect(sanitizeB3Text('texto normal')).toBe('texto normal');
  });

  it('limits length', () => {
    const long = 'a'.repeat(2000);
    expect(sanitizeB3Text(long).length).toBe(1000);
  });
});

describe('parseB3BrazilianNumber', () => {
  it('parses Brazilian format', () => {
    expect(parseB3BrazilianNumber('1.234,56')).toBe('1234.56');
    expect(parseB3BrazilianNumber('R$ 1.234,56')).toBe('1234.56');
    expect(parseB3BrazilianNumber('1234,56')).toBe('1234.56');
    expect(parseB3BrazilianNumber('1.234')).toBe('1234');
    expect(parseB3BrazilianNumber('0,50')).toBe('0.5');
  });

  it('parses native numbers', () => {
    expect(parseB3BrazilianNumber(1000.5)).toBe('1000.5');
    expect(parseB3BrazilianNumber(1000)).toBe('1000');
  });

  it('F5: treats "0.125" as a decimal fraction, not thousands', () => {
    expect(parseB3BrazilianNumber('0.125')).toBe('0.125');
    expect(parseB3BrazilianNumber('0,125')).toBe('0.125');
    // thousands separators still work
    expect(parseB3BrazilianNumber('1.234')).toBe('1234');
    expect(parseB3BrazilianNumber('1.234.567')).toBe('1234567');
    // ambiguous trailing group without comma stays decimal
    expect(parseB3BrazilianNumber('12.34')).toBe('12.34');
  });

  it('returns null for invalid', () => {
    expect(parseB3BrazilianNumber(null)).toBeNull();
    expect(parseB3BrazilianNumber(undefined)).toBeNull();
    expect(parseB3BrazilianNumber(true)).toBeNull();
    expect(parseB3BrazilianNumber('abc')).toBeNull();
    expect(parseB3BrazilianNumber('=1+1')).toBeNull();
  });
});

describe('parseB3Date', () => {
  it('parses DD/MM/YYYY and YYYY-MM-DD', () => {
    expect(parseB3Date('01/01/2026')).toBe('2026-01-01');
    expect(parseB3Date('2026-01-01')).toBe('2026-01-01');
    expect(parseB3Date('31/12/2026')).toBe('2026-12-31');
  });

  it('parses Date instances via UTC components', () => {
    const d = new Date(Date.UTC(2026, 0, 1));
    expect(parseB3Date(d)).toBe('2026-01-01');
  });

  it('returns null for invalid', () => {
    expect(parseB3Date(null)).toBeNull();
    expect(parseB3Date('')).toBeNull();
    expect(parseB3Date('99/99/9999')).toBeNull();
    expect(parseB3Date(true as unknown as string)).toBeNull();
  });
});

describe('parseB3XlsxRows — Negociação sheet', () => {
  const headers = [
    'Data do Negócio',
    'Tipo de Movimentação',
    'Código de Negociação',
    'Quantidade',
    'Preço',
    'Valor',
  ];

  it('parses Compra/Venda and normalizes PETR4F -> PETR4', () => {
    const rows: unknown[][] = [
      headers,
      ['02/01/2026', 'Compra', 'PETR4F', '100', '35,50', '3550,00'],
      ['03/01/2026', 'Venda', 'VALE3', '50', '70,00', '3500,00'],
    ];
    const state = makeState();
    const res = parseB3XlsxRows(rows, 'negociacao.xlsx', state);

    expect(res.sheetType).toBe('NEGOCIACAO');
    const orders = res.newItems.filter((i) => i.kind === 'ORDER');
    expect(orders.length).toBe(2);
    const petr = orders[0]! as B3ImportItem;
    expect(petr.ticker).toBe('PETR4');
    expect(petr.fingerprint).toBe('ORDER|PETR4|2026-01-02|BUY|100|35.5|#0');
    const order = petr.order!;
    expect(order.side).toBe('BUY');
    expect(order.qty).toBe('100');
    expect(order.unitPrice).toBe('35.5');

    // Emit AssetConfig for new tickers
    const assets = res.newItems.filter((i) => i.kind === 'ASSET_CONFIG');
    expect(assets.map((a) => a.ticker).sort()).toEqual(['PETR4', 'VALE3']);
    expect(res.newItems.length).toBe(4);
  });

  it('classifies duplicates against existing state and intra-batch', () => {
    const existing = makeState(
      [existingAsset('PETR4')],
      [existingOrder('PETR4', cd('2026-01-02'), 'BUY', '100', '35.50')],
    );
    const rows: unknown[][] = [
      headers,
      ['02/01/2026', 'Compra', 'PETR4', '100', '35,50', '3550,00'], // duplicate existing
      ['02/01/2026', 'Compra', 'PETR4', '100', '35,50', '3550,00'], // intra-batch duplicate
      ['03/01/2026', 'Compra', 'PETR4', '100', '36,00', '3600,00'], // new (different price)
    ];
    const res = parseB3XlsxRows(rows, 'negociacao.xlsx', existing);

    // With the occurrence index: row1 matches existing #0 (duplicate); row2 is the
    // 2nd identical order (#1) and must NOT be dropped; row3 has a different price.
    expect(res.newItems.length).toBe(2);
    expect(res.duplicateItems.length).toBe(1);
    const newOrders = res.newItems.filter((i) => i.kind === 'ORDER');
    expect(newOrders.map((i) => i.fingerprint)).toEqual([
      'ORDER|PETR4|2026-01-02|BUY|100|35.5|#1',
      'ORDER|PETR4|2026-01-03|BUY|100|36|#0',
    ]);
  });

  it('F5: keeps 2 identical DCA orders on the same day in the same sheet', () => {
    const rows: unknown[][] = [
      headers,
      ['02/01/2026', 'Compra', 'PETR4', '100', '35,50', '3550,00'],
      ['02/01/2026', 'Compra', 'PETR4', '100', '35,50', '3550,00'],
    ];
    const res = parseB3XlsxRows(rows, 'negociacao.xlsx', makeState());

    const orders = res.newItems.filter((i) => i.kind === 'ORDER');
    expect(orders.length).toBe(2);
    // The second identical order must NOT be dropped; only the redundant
    // ASSET_CONFIG for the same new ticker is deduplicated.
    expect(res.duplicateItems.filter((i) => i.kind === 'ORDER').length).toBe(0);
    expect(orders[0]!.fingerprint).toBe('ORDER|PETR4|2026-01-02|BUY|100|35.5|#0');
    expect(orders[1]!.fingerprint).toBe('ORDER|PETR4|2026-01-02|BUY|100|35.5|#1');
  });
});

describe('parseB3XlsxRows — Movimentação sheet', () => {
  const headers = [
    'Entrada/Saída',
    'Data',
    'Movimentação',
    'Produto',
    'Instituição',
    'Quantidade',
    'Preço unitário',
    'Valor da Operação',
  ];

  it('maps Dividendo, JCP, Rendimento', () => {
    const rows: unknown[][] = [
      headers,
      ['Entrada', '05/02/2026', 'Dividendo', 'PETR4', 'X', '100', '2,00', '200,00'],
      ['Entrada', '10/02/2026', 'Juros Sobre Capital Próprio', 'ITSA4', 'X', '100', '0,50', '50,00'],
      ['Entrada', '15/02/2026', 'Rendimento', 'MXRF11', 'X', '200', '0,10', '20,00'],
    ];
    const state = makeState([existingAsset('PETR4'), existingAsset('ITSA4'), existingAsset('MXRF11')]);
    const res = parseB3XlsxRows(rows, 'mov.xlsx', state);

    expect(res.newItems.filter((i) => i.kind === 'DIVIDEND').length).toBe(3);
    const div = res.newItems[0]! as B3ImportItem;
    expect(div.ticker).toBe('PETR4');
    expect(div.dividend!.type).toBe('DIVIDEND');
    expect(div.dividend!.taxRate).toBe('0');

    const jcp = res.newItems[1] as B3ImportItem;
    expect(jcp.dividend!.type).toBe('JCP');
    // 2026-02-10 >= 2026-01-01 => 17.5%
    expect(jcp.dividend!.taxRate).toBe('0.1750');
    expect(Number(jcp.dividend!.netAmount)).toBeCloseTo(50 * (1 - 0.175));
  });

  it('maps corporate actions and subscription', () => {
    const rows: unknown[][] = [
      headers,
      ['Entrada', '01/03/2026', 'Bonificação em Ativos', 'PETR4', 'X', '10', '', ''],
      ['Entrada', '02/03/2026', 'Desdobro', 'PETR4', 'X', '2', '', ''],
      ['Entrada', '03/03/2026', 'Grupamento', 'PETR4', 'X', '', '', ''],
      ['Entrada', '04/03/2026', 'Direito de Subscrição', 'PETR4', 'X', '10', '30,00', '300,00'],
      ['Entrada', '05/03/2026', 'Amortização', 'PETR4', 'X', '', '', '100,00'],
    ];
    const state = makeState([existingAsset('PETR4')]);
    const res = parseB3XlsxRows(rows, 'mov.xlsx', state);

    const kinds = res.newItems.map((i) => i.kind);
    expect(kinds).toContain('CORPORATE_ACTION');
    expect(kinds).toContain('ORDER');
    // Bonus/Split/ReverseSplit emit manual-confirmation warnings rather than corrupt hardcoded factors
    expect(res.warnings.some((w) => w.includes('Bonificação'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('Desdobramento'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('Grupamento'))).toBe(true);
    const amort = res.newItems.find((i) => i.kind === 'CORPORATE_ACTION' && i.corporateAction!.type === 'AMORTIZATION');
    expect(amort).toBeDefined();
    const sub = res.newItems.find((i) => i.kind === 'ORDER' && i.order!.side === 'SUBSCRIPTION');
    expect(sub).toBeDefined();
    expect(sub!.order!.qty).toBe('10');
    expect(sub!.order!.unitPrice).toBe('30');
  });

  it('maps Tesouro Direto / CDB to FIXED_INCOME asset + Order', () => {
    const rows: unknown[][] = [
      headers,
      ['Entrada', '10/03/2026', 'Tesouro Direto', 'Tesouro Selic 2029', 'X', '', '', '1000,00'],
      ['Entrada', '11/03/2026', 'CDB', 'CDB Banco X', 'X', '10', '100,00', '1000,00'],
      ['Entrada', '12/03/2026', 'LCI', 'LCI Imobiliária', 'X', '5', '200,00', '1000,00'],
    ];
    const state = makeState();
    const res = parseB3XlsxRows(rows, 'mov.xlsx', state);

    const assets = res.newItems.filter((i) => i.kind === 'ASSET_CONFIG');
    // Schema-valid ASCII tickers <= 15 chars matching GLOBAL_TICKER_REGEX
    expect(assets.map((a) => a.ticker).sort()).toEqual([
      'CDB-BANCO-X',
      'LCI-IMOBILIARIA',
      'TESOURO-SELIC-2',
    ]);
    const lci = assets.find((a) => a.ticker === 'LCI-IMOBILIARIA')! as B3ImportItem;
    expect(lci.assetConfig!.fixedIncomeSpec!.isTaxExempt).toBe(true);
    expect(lci.assetConfig!.fixedIncomeSpec!.indexer).toBe('PREFIXADO');

    const orders = res.newItems.filter((i) => i.kind === 'ORDER');
    expect(orders.length).toBe(3);
    // Bank RF (CDB/LCI) is imported without a contracted rate → explicit warning
    expect(res.warnings.some((w) => w.includes('taxa contratada'))).toBe(true);
  });

  it('F5: never classifies non-purchase RF events (Juros/Resgate/Vencimento/Transferência) as BUY', () => {
    const rows: unknown[][] = [
      headers,
      ['Entrada', '05/02/2026', 'Pagamento de Juros', 'CDB Banco X', 'X', '10', '100,00', '10,00'],
      ['Saída', '06/02/2026', 'Resgate', 'CDB Banco Y', 'X', '10', '100,00', '1000,00'],
      ['Entrada', '07/02/2026', 'Vencimento', 'Tesouro Selic 2029', 'X', '', '', '1000,00'],
      ['Entrada', '08/02/2026', 'Transferência - Liquidação', 'LCI Imobiliária', 'X', '5', '200,00', '1000,00'],
    ];
    const res = parseB3XlsxRows(rows, 'mov.xlsx', makeState());

    expect(res.newItems.filter((i) => i.kind === 'ORDER').length).toBe(0);
    expect(res.newItems.filter((i) => i.kind === 'ASSET_CONFIG').length).toBe(0);
    expect(res.warnings.some((w) => w.includes('não-compra'))).toBe(true);
  });
});

// ---------- synthetic in-memory .xlsx generator (real read-excel-file path) ----------

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i]!;
    for (let b = 0; b < 8; b++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(): { time: number; date: number } {
  const d = new Date(Date.UTC(2026, 0, 1, 12, 0, 0));
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const h = d.getUTCHours();
  const mi = d.getUTCMinutes();
  const s = d.getUTCSeconds();
  const date = ((y - 1980) << 9) | (mo << 5) | day;
  const time = (h << 11) | (mi << 5) | (s >>> 1);
  return { time, date };
}

function zipEntry(name: string, data: Uint8Array, localHeaderOffset: number) {
  const { time, date } = dosDateTime();
  const crc = crc32(data);
  const nameLen = name.length;
  const header = new Uint8Array(30 + nameLen);
  const view = new DataView(header.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, time, true);
  view.setUint16(12, date, true);
  view.setUint32(14, crc, true);
  view.setUint32(18, data.length, true);
  view.setUint32(22, data.length, true);
  view.setUint16(26, nameLen, true);
  view.setUint16(28, 0, true);
  header.set(encoder.encode(name), 30);

  const central = new Uint8Array(46 + nameLen);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(8, 0, true);
  cv.setUint16(10, 0, true);
  cv.setUint16(12, time, true);
  cv.setUint16(14, date, true);
  cv.setUint32(16, crc, true);
  cv.setUint32(20, data.length, true);
  cv.setUint32(24, data.length, true);
  cv.setUint16(28, nameLen, true);
  cv.setUint16(30, 0, true);
  cv.setUint16(32, 0, true);
  cv.setUint16(34, 0, true);
  cv.setUint16(36, 0, true);
  cv.setUint32(38, 0, true);
  cv.setUint32(42, localHeaderOffset, true);
  central.set(encoder.encode(name), 46);
  return { header, data, central };
}

const encoder = new TextEncoder();

function makeXlsxBuffer(sheets: Array<{ name: string; data: unknown[][] }>): Uint8Array {
  const entries: Array<{ name: string; data: Uint8Array }> = [];

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
  entries.push({ name: '[Content_Types].xml', data: encoder.encode(contentTypes) });

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  entries.push({ name: '_rels/.rels', data: encoder.encode(rels) });

  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  entries.push({ name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(wbRels) });

  const sheetsXml = sheets
    .map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId1"/>`)
    .join('');
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetsXml}</sheets></workbook>`;
  entries.push({ name: 'xl/workbook.xml', data: encoder.encode(workbook) });

  const sheet0 = sheets[0]!;
  const rowsXml = sheet0.data
    .map(
      (row, r) =>
        `<row r="${r + 1}">${row
          .map((c, ci) => {
            if (c == null) return `<c r="${colName(ci)}${r + 1}"/>`;
            const s = String(c);
            if (isNaN(Number(s)) || s === '') {
              return `<c r="${colName(ci)}${r + 1}" t="str"><v>${escapeXml(s)}</v></c>`;
            }
            return `<c r="${colName(ci)}${r + 1}"><v>${s}</v></c>`;
          })
          .join('')}</row>`,
    )
    .join('');
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`;
  entries.push({ name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheetXml) });

  // build zip (store)
  const parts: Uint8Array[] = [];
  let offset = 0;
  const centralParts: Uint8Array[] = [];
  for (const e of entries) {
    const { header, data, central } = zipEntry(e.name, e.data, offset);
    parts.push(header, data);
    centralParts.push(central);
    offset += header.byteLength + data.byteLength;
  }
  // concat central parts into a buffer
  const centralLen = centralParts.reduce((a, p) => a + p.byteLength, 0);
  const centralBuf = new Uint8Array(centralLen);
  let k = 0;
  for (const p of centralParts) {
    centralBuf.set(p, k);
    k += p.byteLength;
  }
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralBuf.byteLength, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = parts.reduce((a, p) => a + p.byteLength, 0) + centralBuf.byteLength + eocd.byteLength;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  out.set(centralBuf, o);
  o += centralBuf.byteLength;
  out.set(eocd, o);
  return out;
}

function colName(ci: number): string {
  let n = ci + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

describe('parseB3XlsxFiles — real read-excel-file with synthetic .xlsx', () => {
  it('reads a multi-sheet .xlsx and produces a preview', async () => {
    const rows: unknown[][] = [
      ['Data do Negócio', 'Tipo de Movimentação', 'Código de Negociação', 'Quantidade', 'Preço', 'Valor'],
      ['02/01/2026', 'Compra', 'PETR4', '100', '35,50', '3550,00'],
    ];
    const xlsx = makeXlsxBuffer([{ name: 'Negociação', data: rows }]);

    const file: B3ImportFile = { name: 'negociacao.xlsx', data: xlsx };
    const state = makeState();
    const preview = await parseB3XlsxFiles([file], state);

    expect(preview.totalRows).toBe(1);
    expect(preview.newItems.length).toBe(2);
    const order = preview.newItems.find((i) => i.kind === 'ORDER')!;
    expect(order.ticker).toBe('PETR4');
    expect(order.kind).toBe('ORDER');
    expect(preview.newItems.some((i) => i.kind === 'ASSET_CONFIG')).toBe(true);
  });

  it('enforces max files limit', async () => {
    const xlsx = makeXlsxBuffer([{ name: 'Negociação', data: [[], []] }]);
    const files: B3ImportFile[] = Array.from({ length: 21 }, () => ({ name: 'a.xlsx', data: xlsx }));
    const state = makeState();
    await expect(parseB3XlsxFiles(files, state)).rejects.toThrow(/20 arquivos/);
  });

  it('F5: rejects files larger than 15 MiB before parsing (anti-ZIP-bomb)', async () => {
    const oversized: B3ImportFile = {
      name: 'zip-bomb.xlsx',
      data: new Uint8Array(15 * 1024 * 1024 + 1),
    };
    await expect(parseB3XlsxFiles([oversized], makeState())).rejects.toThrow(/15 MiB/);
  });
});

describe('applyB3ImportBatch', () => {
  it('creates missing assets and appends orders without mutating state', () => {
    const state = makeState([existingAsset('PETR4')]);
    const orderItem: B3ImportItem = {
      kind: 'ORDER',
      fingerprint: 'ORDER|VALE3|2026-01-02|BUY|50|70.00',
      ticker: 'VALE3',
      order: {
        date: cd('2026-01-02'),
        side: 'BUY',
        qty: ds('50'),
        unitPrice: ds('70.00'),
        fees: ds('0'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        currency: 'BRL',
      },
    };
    const assetItem: B3ImportItem = {
      kind: 'ASSET_CONFIG',
      fingerprint: 'ASSET|VALE3',
      ticker: 'VALE3',
      assetConfig: {
        ticker: asTickerSymbol('VALE3'),
        tickerHistory: [],
        name: 'VALE3',
        assetClass: 'STOCK',
        status: 'portfolio',
        valuationProfile: 'GENERIC_DCA',
        valuationRule: { type: 'DCA_ONLY' },
        targetWeightPct: ds('10'),
      },
    };
    const preview = {
      fileName: 't.xlsx',
      sheets: [],
      newItems: [assetItem, orderItem],
      duplicateItems: [],
      warnings: [],
      totalRows: 1,
      totalSkipped: 0,
    };

    const before = JSON.stringify(state);
    const next = applyB3ImportBatch(state, preview);

    expect(next).not.toBe(state);
    expect(JSON.stringify(state)).toBe(before); // not mutated
    // new asset created for VALE3
    expect(next.assets.find((a) => a.ticker === 'VALE3')).toBeDefined();
    // order appended with resolved assetId
    const valeAsset = next.assets.find((a) => a.ticker === 'VALE3')!;
    expect(next.orders.some((o) => o.assetId === valeAsset.id)).toBe(true);
    expect(next.orders.find((o) => o.assetId === valeAsset.id)!.qty).toBe('50');
    // existing PETR4 asset untouched
    expect(next.assets.find((a) => a.ticker === 'PETR4')).toBeDefined();
  });

  it('is deterministic across calls', () => {
    const state = makeState();
    const item: B3ImportItem = {
      kind: 'ORDER',
      fingerprint: 'ORDER|PETR4|2026-01-02|BUY|100|35.50',
      ticker: 'PETR4',
      order: {
        date: cd('2026-01-02'),
        side: 'BUY',
        qty: ds('100'),
        unitPrice: ds('35.50'),
        fees: ds('0'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        currency: 'BRL',
      },
    };
    const preview = {
      fileName: 't.xlsx',
      sheets: [],
      newItems: [item],
      duplicateItems: [],
      warnings: [],
      totalRows: 1,
      totalSkipped: 0,
    };
    const a = applyB3ImportBatch(state, preview);
    const b = applyB3ImportBatch(state, preview);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('does not re-apply duplicates already present in state', () => {
    const asset = existingAsset('PETR4');
    const order = existingOrder('PETR4', cd('2026-01-02'), 'BUY', '100', '35.50');
    const state = makeState([asset], [order]);
    const item: B3ImportItem = {
      kind: 'ORDER',
      fingerprint: 'ORDER|PETR4|2026-01-02|BUY|100|35.50',
      ticker: 'PETR4',
      order: {
        date: cd('2026-01-02'),
        side: 'BUY',
        qty: ds('100'),
        unitPrice: ds('35.50'),
        fees: ds('0'),
        isEstimatedPrice: false,
        fundedBy: 'NEW_CASH',
        currency: 'BRL',
      },
    };
    const preview = {
      fileName: 't.xlsx',
      sheets: [],
      newItems: [item],
      duplicateItems: [],
      warnings: [],
      totalRows: 1,
      totalSkipped: 0,
    };
    const next = applyB3ImportBatch(state, preview);
    // asset already exists -> not recreated
    expect(next.assets.filter((a) => a.ticker === 'PETR4').length).toBe(1);
    // order assetId resolves to existing asset; not duplicated because preview already deduped (but apply doesn't re-check state)
    expect(next.orders.length).toBe(state.orders.length + 1);
  });

  it('audit regressions: sanitizes leading-space formulas, infers FII/ETF classes on Negociação and deduplicates rounded JCP on re-import', () => {
    expect(sanitizeB3Text('  =HYPERLINK("http://evil")')).toBe('HYPERLINK("http://evil")');
    expect(sanitizeB3Text(' +cmd|"/C calc"!A0')).toBe('cmd|"/C calc"!A0');

    const negRows: unknown[][] = [
      ['Data do Negócio', 'Tipo de Movimentação', 'Código de Negociação', 'Quantidade', 'Preço'],
      ['10/03/2026', 'Compra', 'MXRF11', '10', '10,20'],
      ['10/03/2026', 'Compra', 'IVVB11', '2', '350,00'],
      ['10/03/2026', 'Compra', 'PETR4F', '5', '38,00'],
    ];
    const resNeg = parseB3XlsxRows(negRows, 'neg.xlsx', makeState([], []));
    const assetClasses = new Map(
      resNeg.newItems
        .filter((i: B3ImportItem) => i.kind === 'ASSET_CONFIG' && i.assetConfig)
        .map((i: B3ImportItem) => [i.ticker, i.assetConfig!.assetClass]),
    );
    expect(assetClasses.get('MXRF11')).toBe('FII');
    expect(assetClasses.get('IVVB11')).toBe('ETF');
    expect(assetClasses.get('PETR4')).toBe('STOCK');

    // JCP deduplication on re-import when gross * (1 - taxRate) has >2 decimal places
    const movRows: unknown[][] = [
      ['Data', 'Movimentação', 'Produto', 'Quantidade', 'Preço unitário', 'Valor da Operação'],
      ['15/03/2026', 'Juros Sobre Capital Próprio', 'ITUB4 - ITAU UNIBANCO', '100', '0,1033', '10,33'],
    ];
    const baseState = makeState([existingAsset('ITUB4')], []);
    const firstPass = parseB3XlsxRows(movRows, 'mov.xlsx', baseState);
    expect(firstPass.newItems.length).toBe(1);
    const applied = applyB3ImportBatch(baseState, {
      fileName: 'mov.xlsx',
      sheets: [firstPass],
      newItems: firstPass.newItems,
      duplicateItems: [],
      warnings: [],
      totalRows: 1,
      totalSkipped: 0,
    });
    const secondPass = parseB3XlsxRows(movRows, 'mov.xlsx', applied);
    expect(secondPass.newItems.length).toBe(0);
    expect(secondPass.duplicateItems.length).toBe(1);
  });
});
