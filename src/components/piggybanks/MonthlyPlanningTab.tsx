'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { ZenInput } from '@/components/shared/ZenInput';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

import { Label } from '@/components/ui/label';
import { useZenMode } from '@/hooks/useZenMode';
import {

  type CivilDate,


  type PortfolioState,
} from '@/lib/domain/types';
import { D, ZERO, roundMoney } from '@/lib/finance/decimal';
import {
  auditMonthlyPlan,
  computeWaterfallAllocation,
} from '@/lib/finance/monthly-planner';
import type { MonthlyAuditIssueCode } from '@/lib/finance/contracts';
import { WaterfallsSection } from './WaterfallsSection';
import { MonthlyChecklistSection } from './MonthlyChecklistSection';
import { IncomeSourcesSection } from './IncomeSourcesSection';
import { ExpenseRulesSection } from './ExpenseRulesSection';
import { planWaterfallDistribution } from './monthly-planning-helpers';

export interface MonthlyPlanningTabProps {
  state: PortfolioState;
  today: CivilDate;
  canUndo: boolean;
  onUndo: () => Promise<void>;
  onUpdateState: (updater: (current: PortfolioState) => PortfolioState) => Promise<void>;
}

const AUDIT_LABELS: Record<MonthlyAuditIssueCode, string> = {
  LEAD_TIME_VIOLATION: 'Falta cobertura antecipada',
  DISTRIBUTION_MISMATCH: 'Divergência na distribuição',
  PROJECTED_NEGATIVE_BALANCE: 'Saldo projetado negativo',
  ORIGIN_RESTRICTION_VIOLATION: 'Restrição de origem violada',
};

const DEFAULT_VISIBLE_ALERTS = 8;

function formatYearMonth(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  return `${parts[1]}/${parts[0]}`;
}

export function MonthlyPlanningTab({
  state,
  today,
  canUndo,
  onUndo,
  onUpdateState,
}: MonthlyPlanningTabProps) {
  const { zenMode } = useZenMode();
  const mp = state.monthlyPlanning;

  const activeBanks = React.useMemo(
    () => state.piggyBanks.filter((pb) => !pb.archived),
    [state.piggyBanks],
  );

  const piggyBankNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const pb of state.piggyBanks) {
      map.set(pb.id, pb.name);
    }
    return map;
  }, [state.piggyBanks]);

  const evaluation = React.useMemo(
    () => auditMonthlyPlan(state, today, 12),
    [state, today],
  );

  // Alerts expand/collapse
  const [showAllAlerts, setShowAllAlerts] = React.useState(false);
  const totalAlerts = evaluation.issues.length;
  const visibleIssues = showAllAlerts
    ? evaluation.issues
    : evaluation.issues.slice(0, DEFAULT_VISIBLE_ALERTS);

  // Distribution / Waterfall execution panel state
  const [distOpen, setDistOpen] = React.useState(false);
  const [selectedWaterfallId, setSelectedWaterfallId] = React.useState<string>(
    () => mp.waterfalls.find((w) => w.active)?.id ?? mp.waterfalls[0]?.id ?? '',
  );
  const [receivedInput, setReceivedInput] = React.useState<string>(() => {
    const firstWf = mp.waterfalls.find((w) => w.active) ?? mp.waterfalls[0];
    const linkedSrc = mp.incomeSources.find((s) => s.id === firstWf?.incomeSourceId);
    return linkedSrc?.expectedAmount ?? '1000.00';
  });

  const selectedWaterfall = React.useMemo(
    () => mp.waterfalls.find((w) => w.id === selectedWaterfallId) ?? mp.waterfalls[0] ?? null,
    [mp.waterfalls, selectedWaterfallId],
  );

  const parsedReceived = React.useMemo(() => {
    const normalized = receivedInput.replace(',', '.').trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
    const dec = D(normalized);
    return dec.gt(ZERO) ? roundMoney(dec) : null;
  }, [receivedInput]);

  const waterfallPreview = React.useMemo(() => {
    if (!selectedWaterfall || !parsedReceived) return null;
    return computeWaterfallAllocation(selectedWaterfall, parsedReceived);
  }, [selectedWaterfall, parsedReceived]);

  // --- Distribution handler ---
  const handleConfirmDistribution = async () => {
    if (!selectedWaterfall || !waterfallPreview || !parsedReceived) return;

    const plan = planWaterfallDistribution({
      waterfall: selectedWaterfall,
      preview: waterfallPreview,
      received: parsedReceived,
      piggyBanks: state.piggyBanks,
      today,
      yearMonth: evaluation.currentYearMonth,
    });
    if (!plan.ok) {
      if (plan.toast === 'error') {
        toast.error(plan.message);
      } else {
        toast.info(plan.message);
      }
      return;
    }

    await onUpdateState((current) => ({
      ...current,
      cashLedger: [...current.cashLedger, ...plan.cashEntries],
      piggyBankEntries: [...current.piggyBankEntries, ...plan.piggyEntries],
      monthlyPlanning: {
        ...current.monthlyPlanning,
        executions: [...current.monthlyPlanning.executions, plan.execution],
      },
    }));

    setDistOpen(false);
    toast.success(
      zenMode
        ? `Distribuição aplicada em ${plan.generatedEntryIds.length} cofrinho(s).`
        : `Distribuição "${selectedWaterfall.name}" aplicada (${plan.generatedEntryIds.length} lançamento(s)).`,
      {
        action: {
          label: 'Desfazer',
          onClick: () => {
            void onUndo();
          },
        },
      },
    );
  };

  return (
    <div data-testid="monthly-planning-tab" className="min-w-0 space-y-6">
      {/* Header & Action Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Painel de Planejamento Mensal ({formatYearMonth(evaluation.currentYearMonth)})
            </h2>
            {evaluation.isShielded ? (
              <Badge variant="positive" data-testid="monthly-shield-badge">
                <ShieldCheck aria-hidden="true" className="size-3.5" />
                ✓ Blindagem ativa
              </Badge>
            ) : (
              <Badge variant="warning" data-testid="monthly-shield-badge">
                <AlertTriangle aria-hidden="true" className="size-3.5" />
                {totalAlerts} alerta(s) de blindagem
              </Badge>
            )}
            <GlossaryHelp termKey="blindagem_antecedencia" />
          </div>
          <p className="text-xs text-muted-foreground">
            Distribua receitas por cascata de prioridades e acompanhe a cobertura antecipada dos seus
            compromissos para os próximos 12 meses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canUndo ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="monthly-undo-btn"
              onClick={() => {
                void onUndo();
              }}
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              Desfazer
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            data-testid="execute-monthly-distribution-btn"
            disabled={mp.waterfalls.length === 0}
            onClick={() => setDistOpen((prev) => !prev)}
          >
            <Sparkles aria-hidden="true" className="size-3.5" />
            Recebi receita — Distribuir
          </Button>
        </div>
      </section>

      {/* Waterfall Execution Panel */}
      {distOpen && selectedWaterfall ? (
        <section
          data-testid="waterfall-execution-panel"
          className="space-y-4 rounded-xl border border-primary/40 bg-surface p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Wallet aria-hidden="true" className="size-4 text-primary" />
              Executar Cascata de Prioridades
              <GlossaryHelp termKey="cascata_prioridade" />
            </h3>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setDistOpen(false)}
            >
              Fechar
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="wf-select">Cascata</Label>
              <select
                id="wf-select"
                value={selectedWaterfall.id}
                onChange={(e) => setSelectedWaterfallId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {mp.waterfalls.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    {wf.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="wf-amount">Valor recebido (R$)</Label>
              <ZenInput
                sensitive
                id="wf-amount"
                data-testid="waterfall-amount-input"
                type="text"
                inputMode="decimal"
                value={receivedInput}
                onChange={(e) => setReceivedInput(e.target.value)}
                placeholder="Ex.: 2500.00"
              />
            </div>
          </div>

          {waterfallPreview ? (
            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-xs font-semibold text-foreground">
                Prévia da distribuição (ordem de prioridade):
              </p>
              <ul className="space-y-1.5 text-xs">
                {waterfallPreview.steps.map((step) => (
                  <li
                    key={step.stepId}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="text-foreground">
                      <span className="font-mono text-muted-foreground">#{step.priority}</span>{' '}
                      {step.label}{' '}
                      <ArrowRight aria-hidden="true" className="inline size-3 text-muted-foreground" />{' '}
                      <strong>
                        {piggyBankNameById.get(step.targetPiggyBankId) ?? step.targetPiggyBankId}
                      </strong>
                    </span>
                    <span className="font-semibold text-positive">
                      <MoneyValue value={step.allocatedAmount} kind="currency" />
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  size="sm"
                  data-testid="confirm-monthly-distribution-btn"
                  onClick={() => {
                    void handleConfirmDistribution();
                  }}
                >
                  Confirmar distribuição
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Audit Issues */}
      {totalAlerts > 0 ? (
        <section
          aria-label="Alertas de auditoria de blindagem"
          data-testid="monthly-shield-alerts"
          className="space-y-2 rounded-xl border border-warning/40 bg-warning-bg p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-warning">
              <AlertTriangle aria-hidden="true" className="size-4" />
              Diagnóstico de Blindagem ({totalAlerts})
            </h3>
            {totalAlerts > DEFAULT_VISIBLE_ALERTS ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-testid="toggle-all-shield-alerts-btn"
                onClick={() => setShowAllAlerts((prev) => !prev)}
                className="h-7 text-xs text-warning hover:text-warning"
              >
                {showAllAlerts ? 'Mostrar menos' : `Ver todos os alertas (${totalAlerts})`}
              </Button>
            ) : null}
          </div>
          <ul className="space-y-1.5 text-xs text-warning">
            {visibleIssues.map((issue, idx) => (
              <li
                key={`${issue.code}-${issue.yearMonth}-${idx}`}
                className="flex flex-wrap items-center gap-2"
              >
                <Badge variant="warning">⚠ {AUDIT_LABELS[issue.code]}</Badge>
                <span className="font-mono">{formatYearMonth(issue.yearMonth)}</span>
                <span>
                  {zenMode
                    ? issue.message.replace(/\(\s*\d[\d.,]*\s*\)/g, '(•••••)')
                    : issue.message}
                </span>
                {issue.shortfallAmount ? (
                  <span className="font-semibold">
                    (Déficit: <MoneyValue value={issue.shortfallAmount} kind="currency" />)
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Cascatas de Prioridade (CRUD inline) */}
      <WaterfallsSection
        waterfalls={mp.waterfalls}
        incomeSources={mp.incomeSources}
        activeBanks={activeBanks}
        piggyBankNameById={piggyBankNameById}
        onUpdateState={onUpdateState}
        selectedWaterfallId={selectedWaterfallId}
        setSelectedWaterfallId={setSelectedWaterfallId}
      />

      {/* Checklist do Mês Navegável */}
      <MonthlyChecklistSection
        expenseRules={mp.expenseRules}
        executions={mp.executions}
        piggyBanks={state.piggyBanks}
        piggyBankNameById={piggyBankNameById}
        activeBanks={activeBanks}
        today={today}
        initialYearMonth={evaluation.currentYearMonth}
        onUpdateState={onUpdateState}
      />

      {/* Projeção 12 Meses */}
      <section className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <CalendarClock aria-hidden="true" className="size-4 text-primary" />
          Projeção de 12 Meses (Saldo Consolidado dos Cofrinhos)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Mês</th>
                <th className="py-2 pr-3 text-right font-medium">Entradas Previstas</th>
                <th className="py-2 pr-3 text-right font-medium">Saídas Previstas</th>
                <th className="py-2 pr-3 text-right font-medium">Fluxo Líquido</th>
                <th className="py-2 text-right font-medium">Saldo Final Projetado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {evaluation.projection.map((point) => (
                <tr key={point.yearMonth}>
                  <td className="py-2 pr-3 font-mono text-foreground">
                    {formatYearMonth(point.yearMonth)}
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <MoneyValue value={point.totalInflows} kind="currency" />
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <MoneyValue value={point.totalOutflows} kind="currency" />
                  </td>
                  <td className="py-2 pr-3 text-right">
                    <MoneyValue value={point.netFlow} kind="currency" showSign />
                  </td>
                  <td className="py-2 text-right font-semibold">
                    <MoneyValue value={point.totalEndingBalance} kind="currency" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Gestão de Fontes & Regras */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Fontes de Receita */}
      <IncomeSourcesSection
        incomeSources={mp.incomeSources}
        onUpdateState={onUpdateState}
      />

        {/* Regras Sazonais & Compromissos */}
        <ExpenseRulesSection
          expenseRules={mp.expenseRules}
          activeBanks={activeBanks}
          piggyBankNameById={piggyBankNameById}
          onUpdateState={onUpdateState}
        />
      </div>
    </div>
  );
}
