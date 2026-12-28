import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ActionPatchSchema,
  type ActionPatch,
} from '@/lib/ai/patch-schema';
import {
  MAX_PATCH_OPERATIONS,
  getJcpTaxRate,
  normalizeB3Ticker,
} from '@/lib/domain/constants';
import {
  B3TickerSchema,
  BackupEnvelopeSchema,
  CivilDateSchema,
  CustodyPoolSchema,
  PiggyBankSchema,
  PortfolioStateSchema,
} from '@/lib/domain/schemas';
import { GLOSSARY_TERMS } from '@/lib/domain/glossary';
import type { BackupEnvelope, PortfolioState } from '@/lib/domain/types';

// Compile-time 1-to-1 contract checks between Zod schemas and TypeScript interfaces.
type AssertAssignable<T, U extends T> = [U] extends [T] ? true : never;
const _portfolioStateMatches: AssertAssignable<
  PortfolioState,
  z.infer<typeof PortfolioStateSchema>
> = true;
const _backupEnvelopeMatches: AssertAssignable<
  BackupEnvelope,
  z.infer<typeof BackupEnvelopeSchema>
> = true;

describe('Wave 0 Frozen Contracts & Vitest Setup', () => {
  it('registers fake-indexeddb globally for Node/jsdom Dexie tests', () => {
    expect(_portfolioStateMatches).toBe(true);
    expect(_backupEnvelopeMatches).toBe(true);
    expect(typeof globalThis.indexedDB).toBe('object');
    expect(typeof globalThis.indexedDB.open).toBe('function');
  });

  it('applies LC 224/2025 JCP IRRF rate transition (15% in 2025 -> 17.5% in 2026)', () => {
    expect(getJcpTaxRate('2025-12-31')).toBe('0.15');
    expect(getJcpTaxRate('2026-01-01')).toBe('0.175');
    expect(getJcpTaxRate('2026-12-23')).toBe('0.175');
  });

  it('normalizes B3 fractional tickers cleanly and accepts alphanumeric root tickers like B3SA3', () => {
    expect(normalizeB3Ticker('  itsa4f ')).toBe('ITSA4');
    expect(normalizeB3Ticker('mxrf11')).toBe('MXRF11');
    expect(normalizeB3Ticker('wegE3F')).toBe('WEGE3');
    expect(normalizeB3Ticker('b3sa3f')).toBe('B3SA3');
    expect(B3TickerSchema.safeParse('B3SA3').success).toBe(true);
    expect(B3TickerSchema.safeParse('B3SA3F').success).toBe(true);
    expect(B3TickerSchema.safeParse('XPBR31').success).toBe(true);
    expect(B3TickerSchema.safeParse('STOC31').success).toBe(true);
    expect(B3TickerSchema.safeParse('12343').success).toBe(false);
  });

  it('rejects non-existent Gregorian dates and unsafe piggyBank/custodyPool IDs, and exposes v1.1c glossary terms', () => {
    expect(CivilDateSchema.safeParse('2026-02-31').success).toBe(false);
    expect(CivilDateSchema.safeParse('2025-02-29').success).toBe(false);
    expect(CivilDateSchema.safeParse('2024-02-29').success).toBe(true);

    expect(
      PiggyBankSchema.safeParse({
        id: 'pb_valid-1.0',
        name: 'Reserva',
        scope: 'PERSONAL_GOAL',
        category: 'EMERGENCY_BUFFER',
        allowTemporaryOverdraft: false,
        archived: false,
      }).success,
    ).toBe(true);

    expect(
      PiggyBankSchema.safeParse({
        id: 'bad id <script>',
        name: 'Reserva',
        scope: 'PERSONAL_GOAL',
        category: 'EMERGENCY_BUFFER',
        allowTemporaryOverdraft: false,
        archived: false,
      }).success,
    ).toBe(false);

    expect(
      CustodyPoolSchema.safeParse({
        id: 'pool\ninjection',
        name: 'Pool',
        allocatedYieldTotal: '0',
        status: 'ACTIVE',
      }).success,
    ).toBe(false);

    for (const key of [
      'cofrinhos',
      'custody_pool',
      'twr',
      'mwr_xirr',
      'retorno_real_ipca',
      'drip',
      'run_rate_renda_passiva',
    ] as const) {
      expect(GLOSSARY_TERMS[key].term.length).toBeGreaterThan(0);
    }
  });

  it('validates a complete BackupEnvelope v4 and rejects unknown fields', () => {
    const validEnvelope = {
      schemaVersion: 4,
      app: 'aportelab',
      exportedAt: '2026-12-23T21:30:00Z',
      checksumSha256: 'a'.repeat(64),
      payload: {
        portfolio: {
          id: 'portfolio-1',
          name: 'Carteira Demo',
          goalMode: 'percentage',
          toleranceBandPct: '3',
          currency: 'BRL',
          ownerDisplayName: 'Investidor Local',
          customFundingCategories: ['13º Salário'],
          uiPreferences: {
            goalsLayout: 'cards',
            walletLayout: 'table',
            homeGoalDisplay: 'both',
          },
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-12-23T21:30:00Z',
        },
        assets: [
          {
            id: 'asset-bank4',
            ticker: 'BANK4',
            tickerHistory: [],
            assetClass: 'STOCK',
            status: 'portfolio',
            valuationProfile: 'STOCK_DIVIDEND',
            valuationRule: {
              type: 'BAZIN',
              targetDyPct: '6',
              bazinBasis: 'AVG_5Y',
              proximityBandPct: '5',
            },
            targetWeightPct: '25',
            goalBasis: 'SHARES',
            targetShares: '100',
            targetDate: '2027-12-31',
          },
        ],
        cashLedger: [],
        contributionSessions: [],
        orders: [],
        corporateActions: [],
        dividends: [],
        challenge: {
          enabled: false,
          preset: '60_aportes',
          cycleNumber: 1,
          enforceFloorRule: true,
          cells: [],
        },
        customGoals: [
          {
            id: 'goal-1',
            title: 'Renda mensal alvo',
            type: 'MONTHLY_PASSIVE_INCOME',
            targetAmount: '500.00',
            targetDate: '2028-12-31',
          },
        ],
        piggyBanks: [],
        custodyPools: [],
        piggyBankEntries: [],
        monthlyPlanning: {
          enabled: false,
          defaultWithdrawalDay: 1,
          incomeSources: [],
          waterfalls: [],
          expenseRules: [],
          planTemplates: [],
          executions: [],
        },
        appliedPatches: [],
      },
    };

    const parsed = BackupEnvelopeSchema.safeParse(validEnvelope);
    expect(parsed.success).toBe(true);

    const withExtraKey = { ...validEnvelope, unexpectedField: true };
    expect(BackupEnvelopeSchema.safeParse(withExtraKey).success).toBe(false);
  });

  it('validates all 13 Action Patch operations and enforces the 100-op security limit', () => {
    const patchAll13 = {
      schemaVersion: 1,
      kind: 'aportelab.patch',
      patchId: '2026-12-23T21-30-00Z-all-13',
      createdAt: '2026-12-23T21:30:00Z',
      authorAgent: 'AporteLab Test Suite',
      summary: 'Validates all 13 closed Action Patch operations',
      operations: [
        {
          op: 'UPSERT_ASSET',
          ticker: 'BANK4',
          assetClass: 'STOCK',
          status: 'portfolio',
          valuationProfile: 'STOCK_DIVIDEND',
          valuationRule: { type: 'BAZIN', targetDyPct: '6' },
          targetWeightPct: '20',
        },
        {
          op: 'SET_ASSET_STATUS',
          ticker: 'BANK4',
          status: 'watchlist',
          forceIfHasPosition: false,
        },
        {
          op: 'ADD_CONTRIBUTION_SESSION',
          date: '2026-12-23',
          newCashInjected: '26.00',
          sourceLabel: 'Freela',
          orders: [
            {
              ticker: 'BANK4',
              side: 'BUY',
              qty: '2',
              unitPrice: '12.80',
              fees: '0.02',
              isEstimatedPrice: false,
              fundedBy: 'NEW_CASH',
            },
          ],
          challengeCellIds: [26],
        },
        {
          op: 'ADD_ORDER',
          ticker: 'BANK4',
          date: '2026-12-23',
          side: 'BUY',
          qty: '1',
          unitPrice: '12.80',
          fees: '0.01',
          isEstimatedPrice: false,
          fundedBy: 'NEW_CASH',
        },
        {
          op: 'UPDATE_ORDER',
          orderId: 'ord-1',
          unitPrice: '12.85',
          isEstimatedPrice: false,
        },
        {
          op: 'DELETE_ORDER',
          orderId: 'ord-1',
          reason: 'Duplicate entry',
        },
        {
          op: 'ADD_DIVIDEND',
          ticker: 'BANK4',
          payDate: '2026-12-23',
          type: 'JCP',
          grossAmount: '10.00',
          withholdingTax: '1.75',
          netAmount: '8.25',
          taxRate: '0.175',
        },
        {
          op: 'ADD_CASH_ENTRY',
          date: '2026-12-23',
          type: 'DEPOSIT',
          amount: '50.00',
        },
        {
          op: 'ADD_CORPORATE_ACTION',
          ticker: 'BANK4',
          date: '2026-12-23',
          type: 'BONUS',
          factor: '0.10',
          attributedUnitCost: '10.00',
        },
        {
          op: 'UPDATE_PORTFOLIO_GOALS',
          goalMode: 'fixed_cycle',
          cycleTargetAmount: '1830.00',
          toleranceBandPct: '3',
        },
        {
          op: 'CONFIGURE_CHALLENGE',
          enabled: true,
          preset: '60_aportes',
          cycleNumber: 1,
          enforceFloorRule: true,
        },
        {
          op: 'TOGGLE_CHALLENGE_CELL',
          cellId: 26,
          status: 'COMPLETED',
          actualAmount: '26.00',
          completedDate: '2026-12-23',
        },
        {
          op: 'SET_MANUAL_OVERRIDES',
          ticker: 'FIIP11',
          overrides: {
            vpReference: '9.80',
            vpReferenceDate: '2026-11-30',
            pvpCap: '1.02',
          },
        },
        {
          op: 'UPSERT_CUSTOM_GOAL',
          id: 'goal-patrimonio',
          title: 'Marco patrimonial',
          type: 'TOTAL_EQUITY',
          targetAmount: '100000.00',
          targetDate: '2030-12-31',
        },
        {
          op: 'DELETE_CUSTOM_GOAL',
          goalId: 'goal-patrimonio',
        },
      ],
    };

    const parsed = ActionPatchSchema.safeParse(patchAll13);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const typedPatch: ActionPatch = parsed.data;
      expect(typedPatch.operations).toHaveLength(15);
    }

    // Reject > 100 operations
    const tooManyOps = {
      ...patchAll13,
      operations: Array.from({ length: MAX_PATCH_OPERATIONS + 1 }, () => ({
        op: 'DELETE_ORDER',
        orderId: 'ord-x',
      })),
    };
    expect(ActionPatchSchema.safeParse(tooManyOps).success).toBe(false);

    // Reject negative vpReference or manualCeiling
    const negativeOverride = {
      ...patchAll13,
      operations: [
        {
          op: 'SET_MANUAL_OVERRIDES',
          ticker: 'FIIP11',
          overrides: {
            vpReference: '-5.00',
          },
        },
      ],
    };
    expect(ActionPatchSchema.safeParse(negativeOverride).success).toBe(false);
  });
});
