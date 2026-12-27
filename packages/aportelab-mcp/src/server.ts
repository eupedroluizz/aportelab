import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { portfolioEvaluator } from '@/lib/finance/evaluator';
import { simulateContributionPlan, D } from '@/lib/finance/simulator';
import { simulatePatch } from '@/lib/ai/patch-engine';
import { ActionPatchSchema } from '@/lib/ai/patch-schema';
import { generateContextPack } from '@/lib/ai/context-pack';
import type { PortfolioState, CivilDate, DecimalString } from '@/lib/domain/types';
import type { MarketContext } from '@/lib/market/contracts';
import type {
  ChallengeSummary,
  CustomGoalEvaluation,
  PortfolioSummary,
  PositionSnapshot,
  SimulationInput,
  SimulationPlan,
  SimulationAllocationItem,
  SimulationAlternativeOption,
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

/** Zen Mode: omit all absolute monetary values and R$ texts from simulation plan. */
function zenSafeSimulationPlan(plan: SimulationPlan): SimulationPlan {
  const redactDesc = (d: string) =>
    d.split('R$').join('R\\$').split('$').join('\\$');
  return {
    newCashAmount: '—',
    cashBalanceUsed: '—',
    effectiveBudget: '—',
    allocations: plan.allocations.map((a) => ({
      assetId: a.assetId,
      ticker: a.ticker,
      qty: a.qty,
      unitPrice: '—',
      estimatedCost: '—',
      estimatedFees: '—',
      reason: a.reason,
    })),
    totalAllocatedCost: '—',
    totalEstimatedFees: '—',
    leftoverToCash: '—',
    challengeCellToMark: plan.challengeCellToMark,
    challengeCellNominalValue: '—',
    skippedAssets: plan.skippedAssets.map((sa) => ({
      assetId: sa.assetId,
      ticker: sa.ticker,
      reason: sa.reason,
      detail: '—',
    })),
    alternatives: plan.alternatives.map((a) => ({
      kind: a.kind,
      targetTicker: a.targetTicker,
      missingAmount: '—',
      description: redactDesc(a.description),
    })),
    flags: plan.flags,
  };
}

/** Zen Mode: omit all absolute monetary values and R$ deltas from patch report metrics. */
function zenSafePatchReport(metrics: {
  validCount: number;
  rejectedCount: number;
  summary?: string;
  metrics: Record<string, unknown>;
  warnings: string[];
}): {
  validCount: number;
  rejectedCount: number;
  summary: string;
  metrics: Record<string, unknown>;
  warnings: string[];
} {
  const redacted: Record<string, unknown> = { ...metrics };
  // Strip monetary values from metrics object keys
  const moneyKeys = Object.keys(redacted).filter(
    (k) => k.toLowerCase().includes('r$') || k.toLowerCase().includes('money') || k.toLowerCase().includes('valor') || k.toLowerCase().includes('custo') || k.toLowerCase().includes('taxa') || k.toLowerCase().includes('pvp') || k.toLowerCase().includes('dy') || k.toLowerCase().includes('dyield')
  );
  for (const key of moneyKeys) {
    redacted[key] = '—';
  }
  return {
    validCount: metrics.validCount,
    rejectedCount: metrics.rejectedCount,
    summary: (metrics.summary ?? '').split('R$').join('R\\$').split('$').join('\\$'),
    metrics: redacted,
    warnings: metrics.warnings,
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
      title: goal.title,
      type: goal.type,
      ...(goal.assetClass !== undefined ? { assetClass: goal.assetClass } : {}),
      progressPct: goal.progressPct,
      deadline: {
        targetDate: goal.deadline.targetDate,
        daysRemaining: goal.deadline.daysRemaining,
        monthsRemaining: goal.deadline.monthsRemaining,
        paceStatus: goal.deadline.paceStatus,
      },
      ...(goal.note !== undefined ? { note: goal.note } : {}),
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
    const zen = serverZenMode || (args.zenMode ?? false);
    // When Zen Mode is active, force useCashBalance to false
    const input: SimulationInput = {
      newCashAmount: args.contributionAmount as DecimalString,
      useCashBalance: zen ? false : (args.useCashBalance ?? true),
      respectUserLimits: args.respectUserLimits ?? true,
      respectPhases: args.respectPhases ?? true,
    };
    let plan = simulateContributionPlan(state, input, market);
    // When Zen Mode is active, apply zen-safe simulation plan
    if (zen) {
      plan = zenSafeSimulationPlan(plan);
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(plan, null, 2) }],
    };
  }

  server.registerTool('simulate_rebalance', {
    description: 'Simulates a rebalance/allocation plan for a new cash contribution (mathematical, neutral educational copy).',
    inputSchema: z.object({
      contributionAmount: z.string().describe('New cash amount to allocate (decimal string).'),
      useCashBalance: z.boolean().optional().describe('Whether to use the existing cash balance in addition to the new contribution.'),
      mode: z.string().optional().describe('Simulation mode hint (respected by the simulator where applicable).'),
    }),
  }, async (args) => handleSimulateRebalance(args));

  async function handleProposeActionPatch(args: { patch: unknown; dryRun?: boolean }): Promise<ToolResult> {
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
    let validated: unknown;
    try {
      validated = ActionPatchSchema.parse(args.patch);
    } catch (err) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'Invalid ActionPatch', details: String(err) }, null, 2) }],
        isError: true,
      };
    }
    const report = simulatePatch(state, validated as any, portfolioEvaluator, market);
    let output = {
      dryRun: true,
      isValid: report.isValid,
      validCount: report.validCount,
      rejectedCount: report.rejectedCount,
      summary: report.summary,
      metrics: report.metrics,
      warnings: report.warnings,
    };
    // When Zen Mode is active, apply zen-safe patch report
    if (zen) {
      output = {
        ...output,
        metrics: zenSafePatchReport(output.metrics),
      };
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
    };
  }

  server.registerTool('propose_action_patch', {
    description: 'Validates and simulates an ActionPatch (dry-run by default; never mutates disk unless explicitly handled).',
    inputSchema: z.object({
      patch: z.any().describe('ActionPatch JSON object to validate and simulate.'),
      dryRun: z.boolean().optional().describe('When true (default), the patch is only simulated, never applied.'),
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
