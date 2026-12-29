import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadMarketContextFile, loadPortfolioState, parseMarketContextJson } from '../loader';
import { parseCliArgs } from '../cli';
import { createAporteLabMcpServer } from '../server';
import { exportBackup } from '@/lib/storage/backup';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';

// stdio transport: the MCP layer must never write to stdout via process stdout logging.
const consoleLogSpy = vi.hoisted(() => vi.spyOn(console, 'log').mockImplementation(() => {}));

function mockProcessExit() {
  return vi.spyOn(process, 'exit').mockImplementation(((code?: number | string | null) => {
    throw new Error(`process.exit(${code})`);
  }) as never);
}

function validSnapshot() {
  return {
    quotes: {
      BTCDEMO: { price: '600000.00', currency: 'BRL' },
      USADEMO: { price: '200.00', currency: 'USD', fxUsdBrl: '5.42' },
    },
    asOfDate: '2026-12-19',
  };
}

describe('--market CLI parsing (fail-fast)', () => {
  it('parses --market <path> alongside --file/--demo/--zen', () => {
    const args = parseCliArgs(['--file', 'carteira.json', '--market', 'snapshot.json', '--zen']);
    expect(args.file).toBe('carteira.json');
    expect(args.marketFile).toBe('snapshot.json');
    expect(args.zen).toBe(true);
    expect(args.help).toBe(false);
  });

  it('rejects --market with missing value', () => {
    expect(() => parseCliArgs(['--market'])).toThrow(/--market requer um caminho/);
  });

  it('rejects --market receiving another flag as value', () => {
    expect(() => parseCliArgs(['--market', '--zen'])).toThrow(/--market requer um caminho/);
    expect(() => parseCliArgs(['--demo', '--market', '--file'])).toThrow(/--market requer um caminho/);
  });

  it('rejects unknown arguments', () => {
    expect(() => parseCliArgs(['--unknown'])).toThrow(/Unknown argument/);
  });
});

describe('parseMarketContextJson', () => {
  it('accepts a minimal snapshot and fills ticker/currency/freshness defaults', () => {
    const market = parseMarketContextJson(JSON.stringify(validSnapshot()));
    expect(market.quotes.BTCDEMO?.price).toBe('600000.00');
    expect(market.quotes.BTCDEMO?.ticker).toBe('BTCDEMO');
    expect(market.quotes.BTCDEMO?.currency).toBe('BRL');
    expect(market.quotes.BTCDEMO?.freshness.source).toBe('MANUAL_OVERRIDE');
    expect(market.quotes.BTCDEMO?.freshness.isStale).toBe(true);
    expect(market.quotes.USADEMO?.currency).toBe('USD');
    expect(market.quotes.USADEMO?.fxUsdBrl).toBe('5.42');
  });

  it('accepts an empty quotes record', () => {
    const market = parseMarketContextJson(JSON.stringify({ quotes: {} }));
    expect(market.quotes).toEqual({});
  });

  it('rejects invalid JSON, non-object payloads and missing/invalid quotes', () => {
    expect(() => parseMarketContextJson('{ not json')).toThrow(/JSON inválido/);
    expect(() => parseMarketContextJson('[1,2]')).toThrow(/campo "quotes"/);
    expect(() => parseMarketContextJson(JSON.stringify({ foo: {} }))).toThrow(/"quotes" ausente/);
    expect(() => parseMarketContextJson(JSON.stringify({ quotes: [] }))).toThrow(/"quotes" ausente/);
    expect(() => parseMarketContextJson(JSON.stringify({ quotes: { BTC: 'x' } }))).toThrow(/deve ser um objeto/);
  });

  it('rejects non-positive or non-decimal prices', () => {
    for (const price of ['0', '0.00', '-5', 'abc', '']) {
      expect(() =>
        parseMarketContextJson(JSON.stringify({ quotes: { BTCDEMO: { price } } })),
      ).toThrow(/estritamente positivo/);
    }
    expect(() =>
      parseMarketContextJson(JSON.stringify({ quotes: { BTCDEMO: { currency: 'BRL' } } })),
    ).toThrow(/estritamente positivo/);
  });
});

describe('loadPortfolioState with --market', () => {
  let dir: string;
  let prevMarketEnv: string | undefined;
  let prevZenEnv: string | undefined;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'aportelab-market-'));
    prevMarketEnv = process.env.APORTELAB_MARKET_FILE;
    prevZenEnv = process.env.APORTELAB_ZEN_MODE;
    delete process.env.APORTELAB_MARKET_FILE;
    delete process.env.APORTELAB_ZEN_MODE;
  });

  afterEach(() => {
    if (prevMarketEnv === undefined) delete process.env.APORTELAB_MARKET_FILE;
    else process.env.APORTELAB_MARKET_FILE = prevMarketEnv;
    if (prevZenEnv === undefined) delete process.env.APORTELAB_ZEN_MODE;
    else process.env.APORTELAB_ZEN_MODE = prevZenEnv;
    rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
    expect(consoleLogSpy).not.toHaveBeenCalled();
  });

  function writeSnapshot(name: string, content: unknown): string {
    const path = join(dir, name);
    writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
    return path;
  }

  it('loads a valid snapshot in --file mode and evaluates CRYPTO/INTERNATIONAL at snapshot prices', async () => {
    const state = createDemoPortfolioState();
    const { json } = await exportBackup(state);
    const backupPath = join(dir, 'backup.json');
    writeFileSync(backupPath, json);
    const marketPath = writeSnapshot('snapshot.json', validSnapshot());

    const result = await loadPortfolioState({ file: backupPath, marketFile: marketPath });
    expect(result.source).toBe('file');
    expect(result.market?.quotes.BTCDEMO?.price).toBe('600000.00');
    expect(result.market?.quotes.USADEMO?.price).toBe('200.00');

    const { handleEvaluatePortfolio } = createAporteLabMcpServer({
      state: result.state,
      market: result.market,
    });
    const evaluated = await handleEvaluatePortfolio({});
    const parsed = JSON.parse(evaluated.content[0]!.text) as {
      positions: { positions: Array<Record<string, unknown>> };
    };
    const btc = parsed.positions.positions.find((p) => p.ticker === 'BTCDEMO');
    const usa = parsed.positions.positions.find((p) => p.ticker === 'USADEMO');

    // 0.0025 BTCDEMO x 600000.00 snapshot price = 1500.00 (demo fixture price was 520000.00)
    expect(btc?.currentPrice).toBe('600000.00');
    expect(btc?.marketValue).toBe('1500.00');
    // 2 USADEMO x 200.00 USD snapshot price = 400.00 native USD value (converted to BRL at fxUsdBrl 5.42)
    expect(usa?.nativePrice).toBe('200.00');
    expect(usa?.currentPrice).toBe('1084.00');
    expect(usa?.nativeCurrentValue).toBe('400.00');
    expect(usa?.marketValue).toBe('2168.00');
  });

  it('respects APORTELAB_MARKET_FILE env var (demo mode)', async () => {
    const marketPath = writeSnapshot('snapshot.json', validSnapshot());
    process.env.APORTELAB_MARKET_FILE = marketPath;

    const result = await loadPortfolioState({ demo: true });
    expect(result.source).toBe('demo');
    expect(result.market?.quotes.BTCDEMO?.price).toBe('600000.00');
  });

  it('fails fast (exit 1) when the snapshot file does not exist', async () => {
    const exitSpy = mockProcessExit();
    await expect(
      loadPortfolioState({ demo: true, marketFile: join(dir, 'missing.json') }),
    ).rejects.toThrow('process.exit(1)');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('fails fast (exit 1) on invalid JSON snapshot', async () => {
    const marketPath = writeSnapshot('broken.json', '{ not valid json');
    const exitSpy = mockProcessExit();
    await expect(loadPortfolioState({ demo: true, marketFile: marketPath })).rejects.toThrow(
      'process.exit(1)',
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('fails fast (exit 1) when snapshot has no valid quotes record or price', async () => {
    const exitSpy = mockProcessExit();
    const noQuotes = writeSnapshot('no-quotes.json', { macro: {} });
    await expect(loadPortfolioState({ demo: true, marketFile: noQuotes })).rejects.toThrow(
      'process.exit(1)',
    );
    const badPrice = writeSnapshot('bad-price.json', { quotes: { BTCDEMO: { price: '0.00' } } });
    await expect(loadPortfolioState({ demo: true, marketFile: badPrice })).rejects.toThrow(
      'process.exit(1)',
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('hardens parseMarketContextJson against dangerous keys, non-positive fxUsdBrl, and invalid asOfDate', () => {
    expect(() =>
      parseMarketContextJson('{"quotes":{"__proto__":{"price":"10.00"}}}'),
    ).toThrow(/proibida/i);
    expect(() =>
      parseMarketContextJson('{"quotes":{"constructor":{"price":"10.00"}}}'),
    ).toThrow(/proibida/i);
    expect(() =>
      parseMarketContextJson('{"quotes":{"prototype":{"price":"10.00"}}}'),
    ).toThrow(/proibida/i);

    expect(() =>
      parseMarketContextJson(
        JSON.stringify({ quotes: { USADEMO: { price: '100.00', currency: 'USD', fxUsdBrl: '0' } } }),
      ),
    ).toThrow(/fxUsdBrl/i);
    expect(() =>
      parseMarketContextJson(
        JSON.stringify({ quotes: { USADEMO: { price: '100.00', currency: 'USD', fxUsdBrl: '-5.42' } } }),
      ),
    ).toThrow(/fxUsdBrl/i);

    expect(() =>
      parseMarketContextJson(
        JSON.stringify({ asOfDate: 'invalid', quotes: { BTCDEMO: { price: '500000.00' } } }),
      ),
    ).toThrow(/asOfDate/i);

    const ok = parseMarketContextJson(JSON.stringify(validSnapshot()));
    expect(Object.getPrototypeOf(ok.quotes)).toBeNull();
  });

  it('rejects files larger than 10 MiB in both loadMarketContextFile and loadPortfolioState', async () => {
    const oversizedMarket = join(dir, 'huge-market.json');
    const oversizedBackup = join(dir, 'huge-backup.json');
    const oversizedPayload = ' '.repeat(10 * 1024 * 1024 + 16);
    writeFileSync(oversizedMarket, oversizedPayload, 'utf-8');
    writeFileSync(oversizedBackup, oversizedPayload, 'utf-8');

    await expect(loadMarketContextFile(oversizedMarket)).rejects.toThrow(/10 MiB/);

    const exitSpy = mockProcessExit();
    await expect(loadPortfolioState({ file: oversizedBackup })).rejects.toThrow('process.exit(1)');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});

describe('Zen Mode monotonicity with CRYPTO/INTERNATIONAL (--market)', () => {
  it('evaluate_portfolio in Zen leaks no R$ or US$ amounts for crypto/international positions', async () => {
    const state = createDemoPortfolioState();
    const market = parseMarketContextJson(JSON.stringify(validSnapshot()));
    const { handleEvaluatePortfolio } = createAporteLabMcpServer({ state, market, zenMode: true });

    const result = await handleEvaluatePortfolio({});
    const raw = result.content[0]!.text;
    expect(raw).not.toMatch(/R\$|US\$/);

    const parsed = JSON.parse(raw) as {
      positions: { positions: Array<Record<string, unknown>> };
      summary: Record<string, unknown>;
    };
    expect(parsed.summary.totalMarketValue).toBeUndefined();
    expect(parsed.summary.totalEquity).toBeUndefined();
    const cryptoIntl = parsed.positions.positions.filter(
      (p) => p.ticker === 'BTCDEMO' || p.ticker === 'USADEMO',
    );
    expect(cryptoIntl.length).toBeGreaterThan(0);
    for (const pos of cryptoIntl) {
      expect(pos.qty).toBeUndefined();
      expect(pos.currentPrice).toBeUndefined();
      expect(pos.marketValue).toBeUndefined();
      expect(pos.nativeCurrentValue).toBeUndefined();
      expect(pos.currency).toBeUndefined();
      expect(pos.actualWeightPct).toBeDefined();
    }
  });

  it('simulate_rebalance in Zen leaks no R$ or US$ text', async () => {
    const state = createDemoPortfolioState();
    const market = parseMarketContextJson(JSON.stringify(validSnapshot()));
    const { handleSimulateRebalance } = createAporteLabMcpServer({ state, market, zenMode: true });

    const result = await handleSimulateRebalance({ contributionAmount: '1000.00' });
    const raw = result.content[0]!.text;
    expect(raw).not.toMatch(/R\$|US\$/);

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.zenMode).toBe(true);
    expect(parsed.cashBalanceUsed).toBeUndefined();
  });
});
