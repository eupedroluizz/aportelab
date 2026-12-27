'use client';

import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import {
  D,
  Decimal,
} from '@/lib/finance';
import type {
  CivilDate,
  MonthlyPlanningState,
  PlannedExpenseRule,
  PiggyBank,
} from '@/lib/domain/types';

interface MonthlyPlanningTabProps {
  enabled: boolean;
  piggyBanks: PiggyBank[];
  entries: { piggyBankId: string; date: CivilDate; type: string; amount: string }[];
  monthlyPlanning: MonthlyPlanningState;
  onToggleEnabled: (enabled: boolean) => void;
  today: CivilDate;
}

// Helper type for UI calculations
interface ProjectionPoint {
  yearMonth: string;
  totalInflows: Decimal;
  totalOutflows: Decimal;
  netFlow: Decimal;
  totalEndingBalance: Decimal;
}

// Audit issue types based on contracts.ts
type MonthlyAuditIssueCode = 'DISTRIBUTION_MISMATCH' | 'LEAD_TIME_VIOLATION' | 'PROJECTED_NEGATIVE_BALANCE' | 'ORIGIN_RESTRICTION_VIOLATION';

interface AuditIssue {
  code: MonthlyAuditIssueCode;
  severity: 'WARNING' | 'CRITICAL';
  yearMonth: string;
  piggyBankId?: string;
  ruleId?: string;
  shortfallAmount?: Decimal;
  message: string;
}

// Generate 12-month projection data
function buildProjection(
  piggyBanks: PiggyBank[],
  entries: { piggyBankId: string; date: string; type: string; amount: string }[],
  rules: PlannedExpenseRule[],
  asOfDate: CivilDate,
): ProjectionPoint[] {
  const projections: ProjectionPoint[] = [];
  
  const baseYear = parseInt(asOfDate.slice(0, 4), 10);
  const baseMonth = parseInt(asOfDate.slice(5, 7), 10);

  for (let i = 0; i < 12; i++) {
    const year = baseYear + Math.floor((baseMonth + i - 1) / 12);
    const month = ((baseMonth + i - 1) % 12) + 1;
    const monthStr = String(month).padStart(2, '0');
    const yyyymm = `${year}-${monthStr}`;
    
    let totalInflows = D(0);
    let totalOutflows = D(0);

    // Sum entries for this month
    const monthEntries = entries.filter(e => e.date.slice(0, 7) === yyyymm);
    
    for (const entry of monthEntries) {
      const amount = D(entry.amount);
      if (entry.type === 'DEPOSIT' || entry.type === 'WITHDRAWAL' || 
          entry.type === 'TRANSFER_IN' || entry.type === 'YIELD_CREDIT' || entry.type === 'REIMBURSEMENT') {
        totalInflows = totalInflows.plus(amount);
      } else if (entry.type === 'TRANSFER_OUT') {
        totalOutflows = totalOutflows.plus(amount);
      }
    }

    // Add rules that affect this month (simplified)
    for (const rule of rules) {
      if (!rule.active) continue;
      // Check if rule is active this month
      if (!rule.activeMonthsOfYear || rule.activeMonthsOfYear.includes(month)) {
        totalOutflows = totalOutflows.plus(D(rule.amount));
      }
    }

    const totalEndingBalance = totalInflows.minus(totalOutflows);

    projections.push({
      yearMonth: yyyymm,
      totalInflows,
      totalOutflows,
      netFlow: totalInflows.minus(totalOutflows),
      totalEndingBalance,
    });
  }

  return projections;
}

// Compute audit issues
function computeAuditIssues(
  projection: ProjectionPoint[],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _entries: { piggyBankId: string; date: string; type: string; amount: string }[],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _rules: PlannedExpenseRule[],
): AuditIssue[] {
  const issues: AuditIssue[] = [];

  // Check for projected negative balances
  const lastProjection = projection[projection.length - 1];
  if (lastProjection) {
    if (lastProjection.totalEndingBalance.lt(0)) {
      issues.push({
        code: 'PROJECTED_NEGATIVE_BALANCE',
        severity: 'CRITICAL',
        yearMonth: lastProjection.yearMonth,
        message: `Saldo projetado negativo em ${lastProjection.yearMonth.replace('-', '/')}.`,
      });
    }
  }

  return issues;
}

// Compute monthly savings from planned vs actual
function computeMonthlyChecklist(
  currentYearMonth: string,
  rules: PlannedExpenseRule[],
): { ruleId: string; name: string; piggyBankId: string; planned: Decimal; actual: Decimal; savings: Decimal; completed: boolean }[] {
  const activeRules = rules.filter(r => 
    r.active && 
    (r.activeMonthsOfYear ? r.activeMonthsOfYear.includes(parseInt(currentYearMonth.split('-')[1] ?? '1', 10)) : true)
  );

  return activeRules.map(rule => {
    const planned = D(rule.amount);
    const actual = D(0); // Would be computed from actual expenses
    const savings = planned.minus(actual);

    return {
      ruleId: rule.id,
      name: rule.name,
      piggyBankId: rule.piggyBankId,
      planned,
      actual,
      savings,
      completed: savings.lte(0),
    };
  });
}

export function MonthlyPlanningTab({ 
  enabled, 
  piggyBanks, 
  entries, 
  monthlyPlanning, 
  onToggleEnabled,
  today,
}: MonthlyPlanningTabProps) {
  // Calculate projection for 12 months
  const projection = React.useMemo(() => {
    if (!enabled) return [];
    return buildProjection(
      piggyBanks,
      entries,
      monthlyPlanning.expenseRules,
      today,
    );
  }, [enabled, piggyBanks, entries, monthlyPlanning, today]);

  // Calculate audit issues
  const auditIssues = React.useMemo(() => {
    if (!enabled) return [];
    return computeAuditIssues(projection, entries, monthlyPlanning.expenseRules);
  }, [enabled, projection, entries, monthlyPlanning.expenseRules]);

  // Get shield status (simplified: no negative balances projected)
  const isShielded = !auditIssues.some(i => i.code === 'PROJECTED_NEGATIVE_BALANCE');

  // Compute current month's checklist
  const currentYearMonth = today.slice(0, 7);
  const monthlyChecklist = React.useMemo(() => {
    if (!enabled) return [];
    return computeMonthlyChecklist(currentYearMonth, monthlyPlanning.expenseRules);
  }, [enabled, monthlyPlanning, currentYearMonth]);

  if (!enabled) {
    return (
      <div data-testid="monthly-planning-tab" className="space-y-4">
        <section className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm">
          <h3 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-2">
            Planejamento Mensal &amp; Cascata
            <GlossaryHelp termKey="cofrinhos" />
          </h3>
          <p className="text-xs text-muted-foreground mb-3">
            Controle receitas, distribua via cascata (waterfall) e planeje saques mensais.
          </p>
          <Button
            type="button"
            data-testid="enable-monthly-planning-cta"
            onClick={() => onToggleEnabled(true)}
          >
            Ativar Planejamento Mensal &amp; Cascata
          </Button>
        </section>
      </div>
    );
  }

  return (
    <div data-testid="monthly-planning-tab" className="space-y-4">
      <Tabs
        defaultValue="projection"
        className="w-full space-y-4"
        data-testid="monthly-planning-tabs"
      >
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="projection" data-testid="tab-monthly-projection">Projeção 12m</TabsTrigger>
          <TabsTrigger value="checklist" data-testid="tab-monthly-checklist">Checklist</TabsTrigger>
          <TabsTrigger value="rules" data-testid="tab-monthly-rules">Regras</TabsTrigger>
        </TabsList>

        {/* Projection Tab */}
        <TabsContent value="projection" data-testid="tab-monthly-projection-content">
          <section className="space-y-4">
            {/* Audit Badge */}
            <div className="flex items-center gap-2">
              {isShielded ? (
                <Badge variant="positive" aria-label="✓ Blindagem ativa">
                  <span className="mr-1">✓</span> Blindagem ativa
                </Badge>
              ) : (
                <Badge variant="warning" aria-label="⚠ Falta cobertura antecipada">
                  <span className="mr-1">⚠</span> Falta cobertura antecipada
                </Badge>
              )}
            </div>

            {/* 12-Month Projection Table */}
            <div className="rounded-xl border border-border-subtle bg-surface overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th scope="col" className="py-1.5 pr-3 font-medium">Mês</th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">Entradas</th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">Saídas</th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">Saldo Projetado</th>
                  </tr>
                </thead>
                <tbody>
                  {projection.map(p => (
                    <tr key={p.yearMonth} className="border-b border-border/50 last:border-b-0">
                      <td className="py-1.5 pr-3 font-mono">{p.yearMonth.replace('-', '/')}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        <MoneyValue value={p.totalInflows.toFixed()} kind="currency" />
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        <MoneyValue value={p.totalOutflows.toFixed()} kind="currency" />
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">
                        <MoneyValue 
                          value={p.totalEndingBalance.toFixed()} 
                          kind="currency"
                          className={p.totalEndingBalance.lt(0) ? 'text-negative' : undefined}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </TabsContent>

        {/* Checklist Tab */}
        <TabsContent value="checklist" data-testid="tab-monthly-checklist-content">
          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-foreground">
              Checklist do Mês Atual ({currentYearMonth.replace('-', '/')})
            </h3>
            
            <div className="rounded-xl border border-border-subtle bg-surface p-4">
              {monthlyChecklist.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nenhuma regra de despesa ativa para este mês.
                </p>
              ) : (
                <div className="space-y-3">
                  {monthlyChecklist.map(item => (
                    <div
                      key={item.ruleId}
                      className="rounded-lg border border-border p-3"
                      data-testid={`expense-rule-${item.ruleId}`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <h4 className="text-sm font-medium">{item.name}</h4>
                          <p className="text-xs text-muted-foreground">
                            Meta: <MoneyValue value={item.planned.toFixed()} kind="currency" />
                          </p>
                        </div>
                        <div className="text-right">
                          <MoneyValue 
                            value={item.savings.toFixed()} 
                            kind="currency"
                            className={item.savings.gt(0) ? 'text-positive' : 'text-muted-foreground'}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </TabsContent>

        {/* Rules Tab */}
        <TabsContent value="rules" data-testid="tab-monthly-rules-content">
          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-foreground">Regras de Despesa Planejada</h3>
            
            {monthlyPlanning.expenseRules.filter(r => r.active).map(rule => (
              <div
                key={rule.id}
                className="rounded-lg border border-border p-3"
                data-testid={`expense-rule-item-${rule.id}`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="text-sm font-medium">{rule.name}</h4>
                    <p className="text-xs text-muted-foreground">
                      <MoneyValue value={rule.amount} kind="currency" />
                      {rule.dueDayOfMonth ? ` • Dia ${rule.dueDayOfMonth}` : ''}
                    </p>
                  </div>
                </div>
              </div>
            ))}

            {monthlyPlanning.expenseRules.filter(r => r.active).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhuma regra de despesa ativa. Crie regras em cada cofrinho para planejar saques.
              </p>
            ) : null}
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}