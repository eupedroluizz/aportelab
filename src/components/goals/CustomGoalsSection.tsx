'use client';

import * as React from 'react';
import {
  CalendarClock,
  Pencil,
  Plus,
  Save,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import type {
  GoalDeadlineMetrics,
  GoalPaceStatus,
  PortfolioEvaluation,
} from '@/lib/finance/contracts';
import {
  asCivilDate,
  asDecimalString,
  type AssetClass,
  type CustomGoal,
  type CustomGoalType,
  type PortfolioState,
} from '@/lib/domain/types';
import { isValidCivilDate } from '@/lib/finance/decimal';
import { cn } from '@/lib/utils';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import { useZenMode } from '@/hooks/useZenMode';
import {
  ASSET_CLASS_LABELS,
  isValidPositiveDecimal,
  normalizeDecimalInput,
} from '@/components/market/market-utils';

const selectClass =
  'h-9 w-full self-center rounded-md border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

const GOAL_TYPE_LABELS: Record<CustomGoalType, string> = {
  TOTAL_EQUITY: 'Patrimônio total',
  CLASS_EQUITY: 'Patrimônio por classe',
  MONTHLY_PASSIVE_INCOME: 'Renda passiva mensal',
};

const ASSET_CLASS_OPTIONS: readonly AssetClass[] = [
  'STOCK',
  'FII',
  'ETF',
  'BDR',
  'FIXED_INCOME',
  'INTERNATIONAL',
  'CRYPTO',
];

export const PACE_STATUS_LABELS: Record<GoalPaceStatus, string> = {
  NO_DEADLINE: 'Sem prazo',
  COMPLETED: 'Prazo atingido',
  ON_TRACK: 'No ritmo',
  BEHIND: 'Abaixo do ritmo',
  PAST_DUE: 'Prazo vencido',
};

export function paceBadgeVariant(
  status: GoalPaceStatus,
): 'outline' | 'muted' | 'positive' | 'warning' | 'negative' {
  switch (status) {
    case 'COMPLETED':
      return 'positive';
    case 'ON_TRACK':
      return 'outline';
    case 'BEHIND':
      return 'warning';
    case 'PAST_DUE':
      return 'negative';
    case 'NO_DEADLINE':
    default:
      return 'muted';
  }
}

function clampPct(value: string | number | null | undefined): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(100, numeric));
}

export function GoalDeadlineSummary({
  deadline,
  ticker,
  testIdPrefix = 'goal',
}: {
  deadline: GoalDeadlineMetrics;
  ticker: string;
  testIdPrefix?: string;
}) {
  const hasDate = deadline.targetDate !== null;
  return (
    <div
      data-testid={`${testIdPrefix}-deadline-${ticker}`}
      className="space-y-1.5 rounded-lg border border-border bg-surface/60 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <CalendarClock aria-hidden="true" className="size-3.5 text-primary" />
          Ritmo da meta
          <GlossaryHelp termKey="ritmo_meta" ariaLabel="Ajuda sobre ritmo da meta" />
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Badge
            variant={paceBadgeVariant(deadline.paceStatus)}
            data-testid={`${testIdPrefix}-pace-badge-${ticker}`}
            data-pace-status={deadline.paceStatus}
          >
            {PACE_STATUS_LABELS[deadline.paceStatus]}
          </Badge>
        </span>
      </div>
      {!hasDate ? (
        <p className="text-xs text-muted-foreground">
          Sem data-alvo definida. Informe uma data para acompanhar o ritmo
          estimado de aportes.
        </p>
      ) : (
        <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Data-alvo</dt>
            <dd className="mt-0.5 font-medium text-foreground tabular-nums">
              {deadline.targetDate}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Dias restantes</dt>
            <dd className="mt-0.5 font-medium text-foreground tabular-nums">
              {deadline.daysRemaining ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Meses restantes</dt>
            <dd className="mt-0.5 font-medium text-foreground tabular-nums">
              {deadline.monthsRemaining ?? '—'}
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-3">
            <dt className="text-muted-foreground">
              Aporte médio mensal estimado
            </dt>
            <dd
              className="mt-0.5 font-medium text-foreground"
              data-testid={`${testIdPrefix}-monthly-required-${ticker}`}
            >
              <MoneyValue
                value={deadline.requiredMonthlyContribution}
                kind="currency"
                placeholder="—"
              />
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                /mês
              </span>
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}

interface CustomGoalsSectionProps {
  evaluation: PortfolioEvaluation;
  state: PortfolioState;
  onSave: (
    mutator: (current: PortfolioState) => PortfolioState,
    successMessage: string,
  ) => Promise<boolean>;
}

const EMPTY_FORM = {
  title: '',
  type: 'TOTAL_EQUITY' as CustomGoalType,
  assetClass: 'STOCK' as AssetClass,
  targetAmount: '',
  targetDate: '',
  note: '',
};

function generateGoalId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `custom-goal-${globalThis.crypto.randomUUID()}`;
  }
  return `custom-goal-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

/**
 * Free custom goals (TOTAL_EQUITY, CLASS_EQUITY, MONTHLY_PASSIVE_INCOME) with
 * full CRUD and the passive income run-rate indicator.
 */
export function CustomGoalsSection({
  evaluation,
  state,
  onSave,
}: CustomGoalsSectionProps) {
  const { isEssential } = useExperienceMode();
  const { zenMode } = useZenMode();
  const [form, setForm] = React.useState(EMPTY_FORM);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  const goals = evaluation.customGoals;

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setError(null);
  };

  const startEdit = (goal: CustomGoal) => {
    setEditingId(goal.id);
    setError(null);
    setForm({
      title: goal.title,
      type: goal.type,
      assetClass: goal.assetClass ?? 'STOCK',
      targetAmount: String(goal.targetAmount),
      targetDate: goal.targetDate ?? '',
      note: goal.note ?? '',
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const title = form.title.trim();
    if (title.length === 0 || title.length > 160) {
      setError('Informe um título entre 1 e 160 caracteres.');
      return;
    }
    if (!isValidPositiveDecimal(form.targetAmount)) {
      setError('Informe um valor-alvo positivo (maior que zero).');
      return;
    }
    const targetDate = form.targetDate.trim();
    if (targetDate.length > 0 && !isValidCivilDate(targetDate)) {
      setError('Informe uma data-alvo válida (AAAA-MM-DD) ou deixe em branco.');
      return;
    }

    const targetAmount = asDecimalString(
      normalizeDecimalInput(form.targetAmount),
    );
    const note = form.note.trim();

    const nextGoal: CustomGoal = {
      id: editingId ?? generateGoalId(),
      title,
      type: form.type,
      targetAmount,
      ...(targetDate.length > 0 ? { targetDate: asCivilDate(targetDate) } : {}),
      ...(form.type === 'CLASS_EQUITY'
        ? { assetClass: form.assetClass }
        : {}),
      ...(note.length > 0 ? { note: note.slice(0, 500) } : {}),
    };

    setIsSaving(true);
    try {
      const ok = await onSave(
        (current) => ({
          ...current,
          customGoals: editingId
            ? current.customGoals.map((goal) =>
                goal.id === editingId ? nextGoal : goal,
              )
            : [...current.customGoals, nextGoal],
        }),
        editingId
          ? 'Meta livre atualizada.'
          : 'Meta livre adicionada.',
      );
      if (ok) {
        resetForm();
      } else {
        setError('Não foi possível salvar a meta livre.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (goal: CustomGoal) => {
    setIsSaving(true);
    try {
      const ok = await onSave(
        (current) => ({
          ...current,
          customGoals: current.customGoals.filter((item) => item.id !== goal.id),
        }),
        `Meta livre "${goal.title}" removida.`,
      );
      if (ok && editingId === goal.id) resetForm();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section
      data-testid="custom-goals-section"
      aria-labelledby="custom-goals-title"
      className="space-y-4 rounded-xl border border-border bg-surface/40 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2
            id="custom-goals-title"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground"
          >
            <TrendingUp aria-hidden="true" className="size-4 text-primary" />
            <span>Metas Livres</span>
            <GlossaryHelp
              termKey="run_rate_renda_passiva"
              ariaLabel="Ajuda sobre run-rate de renda passiva"
            />
          </h2>
          {!isEssential ? (
            <p className="max-w-2xl text-xs text-muted-foreground">
              Acompanhe metas livres de patrimônio, classe ou renda passiva
              mensal. O run-rate usa a média dos proventos líquidos dos últimos 12
              meses dividida por 12.
            </p>
          ) : (
            <p className="max-w-2xl text-xs text-muted-foreground">
              Defina objetivos livres de patrimônio ou renda mensal estimada.
            </p>
          )}
        </div>
        <div
          data-testid="passive-income-run-rate"
          className="rounded-lg border border-border bg-surface px-3 py-2 text-right"
        >
          <p className="text-[11px] text-muted-foreground">
            Run-rate de renda passiva
          </p>
          <p className="text-base font-semibold text-foreground">
            <MoneyValue
              value={evaluation.summary.monthlyPassiveIncomeRunRate}
              kind="currency"
            />
            <span className="ml-1 text-xs font-normal text-muted-foreground">
              /mês
            </span>
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            {editingId ? (
              <Pencil aria-hidden="true" className="size-4 text-primary" />
            ) : (
              <Plus aria-hidden="true" className="size-4 text-primary" />
            )}
            {editingId ? 'Editar meta livre' : 'Nova meta livre'}
          </CardTitle>
          <CardDescription>
            Defina uma meta livre com valor-alvo em reais e, opcionalmente, uma
            data-alvo para estimar o aporte médio mensal.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            data-testid="custom-goal-form"
            onSubmit={handleSubmit}
            className="space-y-3"
            noValidate
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="custom-goal-title" className="text-xs">
                  Título
                </Label>
                <Input
                  id="custom-goal-title"
                  data-testid="custom-goal-title-input"
                  value={form.title}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, title: event.target.value }))
                  }
                  placeholder="Ex.: Reserva de emergência"
                  maxLength={160}
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="custom-goal-type" className="text-xs">
                  Tipo de meta
                </Label>
                <select
                  id="custom-goal-type"
                  data-testid="custom-goal-type-select"
                  value={form.type}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      type: event.target.value as CustomGoalType,
                    }))
                  }
                  className={cn(selectClass, 'min-h-[44px]')}
                >
                  {(
                    Object.keys(GOAL_TYPE_LABELS) as CustomGoalType[]
                  ).map((type) => (
                    <option key={type} value={type}>
                      {GOAL_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </div>
              {form.type === 'CLASS_EQUITY' ? (
                <div className="space-y-1">
                  <Label htmlFor="custom-goal-class" className="text-xs">
                    Classe de ativo
                  </Label>
                  <select
                    id="custom-goal-class"
                    data-testid="custom-goal-class-select"
                    value={form.assetClass}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        assetClass: event.target.value as AssetClass,
                      }))
                    }
                    className={cn(selectClass, 'min-h-[44px]')}
                  >
                    {ASSET_CLASS_OPTIONS.map((assetClass) => (
                      <option key={assetClass} value={assetClass}>
                        {ASSET_CLASS_LABELS[assetClass]}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className="space-y-1">
                <Label htmlFor="custom-goal-target" className="text-xs">
                  Valor-alvo (R$)
                </Label>
                <Input
                  id="custom-goal-target"
                  data-testid="custom-goal-target-input"
                  inputMode="decimal"
                  value={zenMode ? '' : form.targetAmount}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      targetAmount: event.target.value,
                    }))
                  }
                  placeholder={zenMode ? '•••••' : 'Ex.: 10000,00'}
                  disabled={zenMode}
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="custom-goal-date" className="text-xs">
                  Data-alvo (opcional)
                </Label>
                <Input
                  id="custom-goal-date"
                  data-testid="custom-goal-date-input"
                  type="date"
                  value={form.targetDate}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      targetDate: event.target.value,
                    }))
                  }
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="custom-goal-note" className="text-xs">
                  Observação (opcional)
                </Label>
                <Input
                  id="custom-goal-note"
                  data-testid="custom-goal-note-input"
                  value={form.note}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, note: event.target.value }))
                  }
                  maxLength={500}
                  placeholder="Anotação livre"
                  className="min-h-[44px]"
                />
              </div>
            </div>

            {error ? (
              <p role="alert" className="text-xs text-negative">
                {error}
              </p>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              {editingId ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-[44px]"
                  onClick={resetForm}
                >
                  <X aria-hidden="true" className="size-4" />
                  Cancelar edição
                </Button>
              ) : null}
              <Button
                type="submit"
                data-testid="custom-goal-submit"
                disabled={isSaving}
                className="min-h-[44px]"
              >
                {editingId ? (
                  <Save aria-hidden="true" className="size-4" />
                ) : (
                  <Plus aria-hidden="true" className="size-4" />
                )}
                {isSaving
                  ? 'Salvando…'
                  : editingId
                    ? 'Salvar meta livre'
                    : 'Adicionar meta livre'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {goals.length === 0 ? (
        <div
          data-testid="custom-goals-empty"
          className="rounded-lg border border-dashed border-border bg-surface/60 p-5 text-center text-sm text-muted-foreground"
        >
          Nenhuma meta livre cadastrada ainda. Use o formulário acima para criar
          metas de patrimônio total, por classe ou renda passiva mensal.
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {goals.map((goal) => (
            <Card key={goal.id} data-testid={`custom-goal-${goal.id}`}>
              <CardHeader className="gap-1 pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <CardTitle className="text-base">{goal.title}</CardTitle>
                    <CardDescription className="text-xs">
                      {GOAL_TYPE_LABELS[goal.type]}
                      {goal.assetClass
                        ? ` · ${ASSET_CLASS_LABELS[goal.assetClass]}`
                        : ''}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid={`custom-goal-edit-${goal.id}`}
                      onClick={() => {
                        const source = state.customGoals.find(
                          (item) => item.id === goal.id,
                        );
                        if (source) startEdit(source);
                      }}
                      aria-label={`Editar meta livre ${goal.title}`}
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid={`custom-goal-delete-${goal.id}`}
                      onClick={() => void handleDelete(goal)}
                      disabled={isSaving}
                      aria-label={`Excluir meta livre ${goal.title}`}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">Progresso</span>
                    <MoneyValue
                      value={goal.progressPct}
                      kind="percent"
                      className="font-semibold text-foreground"
                    />
                  </div>
                  <Progress
                    value={clampPct(goal.progressPct)}
                    aria-label={`Progresso da meta livre ${goal.title}`}
                  />
                  <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Atual:{' '}
                      <MoneyValue
                        value={goal.currentAmount}
                        className="font-medium text-foreground"
                      />
                    </span>
                    <span>
                      Alvo:{' '}
                      <MoneyValue
                        value={goal.targetAmount}
                        className="font-medium text-foreground"
                      />
                    </span>
                    <span>
                      Falta:{' '}
                      <MoneyValue
                        value={goal.remainingAmount}
                        className="font-medium text-foreground"
                      />
                    </span>
                  </div>
                </div>
                <GoalDeadlineSummary
                  deadline={goal.deadline}
                  ticker={goal.id}
                  testIdPrefix="custom-goal"
                />
                {goal.note ? (
                  <p className="text-xs text-muted-foreground">{goal.note}</p>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

export default CustomGoalsSection;
