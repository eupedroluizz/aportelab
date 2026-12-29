import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { portfolioEvaluator } from '@/lib/finance/evaluator';
import { simulateContributionPlan } from '@/lib/finance/simulator';
import { simulatePatch } from '@/lib/ai/patch-engine';
type PatchDryRunReport = ReturnType<typeof simulatePatch>;
import { ActionPatchSchema, type ActionPatch } from '@/lib/ai/patch-schema';
import { generateContextPack } from '@/lib/ai/context-pack';
import { CivilDateSchema, PositiveDecimalStringSchema } from '@/lib/domain/schemas';
import type { PortfolioState, CivilDate, DecimalString } from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';
import type {
  ChallengeSummary,
  CustomGoalEvaluation,
  PortfolioSummary,
  PositionSnapshot,
  SimulationInput,
  SimulationPlan,
} from '@/lib/finance/contracts';
import { z } from 'zod';

export interface AporteLabMcpOptions {
  state: PortfolioState;
  market?: MarketContext;
  zenMode?: boolean;
}

type ResourceContent = { uri: string; mimeType: string; text: string };
type ResourceResult = { contents: ResourceContent[] };
type ToolContent = { type: 'text'; text: string };
type ToolResult = { content: ToolContent[]; isError?: boolean };

export interface McpServerHelpers {
  server: McpServer;
  handleReadSummary: () => Promise<ResourceResult>;
  handleReadPositions: () => Promise<ResourceResult>;
  handleReadGoals: () => Promise<ResourceResult>;
  handleReadContextPack: () => Promise<ResourceResult>;
  handleEvaluatePortfolio: (args: { asOfDate?: string; zenMode?: boolean }) => Promise<ToolResult>;
  handleSimulateRebalance: (args: { contributionAmount: string; useCashBalance?: boolean; zenMode?: boolean; respectUserLimits?: boolean; respectPhases?: boolean }) => Promise<ToolResult>;
  handleProposeActionPatch: (args: { patch: unknown; dryRun?: boolean; zenMode?: boolean }) => Promise<ToolResult>;
}

function redactMonetaryText(text: string): string {
  // Monotonic Zen redaction: covers BRL and USD-denominated amounts (and bare
  // currency tokens with no amount) so CRYPTO/INTERNATIONAL text cannot leak.
  return text.replace(/[+-]?\s*(?:R\$|US\$)\s*[+-]?[\d.,]*/g, '[Zen]');
}

/**
 * Zen redaction for patch-report strings (summary/error/warnings/changes).
 * Beyond currency-prefixed amounts, bare numbers in patch-engine messages can
 * leak the Caixinha/piggy-bank balance or a held quantity (e.g. "balance
 * 2339.15", "current position is 50", "available 1200.50"), so every bare
 * numeric token is replaced by `[Zen]`. ISO dates, uppercase ticker/op/error
 * code tokens (PETR4, HGLG11, BTC, FIIP11) and the trailing `%` sign are
 * preserved; the numeric `index` field itself is kept by the caller.
 */
function redactZenPatchText(text: string): string {
  const withCurrencyRedacted = redactMonetaryText(text);
  return withCurrencyRedacted.replace(
    /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b|\b[A-Z][A-Z0-9]+\b|[+-]?(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d*)?|\.\d+)%?/g,
    (match) => {
      if (/^\d{4}-\d{2}-\d{2}/.test(match)) return match;
      if (/^[A-Z][A-Z0-9]+$/.test(match)) return match;
      return match.endsWith('%') ? '[Zen]%' : '[Zen]';
    },
  );
}

/** Zen Mode: omit all absolute monetary values and R$ texts from simulation plan. */
function zenSafeSimulationPlan(plan: SimulationPlan): Record<string, unknown> {
  return {
    zenMode: true,
    allocations: plan.allocations.map((a) => ({
      assetId: a.assetId,
      ticker: a.ticker,
      reason: redactMonetaryText(a.reason),
    })),
    challengeCellToMark: plan.challengeCellToMark,
    skippedAssets: plan.skippedAssets.map((sa) => ({
      assetId: sa.assetId,
      ticker: sa.ticker,
      reason: redactMonetaryText(sa.reason),
    })),
    alternatives: plan.alternatives.map((a) => ({
      kind: a.kind,
      targetTicker: a.targetTicker,
      description: redactMonetaryText(a.description),
    })),
    flags: plan.flags.map((flag) => redactMonetaryText(flag)),
  };
}

/** Zen Mode: omit all absolute monetary values and R$ deltas from patch report. */
function zenSafePatchReport(report: PatchDryRunReport): Record<string, unknown> {
  return {
    dryRun: true,
    applied: false,
    zenMode: true,
    isValid: report.isValid,
    validCount: report.validCount,
    rejectedCount: report.rejectedCount,
    summary: redactZenPatchText(report.summary),
    operations: report.operations.map((op) => ({
      index: op.index,
      op: op.op,
      status: op.status,
      summary: redactZenPatchText(op.summary),
      ...(op.error ? { error: redactZenPatchText(op.error) } : {}),
    })),
    warnings: report.warnings.map(redactZenPatchText),
  };
}

/** Zen Mode: keep only relative/percentage fields, omit absolute R$ values. */
function zenSafeSummary(summary: PortfolioSummary) {
  return {
    totalReturnPct: summary.totalReturnPct,
    portfolioYieldOnCostPct: summary.portfolioYieldOnCostPct,
    totalTargetWeightPct: summary.totalTargetWeightPct,
    targetWeightWarning: summary.targetWeightWarning,
    overallGoalProgressPct: summary.overallGoalProgressPct,
  };
}

function zenSafePositions(positions: PositionSnapshot[], watchlist: PositionSnapshot[]) {
  const redact = (p: PositionSnapshot) => ({
    assetId: p.assetId,
    ticker: p.ticker,
    assetClass: p.assetClass,
    status: p.status,
    unrealizedPnLPct: p.unrealizedPnLPct,
    totalReturnPct: p.totalReturnPct,
    yieldOnCostPct: p.yieldOnCostPct,
    actualWeightPct: p.actualWeightPct,
    targetWeightPct: p.targetWeightPct,
    weightDeviationPct: p.weightDeviationPct,
    goalBasis: p.goalBasis,
    goalProgressPct: p.goalProgressPct,
    valuation: p.valuation
      ? { status: p.valuation.status, marginToCeilingPct: p.valuation.marginToCeilingPct }
      : null,
  });
  return { positions: positions.map(redact), watchlist: watchlist.map(redact) };
}

/** Zen Mode: omit all absolute monetary values from challenge and customGoals. */
function zenSafeGoals(
  challenge: ChallengeSummary,
  customGoals: CustomGoalEvaluation[],
) {
  return {
    challenge: {
      enabled: challenge.enabled,
      completedCount: challenge.completedCount,
      totalCount: challenge.totalCount,
      progressPct: challenge.progressPct,
      invariantSatisfied: challenge.invariantSatisfied,
    },
    customGoals: customGoals.map((goal) => ({
      id: goal.id,
      title: redactMonetaryText(goal.title),
      type: goal.type,
      ...(goal.assetClass !== undefined ? { assetClass: goal.assetClass } : {}),
      progressPct: goal.progressPct,
      deadline: {
        targetDate: goal.deadline.targetDate,
        daysRemaining: goal.deadline.daysRemaining,
        monthsRemaining: goal.deadline.monthsRemaining,
        paceStatus: goal.deadline.paceStatus,
      },
      ...(goal.note !== undefined ? { note: redactMonetaryText(goal.note) } : {}),
    })),
  };
}

export function createAporteLabMcpServer(options: AporteLabMcpOptions): McpServerHelpers {
  const { state, market, zenMode: serverZenMode = false } = options;
  const server = new McpServer({
    name: 'aportelab-mcp',
    version: '0.1.0',
  });

  // ----- Resources -----

  async function handleReadSummary(): Promise<ResourceResult> {
    const evaluation = portfolioEvaluator.evaluate(state, market);
    const content = serverZenMode ? zenSafeSummary(evaluation.summary) : evaluation.summary;
    return {
      contents: [{ uri: 'aportelab://summary', mimeType: 'application/json', text: JSON.stringify(content, null, 2) }],
    };
  }

  server.registerResource('summary', 'aportelab://summary', {
    description: 'Portfolio summary from portfolioEvaluator.evaluate()',
    mimeType: 'application/json',
  }, handleReadSummary);

  async function handleReadPositions(): Promise<ResourceResult> {
    const evaluation = portfolioEvaluator.evaluate(state, market);
    const content = serverZenMode
      ? zenSafePositions(evaluation.positions, evaluation.watchlist)
      : { positions: evaluation.positions, watchlist: evaluation.watchlist };
    return {
      contents: [{ uri: 'aportelab://positions', mimeType: 'application/json', text: JSON.stringify(content, null, 2) }],
    };
  }

  server.registerResource('positions', 'aportelab://positions', {
    description: 'Active positions & watchlist from portfolioEvaluator.evaluate()',
    mimeType: 'application/json',
  }, handleReadPositions);

  async function handleReadGoals(): Promise<ResourceResult> {
    const evaluation = portfolioEvaluator.evaluate(state, market);
    const content = serverZenMode
      ? zenSafeGoals(evaluation.challenge, evaluation.customGoals)
      : {
          challenge: evaluation.challenge,
          customGoals: evaluation.customGoals,
        };
    return {
      contents: [{ uri: 'aportelab://goals', mimeType: 'application/json', text: JSON.stringify(content, null, 2) }],
    };
  }

  server.registerResource('goals', 'aportelab://goals', {
    description: 'Portfolio goal progress, custom goals, and challenge status',
    mimeType: 'application/json',
  }, handleReadGoals);

  async function handleReadContextPack(): Promise<ResourceResult> {
    const evaluation = portfolioEvaluator.evaluate(state, market);
    const pack = generateContextPack(state, {
      format: 'markdown',
      privacyMode: serverZenMode ? 'relative_only' : 'full',
      packScope: 'full',
      market,
      evaluation,
    });
    return {
      contents: [{ uri: 'aportelab://context-pack', mimeType: 'text/markdown', text: pack.content }],
    };
  }

  server.registerResource('context-pack', 'aportelab://context-pack', {
    description: 'Generated context pack (markdown)',
    mimeType: 'text/markdown',
  }, handleReadContextPack);

  // ----- Tools -----

  async function handleEvaluatePortfolio(args: { asOfDate?: string; zenMode?: boolean }): Promise<ToolResult> {
    if (args.asOfDate !== undefined) {
      const parsedDate = CivilDateSchema.safeParse(args.asOfDate);
      if (!parsedDate.success) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ error: 'INVALID_AS_OF_DATE', message: 'Expected valid CivilDate YYYY-MM-DD' }, null, 2) }],
          isError: true,
        };
      }
    }
    const zen = serverZenMode || (args.zenMode ?? false);
    const evaluation = portfolioEvaluator.evaluate(state, market, args.asOfDate as CivilDate | undefined);
    const summary = zen ? zenSafeSummary(evaluation.summary) : evaluation.summary;
    const positions = zen
      ? zenSafePositions(evaluation.positions, evaluation.watchlist)
      : { positions: evaluation.positions, watchlist: evaluation.watchlist };
    const goals = zen
      ? zenSafeGoals(evaluation.challenge, evaluation.customGoals)
      : { challenge: evaluation.challenge, customGoals: evaluation.customGoals };
    return {
      content: [{ type: 'text', text: JSON.stringify({
        asOfDate: evaluation.asOfDate,
        summary,
        positions,
        goals,
      }, null, 2) }],
    };
  }

  server.registerTool('evaluate_portfolio', {
    description: 'Evaluates the portfolio and returns summary, positions, and goals (neutral, CVM Res. 19/20 compliant).',
    inputSchema: z.object({
      asOfDate: z.string().optional().describe('Evaluation date as CivilDate YYYY-MM-DD. Defaults to today.'),
      zenMode: z.boolean().optional().describe('When true, applies relative-only privacy mode (Zen Mode), omitting sensitive R$ values.'),
    }),
  }, async (args) => handleEvaluatePortfolio(args));

  async function handleSimulateRebalance(args: { contributionAmount: string; useCashBalance?: boolean; zenMode?: boolean; respectUserLimits?: boolean; respectPhases?: boolean }): Promise<ToolResult> {
    const parsedAmount = PositiveDecimalStringSchema.safeParse(args.contributionAmount);
    if (!parsedAmount.success) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'INVALID_CONTRIBUTION_AMOUNT', message: 'Expected a strictly positive decimal string' }, null, 2) }],
        isError: true,
      };
    }
    const zen = serverZenMode || (args.zenMode ?? false);
    // When Zen Mode is active, force useCashBalance to false
    const input: SimulationInput = {
      newCashAmount: parsedAmount.data as DecimalString,
      useCashBalance: zen ? false : (args.useCashBalance ?? true),
      respectUserLimits: args.respectUserLimits ?? true,
      respectPhases: args.respectPhases ?? true,
    };
    const plan = simulateContributionPlan(state, input, market);
    const output = zen ? zenSafeSimulationPlan(plan) : plan;
    return {
      content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
    };
  }

  server.registerTool('simulate_rebalance', {
    description: 'Simulates a rebalance/allocation plan for a new cash contribution (mathematical, neutral educational copy).',
    inputSchema: z.object({
      contributionAmount: z.string().describe('New cash amount to allocate (positive decimal string).'),
      useCashBalance: z.boolean().optional().describe('Whether to use the existing cash balance in addition to the new contribution.'),
      respectUserLimits: z.boolean().optional().describe('Whether to respect user-configured ceiling rules.'),
      respectPhases: z.boolean().optional().describe('Whether to respect asset phase groups.'),
      zenMode: z.boolean().optional().describe('When true, omits sensitive R$ values from the simulation output.'),
    }),
  }, async (args) => handleSimulateRebalance(args));

  async function handleProposeActionPatch(args: { patch: unknown; dryRun?: boolean; zenMode?: boolean }): Promise<ToolResult> {
    const zen = serverZenMode || (args.zenMode ?? false);
    // Reject apply (dryRun === false) in MCP — only simulation supported
    if (args.dryRun === false) {
      return {
        content: [{ type: 'text', text: JSON.stringify({
          isError: true,
          error: 'APPLY_NOT_SUPPORTED_IN_MCP',
          applied: false,
          operations: [],
        }, null, 2) }],
        isError: true,
      };
    }
    const parsedPatch = ActionPatchSchema.safeParse(args.patch);
    if (!parsedPatch.success) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'Invalid ActionPatch', details: parsedPatch.error.message }, null, 2) }],
        isError: true,
      };
    }
    const report = simulatePatch(state, parsedPatch.data as ActionPatch, portfolioEvaluator, market);
    const output = zen
      ? zenSafePatchReport(report)
      : {
          dryRun: true,
          applied: false,
          isValid: report.isValid,
          validCount: report.validCount,
          rejectedCount: report.rejectedCount,
          summary: report.summary,
          operations: report.operations,
          metrics: report.metrics,
          warnings: report.warnings,
        };
    return {
      content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
    };
  }

  server.registerTool('propose_action_patch', {
    description: 'Validates and simulates an ActionPatch (dry-run only; never mutates disk).',
    inputSchema: z.object({
      patch: z.any().describe('ActionPatch JSON object to validate and simulate.'),
      dryRun: z.boolean().optional().describe('Must be true or omitted; applying patches directly in MCP is not supported.'),
      zenMode: z.boolean().optional().describe('When true, omits monetary metrics and R$ deltas.'),
    }),
  }, async (args) => handleProposeActionPatch(args));

  return {
    server,
    handleReadSummary,
    handleReadPositions,
    handleReadGoals,
    handleReadContextPack,
    handleEvaluatePortfolio,
    handleSimulateRebalance,
    handleProposeActionPatch,
  };
}
