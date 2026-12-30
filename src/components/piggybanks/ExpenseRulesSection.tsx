'use client';

import * as React from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { ZenInput } from '@/components/shared/ZenInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { D, ZERO, roundMoney } from '@/lib/finance/decimal';
import type { PlannedExpenseRule, PiggyBank, PortfolioState } from '@/lib/domain/types';
import {
  MONTH_SHORT_LABELS,
  formatActiveMonthsSummary,
  makeId,
} from './monthly-planning-helpers';

interface ExpenseRulesSectionProps {
  expenseRules: PlannedExpenseRule[];
  activeBanks: PiggyBank[];
  piggyBankNameById: Map<string, string>;
  onUpdateState: (
    updater: (current: PortfolioState) => PortfolioState,
  ) => Promise<void>;
}

export function ExpenseRulesSection({
  expenseRules,
  activeBanks,
  piggyBankNameById,
  onUpdateState,
}: ExpenseRulesSectionProps) {
  const [editingRuleId, setEditingRuleId] = React.useState<string | null>(null);
  const [ruleName, setRuleName] = React.useState('');
  const [ruleAmount, setRuleAmount] = React.useState('');
  const [ruleBankId, setRuleBankId] = React.useState<string>(
    () => activeBanks[0]?.id ?? '',
  );
  const [ruleLeadTime, setRuleLeadTime] = React.useState('1');
  const [ruleActiveMonths, setRuleActiveMonths] = React.useState<number[]>([]);

  // --- ExpenseRule CRUD handlers ---
  const resetRuleForm = () => {
    setEditingRuleId(null);
    setRuleName('');
    setRuleAmount('');
    setRuleBankId(activeBanks[0]?.id ?? '');
    setRuleLeadTime('1');
    setRuleActiveMonths([]);
  };

  const startEditRule = (rule: PlannedExpenseRule) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setRuleAmount(rule.amount);
    setRuleBankId(rule.piggyBankId);
    setRuleLeadTime(String(rule.leadTimeMonths));
    setRuleActiveMonths(rule.activeMonthsOfYear ? [...rule.activeMonthsOfYear] : []);
  };

  const toggleRuleMonth = (monthNumber: number) => {
    setRuleActiveMonths((prev) =>
      prev.includes(monthNumber)
        ? prev.filter((m) => m !== monthNumber)
        : [...prev, monthNumber].sort((a, b) => a - b),
    );
  };

  const handleSaveExpenseRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = ruleName.trim();
    const normalized = ruleAmount.replace(',', '.').trim();
    if (!name || !ruleBankId || !/^\d+(?:\.\d{1,2})?$/.test(normalized) || D(normalized).lte(ZERO)) {
      toast.error('Preencha nome, cofrinho e valor positivo da regra.');
      return;
    }
    const lead = Math.max(0, Math.min(24, Number.parseInt(ruleLeadTime, 10) || 0));
    const sortedMonths = [...ruleActiveMonths].sort((a, b) => a - b);
    const hasCustomMonths = sortedMonths.length > 0 && sortedMonths.length < 12;

    const targetId = editingRuleId ?? makeId('rule');

    await onUpdateState((current) => {
      const existing = current.monthlyPlanning.expenseRules.find(
        (item) => item.id === targetId,
      );
      const rule: PlannedExpenseRule = {
        ...(existing ?? {}),
        id: targetId,
        name,
        piggyBankId: ruleBankId,
        amount: roundMoney(D(normalized)),
        leadTimeMonths: lead,
        active: existing ? existing.active : true,
      };
      if (hasCustomMonths) {
        rule.activeMonthsOfYear = sortedMonths;
      } else {
        delete rule.activeMonthsOfYear;
      }
      return {
        ...current,
        monthlyPlanning: {
          ...current.monthlyPlanning,
          expenseRules: existing
            ? current.monthlyPlanning.expenseRules.map((item) =>
                item.id === targetId ? rule : item,
              )
            : [...current.monthlyPlanning.expenseRules, rule],
        },
      };
    });

    const wasEditing = Boolean(editingRuleId);
    resetRuleForm();
    toast.success(wasEditing ? 'Regra mensal atualizada.' : 'Regra mensal adicionada.');
  };
  return (
    <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-foreground">
        Regras Sazonais &amp; Compromissos
      </h3>
      <ul className="space-y-1.5 text-xs">
        {expenseRules.map((rule) => (
          <li
            key={rule.id}
            className="flex items-start justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
          >
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium text-foreground">
                {rule.name}{' '}
                <span className="font-normal text-muted-foreground">
                  · <MoneyValue value={rule.amount} kind="currency" />
                </span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                Cofrinho: <strong>{piggyBankNameById.get(rule.piggyBankId) ?? rule.piggyBankId}</strong> ·
                Antecedência: {rule.leadTimeMonths}m ·{' '}
                {formatActiveMonthsSummary(rule.activeMonthsOfYear)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                data-testid={`edit-rule-${rule.id}`}
                aria-label={`Editar regra ${rule.name}`}
                onClick={() => startEditRule(rule)}
              >
                <Pencil aria-hidden="true" className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7 text-muted-foreground hover:text-negative"
                aria-label={`Remover regra ${rule.name}`}
                onClick={() => {
                  void onUpdateState((current) => ({
                    ...current,
                    monthlyPlanning: {
                      ...current.monthlyPlanning,
                      expenseRules: current.monthlyPlanning.expenseRules.filter(
                        (item) => item.id !== rule.id,
                      ),
                    },
                  }));
                }}
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => void handleSaveExpenseRule(e)} className="space-y-2.5 pt-1">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="rule-name-input" className="text-xs">
              Nome do compromisso
            </Label>
            <Input
              id="rule-name-input"
              placeholder="Ex.: Seguro anual"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rule-bank-select" className="text-xs">
              Cofrinho vinculado
            </Label>
            <select
              id="rule-bank-select"
              value={ruleBankId}
              onChange={(e) => setRuleBankId(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              {activeBanks.map((pb) => (
                <option key={pb.id} value={pb.id}>
                  {pb.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="rule-amount-input" className="text-xs">
              Valor (R$)
            </Label>
            <ZenInput
              sensitive
              id="rule-amount-input"
              placeholder="Ex.: 1200.00"
              value={ruleAmount}
              onChange={(e) => setRuleAmount(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rule-lead-time-input" className="text-xs">
              Antecedência (meses)
            </Label>
            <Input
              id="rule-lead-time-input"
              type="number"
              min={0}
              max={24}
              value={ruleLeadTime}
              onChange={(e) => setRuleLeadTime(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Meses ativos</Label>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              data-testid="rule-months-all"
              onClick={() => setRuleActiveMonths([])}
              aria-pressed={ruleActiveMonths.length === 0}
              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                ruleActiveMonths.length === 0
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              Todos os meses
            </button>
            {MONTH_SHORT_LABELS.map((label, idx) => {
              const monthNum = idx + 1;
              const active = ruleActiveMonths.includes(monthNum);
              return (
                <button
                  key={label}
                  type="button"
                  data-testid={`rule-month-${monthNum}`}
                  aria-pressed={active}
                  onClick={() => toggleRuleMonth(monthNum)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" variant="outline" data-testid="save-rule-btn">
            {editingRuleId ? (
              'Salvar regra'
            ) : (
              <>
                <Plus aria-hidden="true" className="size-3.5" />
                Adicionar
              </>
            )}
          </Button>
          {editingRuleId ? (
            <Button type="button" size="sm" variant="ghost" onClick={resetRuleForm}>
              Cancelar
            </Button>
          ) : null}
        </div>
      </form>
    </section>
  );
}
