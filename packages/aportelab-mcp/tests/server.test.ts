import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createAporteLabMcpServer } from '../src/server';
import { loadPortfolioState } from '../src/loader';
import { exportBackup } from '@/lib/storage/backup';
import { createDemoPortfolioState } from '@/lib/storage/demo-fixtures';
import { createDemoMarketContext } from '@/lib/storage/demo-fixtures';

// Spy on console.log to enforce zero calls in src/**
const consoleLogSpy = vi.hoisted(() => vi.spyOn(console, 'log').mockImplementation(() => {}));

function first<T>(arr: readonly T[]): T {
  return arr[0]!;
}

describe('AporteLab MCP Server', () => {
  const state = createDemoPortfolioState();
  const market = createDemoMarketContext();

  describe('Resources', () => {
    it('aportelab://summary returns JSON with portfolio summary', async () => {
      const { handleReadSummary } = createAporteLabMcpServer({ state, market });
      const result = await handleReadSummary();
      expect(result.contents).toHaveLength(1);
      expect(first(result.contents).mimeType).toBe('application/json');
      const parsed = JSON.parse(first(result.contents).text);
      expect(parsed.totalMarketValue).toBeDefined();
      expect(parsed.cashBalance).toBeDefined();
      expect(parsed.totalEquity).toBeDefined();
    });

    it('aportelab://positions returns JSON with positions and watchlist', async () => {
      const { handleReadPositions } = createAporteLabMcpServer({ state, market });
      const result = await handleReadPositions();
      expect(first(result.contents).mimeType).toBe('application/json');
      const parsed = JSON.parse(first(result.contents).text);
      expect(Array.isArray(parsed.positions)).toBe(true);
      expect(Array.isArray(parsed.watchlist)).toBe(true);
      expect(parsed.positions.length ?? 0).toBeGreaterThan(0);
    });

    it('aportelab://goals returns challenge and customGoals', async () => {
      const { handleReadGoals } = createAporteLabMcpServer({ state, market });
      const result = await handleReadGoals();
      expect(first(result.contents).mimeType).toBe('application/json');
      const parsed = JSON.parse(first(result.contents).text);
      expect(parsed.challenge).toBeDefined();
      expect(parsed.challenge.enabled).toBeDefined();
      expect(Array.isArray(parsed.customGoals)).toBe(true);
    });

    it('aportelab://context-pack returns markdown text', async () => {
      const { handleReadContextPack } = createAporteLabMcpServer({ state, market });
      const result = await handleReadContextPack();
      expect(first(result.contents).mimeType).toBe('text/markdown');
      const text = first(result.contents).text;
      expect(typeof text).toBe('string');
      expect(text.length).toBeGreaterThan(0);
    });
  });

  describe('Zen Mode redaction', () => {
    it('omits sensitive R$ values in summary when zenMode is true', async () => {
      const { handleReadSummary } = createAporteLabMcpServer({ state, market, zenMode: true });
      const result = await handleReadSummary();
      const parsed = JSON.parse(first(result.contents).text);
      // Absolute R$ values should be absent in zen mode
      expect(parsed.totalMarketValue).toBeUndefined();
      expect(parsed.cashBalance).toBeUndefined();
      expect(parsed.totalEquity).toBeUndefined();
      // Relative fields should be preserved
      expect(parsed.totalReturnPct).toBeDefined();
      expect(parsed.overallGoalProgressPct).toBeDefined();
    });

    it('omits sensitive R$ values in positions when zenMode is true', async () => {
      const { handleReadPositions } = createAporteLabMcpServer({ state, market, zenMode: true });
      const result = await handleReadPositions();
      const parsed = JSON.parse(first(result.contents).text);
      const positions = parsed.positions ?? [];
      for (const pos of positions) {
        expect(pos.marketValue).toBeUndefined();
        expect(pos.qty).toBeUndefined();
        expect(pos.averagePrice).toBeUndefined();
        expect(pos.currentPrice).toBeUndefined();
        // Relative fields should be preserved
        expect(pos.actualWeightPct).toBeDefined();
        expect(pos.ticker).toBeDefined();
      }
    });

    it('evaluate_portfolio tool respects per-call zenMode override', async () => {
      const { handleEvaluatePortfolio } = createAporteLabMcpServer({ state, market, zenMode: false });
      const result = await handleEvaluatePortfolio({ zenMode: true });
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.summary.totalMarketValue).toBeUndefined();
      expect(parsed.summary.totalReturnPct).toBeDefined();

      // Regression: challenge and customGoals must also redact all absolute monetary fields
      expect(parsed.goals.challenge.completedNominalTotal).toBeUndefined();
      expect(parsed.goals.challenge.completedActualTotal).toBeUndefined();
      expect(parsed.goals.challenge.remainingNominalTotal).toBeUndefined();
      expect(parsed.goals.challenge.minOpenCellValue).toBeUndefined();
      expect(parsed.goals.challenge.progressPct).toBeDefined();
      expect(parsed.goals.challenge.completedCount).toBeDefined();
      for (const goal of parsed.goals.customGoals) {
        expect(goal.targetAmount).toBeUndefined();
        expect(goal.currentAmount).toBeUndefined();
        expect(goal.remainingAmount).toBeUndefined();
        expect(goal.deadline.requiredMonthlyContribution).toBeUndefined();
        expect(goal.progressPct).toBeDefined();
        expect(goal.deadline.paceStatus).toBeDefined();
      }
    });

    it('omits sensitive R$ values in aportelab://goals resource when zenMode is true', async () => {
      const { handleReadGoals } = createAporteLabMcpServer({ state, market, zenMode: true });
      const result = await handleReadGoals();
      const raw = first(result.contents).text;
      expect(raw).not.toContain('R$');
      const parsed = JSON.parse(raw);

      expect(parsed.challenge.completedNominalTotal).toBeUndefined();
      expect(parsed.challenge.completedActualTotal).toBeUndefined();
      expect(parsed.challenge.remainingNominalTotal).toBeUndefined();
      expect(parsed.challenge.minOpenCellValue).toBeUndefined();
      expect(parsed.challenge.progressPct).toBeDefined();
      expect(parsed.challenge.completedCount).toBe(24);
      expect(parsed.challenge.totalCount).toBe(60);

      expect(parsed.customGoals.length).toBeGreaterThan(0);
      for (const goal of parsed.customGoals) {
        expect(goal.id).toBeDefined();
        expect(goal.title).toBeDefined();
        expect(goal.type).toBeDefined();
        expect(goal.progressPct).toBeDefined();
        expect(goal.targetAmount).toBeUndefined();
        expect(goal.currentAmount).toBeUndefined();
        expect(goal.remainingAmount).toBeUndefined();
        expect(goal.deadline.requiredMonthlyContribution).toBeUndefined();
        expect(goal.deadline.paceStatus).toBeDefined();
      }
    });
  });

  describe('Tools', () => {
    it('evaluate_portfolio returns summary, positions, and goals', async () => {
      const { handleEvaluatePortfolio } = createAporteLabMcpServer({ state, market });
      const result = await handleEvaluatePortfolio({});
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.summary).toBeDefined();
      expect(parsed.positions).toBeDefined();
      expect(parsed.goals).toBeDefined();
      expect(parsed.goals.challenge).toBeDefined();
      expect(Array.isArray(parsed.goals.customGoals)).toBe(true);
    });

    it('evaluate_portfolio accepts asOfDate', async () => {
      const { handleEvaluatePortfolio } = createAporteLabMcpServer({ state, market });
      const result = await handleEvaluatePortfolio({ asOfDate: '2026-12-19' });
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.asOfDate).toBe('2026-12-19');
    });

    it('simulate_rebalance returns allocation plan', async () => {
      const { handleSimulateRebalance } = createAporteLabMcpServer({ state, market });
      const result = await handleSimulateRebalance({ contributionAmount: '1000.00' });
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.newCashAmount).toBe('1000.00');
      expect(Array.isArray(parsed.allocations)).toBe(true);
      expect(parsed.totalAllocatedCost).toBeDefined();
    });

    it('simulate_rebalance accepts useCashBalance', async () => {
      const { handleSimulateRebalance } = createAporteLabMcpServer({ state, market });
      const result = await handleSimulateRebalance({ contributionAmount: '500.00', useCashBalance: false });
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.newCashAmount).toBe('500.00');
    });

    it('propose_action_patch with dryRun: true (default) is non-mutating', async () => {
      const { handleProposeActionPatch } = createAporteLabMcpServer({ state, market });
      const patch = {
        schemaVersion: 3,
        kind: 'aportelab.patch',
        patchId: 'test-patch-1',
        createdAt: '2026-12-27T10:00:00Z',
        authorAgent: 'test-agent',
        summary: 'Test patch',
        operations: [
          {
            op: 'TOGGLE_CHALLENGE_CELL',
            cellId: 25,
            status: 'COMPLETED',
            actualAmount: '50.00',
          },
        ],
      };
      const result = await handleProposeActionPatch({ patch });
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.dryRun).toBe(true);
      expect(typeof parsed.isValid).toBe('boolean');
      expect(typeof parsed.validCount).toBe('number');
      expect(typeof parsed.rejectedCount).toBe('number');
      expect(parsed.summary).toBeDefined();
      expect(parsed.metrics).toBeDefined();
    });

    it('propose_action_patch with explicit dryRun: false rejects with APPLY_NOT_SUPPORTED_IN_MCP', async () => {
      const { handleProposeActionPatch } = createAporteLabMcpServer({ state, market });
      const patch = {
        schemaVersion: 3,
        kind: 'aportelab.patch',
        patchId: 'test-patch-2',
        createdAt: '2026-12-27T10:00:00Z',
        authorAgent: 'test-agent',
        summary: 'Test patch 2',
        operations: [
          {
            op: 'UPSERT_CUSTOM_GOAL',
            title: 'Test goal',
            type: 'TOTAL_EQUITY',
            targetAmount: '10000.00',
          },
        ],
      };
      const result = await handleProposeActionPatch({ patch, dryRun: false });
      expect(result.isError).toBe(true);
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.error).toBe('APPLY_NOT_SUPPORTED_IN_MCP');
      expect(parsed.applied).toBe(false);
      expect(Array.isArray(parsed.operations)).toBe(true);
    });

    it('propose_action_patch with invalid patch returns isError: true', async () => {
      const { handleProposeActionPatch } = createAporteLabMcpServer({ state, market });
      const result = await handleProposeActionPatch({ patch: { kind: 'invalid' } });
      expect(result.isError).toBe(true);
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.error).toBe('Invalid ActionPatch');
    });

    it('propose_action_patch rejects patch with missing required fields', async () => {
      const { handleProposeActionPatch } = createAporteLabMcpServer({ state, market });
      const result = await handleProposeActionPatch({ patch: {} });
      expect(result.isError).toBe(true);
    });
  });

  describe('Backup loader', () => {
    it('loads demo state when --demo is passed', async () => {
      const result = await loadPortfolioState({ demo: true });
      expect(result.source).toBe('demo');
      expect(result.zenMode).toBe(false);
      expect(result.state.portfolio.name).toBeDefined();
      expect(Array.isArray(result.state.assets)).toBe(true);
    });

    it('exits with error when no file or demo is specified', async () => {
      let exitCode: number | string | null | undefined = 0;
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code) => {
        exitCode = code;
        throw new Error(`process.exit(${code})`);
      });
      await expect(loadPortfolioState({})).rejects.toThrow('process.exit(1)');
      exitSpy.mockRestore();
      expect(exitCode).toBe(1);
    });

    it('sets zenMode from zen flag', async () => {
      const result = await loadPortfolioState({ demo: true, zen: true });
      expect(result.zenMode).toBe(true);
      expect(result.source).toBe('demo');
    });

    it('loads v3 backup JSON from file', async () => {
      const { json } = await exportBackup(state);
      const dir = mkdtempSync(join(tmpdir(), 'aportelab-test-'));
      const filePath = join(dir, 'backup-v3.json');
      writeFileSync(filePath, json);

      try {
        const result = await loadPortfolioState({ file: filePath });
        expect(result.source).toBe('file');
        expect(result.state.portfolio.name).toBe(state.portfolio.name);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('loads v1 backup JSON from file (migrated)', async () => {
      const v1Payload = JSON.parse(JSON.stringify(state));
      const checksum = await computeTestChecksum(v1Payload);
      const envelope = {
        schemaVersion: 1,
        app: 'aportelab',
        exportedAt: '2026-01-01T00:00:00Z',
        checksumSha256: checksum,
        payload: v1Payload,
      };
      const dir = mkdtempSync(join(tmpdir(), 'aportelab-test-'));
      const filePath = join(dir, 'backup-v1.json');
      writeFileSync(filePath, JSON.stringify(envelope, null, 2));

      try {
        const result = await loadPortfolioState({ file: filePath });
        expect(result.source).toBe('file');
        expect(result.state.portfolio.name).toBe(state.portfolio.name);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('loads v2 backup JSON from file (migrated)', async () => {
      const v2Payload = JSON.parse(JSON.stringify(state));
      const checksum = await computeTestChecksum(v2Payload);
      const envelope = {
        schemaVersion: 2,
        app: 'aportelab',
        exportedAt: '2026-01-01T00:00:00Z',
        checksumSha256: checksum,
        payload: v2Payload,
      };
      const dir = mkdtempSync(join(tmpdir(), 'aportelab-test-'));
      const filePath = join(dir, 'backup-v2.json');
      writeFileSync(filePath, JSON.stringify(envelope, null, 2));

      try {
        const result = await loadPortfolioState({ file: filePath });
        expect(result.source).toBe('file');
        expect(result.state.portfolio.name).toBe(state.portfolio.name);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('returns error when backup file is invalid', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'aportelab-test-'));
      const filePath = join(dir, 'invalid.json');
      writeFileSync(filePath, '{ not valid json');

      let exitCode: number | string | null | undefined = 0;
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code) => {
        exitCode = code;
        throw new Error(`process.exit(${code})`);
      });
      await expect(loadPortfolioState({ file: filePath })).rejects.toThrow('process.exit(1)');
      exitSpy.mockRestore();
      expect(exitCode).toBe(1);
      rmSync(dir, { recursive: true, force: true });
    });

    it('respects APORTELAB_BACKUP_FILE env var', async () => {
      const { json } = await exportBackup(state);
      const dir = mkdtempSync(join(tmpdir(), 'aportelab-test-'));
      const filePath = join(dir, 'backup-env.json');
      writeFileSync(filePath, json);

      const prevEnv = process.env.APORTELAB_BACKUP_FILE;
      process.env.APORTELAB_BACKUP_FILE = filePath;
      try {
        const result = await loadPortfolioState({});
        expect(result.source).toBe('file');
        expect(result.state.portfolio.name).toBe(state.portfolio.name);
      } finally {
        process.env.APORTELAB_BACKUP_FILE = prevEnv;
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('respects APORTELAB_ZEN_MODE env var', async () => {
      const prevEnv = process.env.APORTELAB_ZEN_MODE;
      process.env.APORTELAB_ZEN_MODE = '1';
      try {
        const result = await loadPortfolioState({ demo: true });
        expect(result.zenMode).toBe(true);
      } finally {
        process.env.APORTELAB_ZEN_MODE = prevEnv;
      }
    });
  });

  describe('Zen Mode server override', () => {
    it('serverZenMode takes precedence over per-call args.zenMode=false', async () => {
      const { handleEvaluatePortfolio } = createAporteLabMcpServer({ state, market, zenMode: true });
      const result = await handleEvaluatePortfolio({ zenMode: false });
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      // serverZenMode=true should override args.zenMode=false
      expect(parsed.summary.totalMarketValue).toBeUndefined();
      expect(parsed.summary.totalReturnPct).toBeDefined();
    });

    it('simulate_rebalance forces useCashBalance=false in Zen Mode', async () => {
      const { handleSimulateRebalance } = createAporteLabMcpServer({ state, market, zenMode: true });
      const result = await handleSimulateRebalance({ contributionAmount: '1000.00' });
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      // Zen Mode: monetary fields and R$ strings are completely omitted
      expect(parsed.zenMode).toBe(true);
      expect(parsed.cashBalanceUsed).toBeUndefined();
      expect(parsed.newCashAmount).toBeUndefined();
      expect(JSON.stringify(parsed)).not.toMatch(/R\$\s*\d/);
    });

    it('propose_action_patch rejects dryRun===false with APPLY_NOT_SUPPORTED_IN_MCP', async () => {
      const { handleProposeActionPatch } = createAporteLabMcpServer({ state, market });
      const patch = {
        schemaVersion: 3,
        kind: 'aportelab.patch',
        patchId: 'test-patch-1',
        createdAt: '2026-12-27T10:00:00Z',
        authorAgent: 'test-agent',
        summary: 'Test patch',
        operations: [
          {
            op: 'TOGGLE_CHALLENGE_CELL',
            cellId: 25,
            status: 'COMPLETED',
          },
        ],
      };
      const result = await handleProposeActionPatch({ patch, dryRun: false });
      expect(result.isError).toBe(true);
      const parsed = JSON.parse(first(result.content).text);
      expect(parsed.error).toBe('APPLY_NOT_SUPPORTED_IN_MCP');
      expect(parsed.applied).toBe(false);
      expect(Array.isArray(parsed.operations)).toBe(true);
    });

    it('propose_action_patch with Zen Mode applies zenSafePatchReport', async () => {
      const { handleProposeActionPatch } = createAporteLabMcpServer({ state, market, zenMode: true });
      const patch = {
        schemaVersion: 3,
        kind: 'aportelab.patch',
        patchId: 'test-patch-1',
        createdAt: '2026-12-27T10:00:00Z',
        authorAgent: 'test-agent',
        summary: 'Test patch',
        operations: [
          {
            op: 'TOGGLE_CHALLENGE_CELL',
            cellId: 25,
            status: 'COMPLETED',
          },
        ],
      };
      const result = await handleProposeActionPatch({ patch });
      expect(result.isError).toBeUndefined();
      const parsed = JSON.parse(first(result.content).text);
      // Zen Mode: monetary metrics omitted, applied=false, operations redacted
      expect(parsed.zenMode).toBe(true);
      expect(parsed.applied).toBe(false);
      expect(parsed.metrics).toBeUndefined();
      expect(Array.isArray(parsed.operations)).toBe(true);
      expect(JSON.stringify(parsed)).not.toMatch(/R\$\s*\d/);
    });

    it('propose_action_patch in Zen Mode redacts bare balances and held quantities in op.error and warnings', async () => {
      const { handleProposeActionPatch } = createAporteLabMcpServer({ state, market, zenMode: true });
      const firstAsset = state.assets.find((a) => a.ticker === 'PETR4') ?? state.assets[0]!;
      const patch = {
        schemaVersion: 4,
        kind: 'aportelab.patch',
        patchId: 'test-patch-zen-leak',
        createdAt: '2026-12-27T10:00:00Z',
        authorAgent: 'test-agent',
        summary: 'Test oversized withdrawal and sell',
        operations: [
          {
            op: 'ADD_CASH_ENTRY',
            type: 'WITHDRAWAL',
            date: '2026-12-27',
            amount: '9999999.99',
            note: 'Oversized withdrawal test',
          },
          {
            op: 'ADD_ORDER',
            ticker: firstAsset.ticker,
            assetId: firstAsset.id,
            side: 'SELL',
            date: '2026-12-27',
            qty: '999999',
            unitPrice: '35.00',
            fees: '0.00',
            isEstimatedPrice: false,
            fundedBy: 'NEW_CASH',
          },
        ],
      };
      const result = await handleProposeActionPatch({ patch });
      expect(result.isError).toBeUndefined();
      const raw = first(result.content).text;
      const parsed = JSON.parse(raw) as {
        zenMode: boolean;
        rejectedCount: number;
        operations: Array<{ status: string; error?: string; summary: string }>;
        warnings: string[];
      };
      expect(parsed.zenMode).toBe(true);
      expect(parsed.rejectedCount).toBeGreaterThanOrEqual(1);
      // Every rejected error and warning must redact bare numeric balances/positions to [Zen]
      for (const op of parsed.operations) {
        if (op.error) {
          expect(op.error).toContain('[Zen]');
          expect(op.error).not.toMatch(/\b\d+\.\d+\b/);
          expect(op.error).not.toMatch(/(?:position|balance|saldo|disponível|available)\s*(?:is|de|:)?\s*\d/i);
        }
      }
      for (const warning of parsed.warnings) {
        expect(warning).not.toMatch(/\b\d+\.\d+\b/);
      }
    });
  });

  describe('Zero console.log in src/**', () => {
    it('asserts no console.log calls in source files', () => {
      const srcDir = join(__dirname, '../src');
      const entries = readdirSync(srcDir, { recursive: true }) as string[];
      const files = entries.filter((e) => e.endsWith('.ts'));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const content = readFileSync(join(srcDir, file), 'utf-8');
        expect(content).not.toMatch(/console\.log\s*\(/);
      }
    });
  });
});

async function computeTestChecksum(payload: unknown): Promise<string> {
  const canonical = JSON.stringify(sortValue(payload));
  const encoder = new TextEncoder();
  const data = encoder.encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortValue(record[key]);
    }
    return sorted;
  }
  return value;
}
