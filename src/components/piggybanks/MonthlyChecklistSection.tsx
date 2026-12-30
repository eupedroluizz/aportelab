'use client';

import * as React from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ListChecks } from 'lucide-react';
import { toast } from 'sonner';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { ZenInput } from '@/components/shared/ZenInput';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type {
  CivilDate,
  MonthlyExecutionRecord,
  PiggyBank,
  PlannedExpenseRule,
  PortfolioState,
} from '@/lib/domain/types';
import { D, ZERO, roundMoney } from '@/lib/finance/decimal';
import {
  addMonths,
  buildChecklistExpenseEffect,
  formatYearMonth,
  getEffectiveRuleAmount,
  isRuleActiveInYearMonth,
} from './monthly-planning-helpers';

interface MonthlyChecklistSectionProps {
  expenseRules: PlannedExpenseRule[];
  executions: MonthlyExecutionRecord[];
  piggyBanks: PiggyBank[];
  piggyBankNameById: Map<string, string>;
  activeBanks: PiggyBank[];
  today: CivilDate;
  initialYearMonth: string;
  onUpdateState: (
    updater: (current: PortfolioState) => PortfolioState,
  ) => Promise<void>;
}

export function MonthlyChecklistSection({
  expenseRules,
  executions,
  piggyBanks,
  piggyBankNameById,
  activeBanks,
  today,
  initialYearMonth,
  onUpdateState,
}: MonthlyChecklistSectionProps) {
  const [checklistYearMonth, setChecklistYearMonth] = React.useState(initialYearMonth);
  // Checklist actual amount inputs
  const [actualInputs, setActualInputs] = React.useState<Record<string, string>>({});
  const [redirectBankByRule, setRedirectBankByRule] = React.useState<Record<string, string>>({});

  const checklistView = React.useMemo(() => {
    const executionsForMonth = executions.filter(
      (ex) => ex.kind === 'EXPENSE_CHECKLIST' && ex.yearMonth === checklistYearMonth,
    );
    const items = expenseRules
      .filter((rule) => isRuleActiveInYearMonth(rule, checklistYearMonth))
      .map((rule) => {
        const plannedAmount = getEffectiveRuleAmount(rule, checklistYearMonth);
        const exec = executionsForMonth.find((ex) => ex.ruleId === rule.id);
        return {
          ruleId: rule.id,
          name: rule.name,
          piggyBankId: rule.piggyBankId,
          plannedAmount,
          actualAmount: exec?.actualAmount ?? null,
          savingsAmount: exec?.savingsAmount ?? null,
          completed: Boolean(exec),
        };
      });

    let totalPlanned = ZERO;
    let totalSavings = ZERO;
    for (const item of items) {
      totalPlanned = totalPlanned.plus(D(item.plannedAmount));
      if (item.savingsAmount) totalSavings = totalSavings.plus(D(item.savingsAmount));
    }

    return {
      yearMonth: checklistYearMonth,
      items,
      totalPlannedWithdrawals: roundMoney(totalPlanned),
      totalSavings: roundMoney(totalSavings),
    };
  }, [checklistYearMonth, executions, expenseRules]);

  const handleRecordChecklistExpense = async (
    ruleId: string,
    ruleName: string,
    piggyBankId: string,
    plannedAmount: string,
  ) => {
    const effect = buildChecklistExpenseEffect({
      ruleId,
      ruleName,
      piggyBankId,
      plannedAmount,
      actualAmount: actualInputs[ruleId] ?? plannedAmount,
      redirectBankId: redirectBankByRule[ruleId] || undefined,
      piggyBanks,
      today,
      yearMonth: checklistYearMonth,
    });
    if (!effect.ok) {
      toast.error('Informe um valor válido.');
      return;
    }

    await onUpdateState((current) => ({
      ...current,
      cashLedger: [...current.cashLedger, ...effect.cashEntries],
      piggyBankEntries: [...current.piggyBankEntries, ...effect.piggyEntries],
      monthlyPlanning: {
        ...current.monthlyPlanning,
        executions: [...current.monthlyPlanning.executions, effect.execution],
      },
    }));

    toast.success(`Compromisso "${ruleName}" registrado no checklist.`);
  };

  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <ListChecks aria-hidden="true" className="size-4 text-primary" />
            Checklist de Compromissos
          </h3>
          <div className="flex items-center gap-1 rounded-md border border-border bg-background px-1 py-0.5">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              data-testid="month-nav-prev"
              aria-label="Mês anterior"
              onClick={() => setChecklistYearMonth((prev) => addMonths(prev, -1))}
              className="size-7"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
            </Button>
            <span
              data-testid="checklist-current-month"
              className="min-w-[68px] text-center font-mono text-xs font-semibold text-foreground"
            >
              {formatYearMonth(checklistView.yearMonth)}
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              data-testid="month-nav-next"
              aria-label="Próximo mês"
              onClick={() => setChecklistYearMonth((prev) => addMonths(prev, 1))}
              className="size-7"
            >
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>
            Previsto:{' '}
            <strong className="text-foreground">
              <MoneyValue value={checklistView.totalPlannedWithdrawals} kind="currency" />
            </strong>
          </span>
          <span>
            Economia:{' '}
            <strong className="text-positive">
              <MoneyValue value={checklistView.totalSavings} kind="currency" />
            </strong>
          </span>
        </div>
      </div>

      {checklistView.items.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Nenhum compromisso previsto para {formatYearMonth(checklistView.yearMonth)}.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {checklistView.items.map((item) => (
            <li
              key={item.ruleId}
              className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-0.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-foreground">{item.name}</span>
                  {item.completed ? (
                    <Badge variant="positive">
                      <CheckCircle2 aria-hidden="true" className="size-3" />
                      Registrado
                    </Badge>
                  ) : null}
                </div>
                <p className="text-muted-foreground">
                  Cofrinho: {piggyBankNameById.get(item.piggyBankId) ?? item.piggyBankId} ·
                  Previsto: <MoneyValue value={item.plannedAmount} kind="currency" />
                  {item.actualAmount !== null ? (
                    <>
                      {' '}
                      · Real: <MoneyValue value={item.actualAmount} kind="currency" />
                    </>
                  ) : null}
                </p>
              </div>

              {!item.completed ? (
                <div className="flex flex-wrap items-center gap-2">
                  <ZenInput
                    sensitive
                    aria-label={`Valor real de ${item.name}`}
                    data-testid={`checklist-amount-input-${item.ruleId}`}
                    type="text"
                    inputMode="decimal"
                    className="h-8 w-28 text-xs"
                    value={actualInputs[item.ruleId] ?? item.plannedAmount}
                    onChange={(e) =>
                      setActualInputs((prev) => ({ ...prev, [item.ruleId]: e.target.value }))
                    }
                  />
                  <select
                    aria-label={`Redirecionar economia de ${item.name}`}
                    value={redirectBankByRule[item.ruleId] ?? ''}
                    onChange={(e) =>
                      setRedirectBankByRule((prev) => ({
                        ...prev,
                        [item.ruleId]: e.target.value,
                      }))
                    }
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    <option value="">Manter economia</option>
                    {activeBanks
                      .filter((pb) => pb.id !== item.piggyBankId)
                      .map((pb) => (
                        <option key={pb.id} value={pb.id}>
                          Sobras → {pb.name}
                        </option>
                      ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void handleRecordChecklistExpense(
                        item.ruleId,
                        item.name,
                        item.piggyBankId,
                        item.plannedAmount,
                      );
                    }}
                  >
                    Confirmar
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
