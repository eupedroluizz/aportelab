'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ExternalLink,
  Flag,
  Gauge,
  Layers,
  LayoutGrid,
  List,
  Save,
  SlidersHorizontal,
  Target,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { useZenMode } from '@/hooks/useZenMode';
import { EducationalTooltip } from '@/components/shared/EducationalTooltip';
import { EmptyState } from '@/components/shared/EmptyState';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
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
import { DEFAULT_TOLERANCE_BAND_PCT } from '@/lib/domain/constants';
import {
  asCivilDate,
  asDecimalString,
  type AssetConfig,
  type AssetGoalBasis,
  type GoalMode,
  type GoalsLayout,
  type PortfolioState,
} from '@/lib/domain/types';
import type { PositionSnapshot } from '@/lib/finance/contracts';
import { isValidCivilDate } from '@/lib/finance/decimal';
import { cn } from '@/lib/utils';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import {
  ASSET_CLASS_LABELS,
  isValidNonNegativeDecimal,
  isValidPositiveDecimal,
  normalizeDecimalInput,
} from '@/components/market/market-utils';
import { CustomGoalsSection, GoalDeadlineSummary } from './CustomGoalsSection';

const selectClass =
  'h-9 w-full self-center rounded-md border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

const GOAL_BASIS_LABELS: Record<AssetGoalBasis, string> = {
  WEIGHT: 'Peso',
  VALUE: 'Valor',
  SHARES: 'Cotas',
  NONE: 'Sem meta',
};

const GOAL_BASIS_OPTIONS: readonly AssetGoalBasis[] = [
  'VALUE',
  'SHARES',
  'WEIGHT',
  'NONE',
];

function clampPct(value: string | number | null | undefined): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(100, numeric));
}

function magicNumberBasisLabel(
  basis: PositionSnapshot['valuation']['magicNumber']['basis'],
  profile: AssetConfig['valuationProfile'],
): string {
  if (profile === 'ETF_ACCUMULATION') return 'N/A';
  if (profile === 'FII_PAPER' || profile === 'FII_BRICK') {
    return basis === 'NOT_APPLICABLE' ? 'N/A' : 'Mediana últimos 12 meses';
  }
  switch (basis) {
    case 'MEDIAN_12M_FII':
      return 'Mediana últimos 12 meses';
    case 'AVG_12M_FII':
      return 'Média últimos 12 meses';
    case 'MONTHLY_EQUIV_STOCK':
      return 'Eq. Mensal últimos 12 meses';
    case 'NOT_APPLICABLE':
    default:
      return 'N/A';
  }
}

/** Portfolio goal mode & tolerance settings persisted via updatePortfolio. */
function PortfolioSettingsCard({
  state,
  onSave,
}: {
  state: PortfolioState;
  onSave: (
    mutator: (current: PortfolioState) => PortfolioState,
    successMessage: string,
  ) => Promise<boolean>;
}) {
  const { portfolio } = state;
  const { zenMode } = useZenMode();
  const [goalMode, setGoalMode] = React.useState<GoalMode>(portfolio.goalMode);
  const [cycleTargetAmount, setCycleTargetAmount] = React.useState(
    portfolio.cycleTargetAmount ? String(portfolio.cycleTargetAmount) : '',
  );
  const [toleranceBandPct, setToleranceBandPct] = React.useState(
    String(portfolio.toleranceBandPct ?? DEFAULT_TOLERANCE_BAND_PCT),
  );
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    let nextCycleTarget: string | undefined;
    if (goalMode === 'fixed_cycle') {
      if (!isValidPositiveDecimal(cycleTargetAmount)) {
        setError('Informe um valor de ciclo positivo (ex.: 1000).');
        return;
      }
      nextCycleTarget = normalizeDecimalInput(cycleTargetAmount);
    }

    if (!isValidNonNegativeDecimal(toleranceBandPct)) {
      setError('Informe uma banda de tolerância válida (≥ 0).');
      return;
    }
    const nextTolerance = normalizeDecimalInput(toleranceBandPct);

    setIsSaving(true);
    try {
      const ok = await onSave(
        (current) => ({
          ...current,
          portfolio: {
            ...current.portfolio,
            goalMode,
            toleranceBandPct: asDecimalString(nextTolerance),
            ...(nextCycleTarget !== undefined
              ? { cycleTargetAmount: asDecimalString(nextCycleTarget) }
              : {}),
            updatedAt: new Date().toISOString(),
          },
        }),
        'Configuração de metas atualizada.',
      );
      if (!ok) setError('Não foi possível salvar a configuração.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card data-testid="goal-settings-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <SlidersHorizontal aria-hidden="true" className="size-4 text-primary" />
          Modo de meta e tolerância
        </CardTitle>
        <CardDescription>
          Escolha entre Rebalanceamento por percentual ou Ciclo Fixo em reais.
          As metas são sempre definidas por você.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4" noValidate>
          <div
            role="radiogroup"
            aria-label="Modo de meta da carteira"
            className="grid gap-2 sm:grid-cols-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={goalMode === 'percentage'}
              data-testid="goal-mode-percentage"
              onClick={() => setGoalMode('percentage')}
              className={cn(
                'min-h-[44px] rounded-lg border p-3 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                goalMode === 'percentage'
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border bg-surface/60 text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="block font-semibold">
                Rebalanceamento (%)
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Pesos-alvo por ativo com banda de tolerância.
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={goalMode === 'fixed_cycle'}
              data-testid="goal-mode-fixed-cycle"
              onClick={() => setGoalMode('fixed_cycle')}
              className={cn(
                'min-h-[44px] rounded-lg border p-3 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                goalMode === 'fixed_cycle'
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border bg-surface/60 text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="block font-semibold">Ciclo Fixo (R$)</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Valor-alvo fixo por ativo a cada ciclo de aportes.
              </span>
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {goalMode === 'fixed_cycle' ? (
              <div className="space-y-1.5">
                <Label htmlFor="goal-cycle-target">
                  Valor-alvo do ciclo (R$)
                </Label>
                <Input
                  id="goal-cycle-target"
                  data-testid="goal-cycle-target"
                  inputMode="decimal"
                  value={zenMode ? '' : cycleTargetAmount}
                  onChange={(event) =>
                    setCycleTargetAmount(event.target.value)
                  }
                  placeholder={zenMode ? '•••••' : 'Ex.: 1000,00'}
                  disabled={zenMode}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="goal-tolerance">
                  Banda de tolerância (± p.p.)
                </Label>
                <Input
                  id="goal-tolerance"
                  data-testid="goal-tolerance"
                  inputMode="decimal"
                  value={toleranceBandPct}
                  onChange={(event) =>
                    setToleranceBandPct(event.target.value)
                  }
                  placeholder="Ex.: 3"
                />
              </div>
            )}
            <div className="flex items-end">
              <Button
                type="submit"
                data-testid="save-goal-settings"
                disabled={isSaving}
                className="min-h-[44px] w-full sm:w-auto"
              >
                <Save aria-hidden="true" className="size-4" />
                {isSaving ? 'Salvando…' : 'Salvar configuração'}
              </Button>
            </div>
          </div>

          {error ? (
            <p role="alert" className="text-xs text-negative">
              {error}
            </p>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}

/** Editable per-asset goal card with progress, shares and Magic Number. */
function AssetGoalCard({
  asset,
  position,
  goalMode,
  onSave,
}: {
  asset: AssetConfig;
  position: PositionSnapshot;
  goalMode: GoalMode;
  onSave: (
    mutator: (current: PortfolioState) => PortfolioState,
    successMessage: string,
  ) => Promise<boolean>;
}) {
  const { zenMode } = useZenMode();
  const [targetWeightPct, setTargetWeightPct] = React.useState(
    String(asset.targetWeightPct),
  );
  const [targetFixedAmount, setTargetFixedAmount] = React.useState(
    asset.targetFixedAmount ? String(asset.targetFixedAmount) : '',
  );
  const [goalBasis, setGoalBasis] = React.useState<AssetGoalBasis>(
    asset.goalBasis ?? 'WEIGHT',
  );
  const [targetShares, setTargetShares] = React.useState(
    asset.targetShares ? String(asset.targetShares) : '',
  );
  const [targetDate, setTargetDate] = React.useState(asset.targetDate ?? '');
  const [priorityOrder, setPriorityOrder] = React.useState(
    asset.priorityOrder !== undefined ? String(asset.priorityOrder) : '',
  );
  const [phaseGroup, setPhaseGroup] = React.useState(
    asset.phaseGroup !== undefined ? String(asset.phaseGroup) : '',
  );
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  const magic = position.valuation.magicNumber;
  const magicLabel = magicNumberBasisLabel(magic.basis, asset.valuationProfile);
  const isAccumulationEtf = asset.valuationProfile === 'ETF_ACCUMULATION';
  const magicApplicable =
    magic.basis !== 'NOT_APPLICABLE' && magic.sharesNeeded !== null;

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!isValidNonNegativeDecimal(targetWeightPct)) {
      setError('Peso alvo deve ser um número maior ou igual a zero.');
      return;
    }
    let fixedValue: string | undefined;
    if (targetFixedAmount.trim().length > 0) {
      if (!isValidNonNegativeDecimal(targetFixedAmount)) {
        setError('Valor fixo deve ser um número maior ou igual a zero.');
        return;
      }
      fixedValue = normalizeDecimalInput(targetFixedAmount);
    }
    let sharesValue: string | undefined;
    if (targetShares.trim().length > 0) {
      if (!isValidNonNegativeDecimal(targetShares)) {
        setError('Cotas-alvo deve ser um número maior ou igual a zero.');
        return;
      }
      sharesValue = normalizeDecimalInput(targetShares);
    }
    let dateValue: string | undefined;
    const trimmedDate = targetDate.trim();
    if (trimmedDate.length > 0) {
      if (!isValidCivilDate(trimmedDate)) {
        setError('Data-alvo inválida. Use o formato AAAA-MM-DD.');
        return;
      }
      dateValue = trimmedDate;
    }
    let priorityValue: number | undefined;
    if (priorityOrder.trim().length > 0) {
      const parsed = Number(priorityOrder);
      if (!Number.isInteger(parsed) || parsed < 1) {
        setError('Ordem de prioridade deve ser um inteiro maior ou igual a 1.');
        return;
      }
      priorityValue = parsed;
    }
    let phaseValue: number | undefined;
    if (phaseGroup.trim().length > 0) {
      const parsed = Number(phaseGroup);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 4) {
        setError('Fase deve ser um inteiro entre 1 e 4.');
        return;
      }
      phaseValue = parsed;
    }

    const weight = normalizeDecimalInput(targetWeightPct);
    setIsSaving(true);
    try {
      const ok = await onSave(
        (current) => ({
          ...current,
          assets: current.assets.map((item) =>
            item.id === asset.id
              ? {
                  ...item,
                  targetWeightPct: asDecimalString(weight),
                  targetFixedAmount:
                    fixedValue !== undefined
                      ? asDecimalString(fixedValue)
                      : undefined,
                  goalBasis,
                  targetShares:
                    sharesValue !== undefined
                      ? asDecimalString(sharesValue)
                      : undefined,
                  targetDate:
                    dateValue !== undefined
                      ? asCivilDate(dateValue)
                      : undefined,
                  priorityOrder: priorityValue,
                  phaseGroup: phaseValue,
                }
              : item,
          ),
        }),
        `Meta de ${asset.ticker} atualizada.`,
      );
      if (!ok) setError('Não foi possível salvar a meta.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card
      data-testid={`goal-card-${asset.ticker}`}
      className="overflow-hidden"
    >
      <CardHeader className="gap-2 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <Link
                href={`/ativos/${asset.ticker}`}
                className="inline-flex items-center gap-1 rounded-sm font-mono underline-offset-4 hover:text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {asset.ticker}
                <ExternalLink
                  aria-hidden="true"
                  className="size-3.5 text-muted-foreground"
                />
              </Link>
              <span className="text-xs font-normal text-muted-foreground">
                {ASSET_CLASS_LABELS[asset.assetClass]}
              </span>
            </CardTitle>
            {asset.name ? (
              <CardDescription className="text-xs">{asset.name}</CardDescription>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {asset.status === 'watchlist' ? (
              <Badge
                variant="outline"
                className="border-border bg-muted text-muted-foreground"
              >
                Radar (Watchlist)
              </Badge>
            ) : null}
            <Badge
              variant="outline"
              data-testid={`goal-basis-badge-${asset.ticker}`}
              data-goal-basis={asset.goalBasis ?? 'WEIGHT'}
            >
              {GOAL_BASIS_LABELS[asset.goalBasis ?? 'WEIGHT']}
            </Badge>
            {asset.phaseGroup !== undefined ? (
              <Badge
                variant="outline"
                data-testid={`goal-phase-badge-${asset.ticker}`}
              >
                Fase {asset.phaseGroup}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground">
                Sem fase
              </Badge>
            )}
            {asset.priorityOrder !== undefined ? (
              <Badge
                variant="outline"
                data-testid={`goal-priority-badge-${asset.ticker}`}
              >
                Prioridade {asset.priorityOrder}
              </Badge>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="text-muted-foreground">Progresso da meta</span>
            <MoneyValue
              value={position.goalProgressPct}
              kind="percent"
              className="font-semibold text-foreground"
            />
          </div>
          <Progress
            value={clampPct(position.goalProgressPct)}
            aria-label={`Progresso da meta de ${asset.ticker}`}
          />
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>
              Falta p/ Meta:{' '}
              <MoneyValue
                value={position.remainingToGoalAmount}
                className="font-medium text-foreground"
              />
            </span>
            <span>
              Alvo:{' '}
              <MoneyValue
                value={position.goalTargetAmount}
                className="font-medium text-foreground"
              />
            </span>
          </div>
          {(asset.goalBasis ?? 'WEIGHT') === 'SHARES' ? (
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>
                Meta em cotas:{' '}
                <MoneyValue
                  value={position.targetShares}
                  kind="quantity"
                  placeholder="—"
                  className="font-medium text-foreground"
                  data-testid={`goal-target-shares-configured-${asset.ticker}`}
                />
              </span>
              <span>
                Faltam:{' '}
                <MoneyValue
                  value={position.remainingSharesToGoal}
                  kind="quantity"
                  placeholder="—"
                  className="font-medium text-foreground"
                  data-testid={`goal-remaining-shares-${asset.ticker}`}
                />
              </span>
            </div>
          ) : null}
          {asset.targetDate ? (
            <GoalDeadlineSummary
              deadline={position.goalDeadline}
              ticker={asset.ticker}
            />
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                Ritmo da meta
                <GlossaryHelp
                  termKey="ritmo_meta"
                  ariaLabel="Ajuda sobre ritmo da meta"
                />
              </span>
              <Badge
                variant="muted"
                data-testid={`goal-pace-badge-${asset.ticker}`}
                data-pace-status={position.goalDeadline.paceStatus}
              >
                Sem prazo
              </Badge>
            </div>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-border bg-surface/60 p-2">
            <dt className="text-[11px] text-muted-foreground">Qtd. atual</dt>
            <dd className="mt-0.5 text-sm font-semibold">
              <MoneyValue
                value={position.qty}
                kind="quantity"
                data-testid={`goal-current-shares-${asset.ticker}`}
              />
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-surface/60 p-2">
            <dt className="text-[11px] text-muted-foreground">
              Qtd. alvo estimada
            </dt>
            <dd className="mt-0.5 text-sm font-semibold">
              <MoneyValue
                value={
                  (asset.goalBasis ?? 'WEIGHT') === 'SHARES'
                    ? position.targetShares
                    : position.estimatedTargetShares
                }
                kind="quantity"
                placeholder="—"
                data-testid={`goal-target-shares-${asset.ticker}`}
              />
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-surface/60 p-2">
            <dt className="text-[11px] text-muted-foreground">
              Peso alvo / atual
            </dt>
            <dd className="mt-0.5 text-sm font-semibold">
              <MoneyValue
                value={position.targetWeightPct}
                kind="percent"
                sensitive={false}
              />
              <span className="text-muted-foreground"> / </span>
              <MoneyValue
                value={position.actualWeightPct}
                kind="percent"
              />
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-surface/60 p-2">
            <dt className="text-[11px] text-muted-foreground">
              Desvio de peso
            </dt>
            <dd className="mt-0.5 text-sm font-semibold">
              <MoneyValue
                value={position.weightDeviationPct}
                kind="plain"
                showSign
                data-testid={`goal-weight-deviation-${asset.ticker}`}
              />{' '}
              <span className="text-xs font-normal text-muted-foreground">
                p.p.
              </span>
            </dd>
          </div>
        </dl>

        <div
          data-testid={`magic-number-${asset.ticker}`}
          className="space-y-1.5 rounded-lg border border-border bg-surface/60 p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Gauge aria-hidden="true" className="size-3.5 text-primary" />
              Magic Number
              <EducationalTooltip
                term="Magic Number"
                description="Renda mensal estimada a partir dos proventos do ativo (Mediana últimos 12 meses para FIIs, Eq. Mensal últimos 12 meses para ações de dividendos). ETFs de acumulação não distribuem proventos e aparecem como N/A."
              />
            </span>
            <Badge
              variant="outline"
              data-testid={`magic-number-basis-${asset.ticker}`}
              className="text-[11px]"
            >
              {magicLabel}
            </Badge>
          </div>

          {magicApplicable ? (
            <>
              <Progress
                value={clampPct(magic.progressPct)}
                aria-label={`Progresso do Magic Number de ${asset.ticker}`}
              />
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>
                  Cotas necessárias:{' '}
                  <MoneyValue
                    value={magic.sharesNeeded}
                    kind="quantity"
                    minimumFractionDigits={0}
                    maximumFractionDigits={0}
                    className="font-medium text-foreground"
                  />
                </span>
                <span className="inline-flex items-center gap-1">
                  Renda mensal por cota:{' '}
                  <MoneyValue
                    value={magic.monthlyIncomePerShare}
                    className="font-medium text-foreground"
                  />
                </span>
                <span>
                  Progresso:{' '}
                  <MoneyValue
                    value={magic.progressPct}
                    kind="percent"
                    className="font-medium text-foreground"
                  />
                </span>
              </div>
            </>
          ) : (
            <p
              data-testid={`magic-number-na-${asset.ticker}`}
              className="text-xs text-muted-foreground"
            >
              {isAccumulationEtf
                ? 'N/A — ETF de acumulação'
                : 'N/A — dados insuficientes para calcular o Magic Number.'}
            </p>
          )}
        </div>

        <form
          onSubmit={handleSave}
          className="space-y-3 rounded-lg border border-border bg-surface/60 p-3"
          noValidate
        >
          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Target aria-hidden="true" className="size-3.5 text-primary" />
            Editar meta do ativo
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1 lg:col-span-2">
              <Label
                htmlFor={`goal-basis-${asset.id}`}
                className="flex items-center gap-1 text-xs"
              >
                Base da meta
                <GlossaryHelp
                  termKey={goalBasis === 'WEIGHT' ? 'percentual' : 'ciclo_fixo'}
                  ariaLabel="Ajuda sobre base da meta"
                />
              </Label>
              <select
                id={`goal-basis-${asset.id}`}
                data-testid={`goal-input-basis-${asset.ticker}`}
                aria-label={`Base da meta de ${asset.ticker}`}
                value={goalBasis}
                onChange={(event) =>
                  setGoalBasis(event.target.value as AssetGoalBasis)
                }
                className={cn(selectClass, 'min-h-[44px]')}
              >
                {GOAL_BASIS_OPTIONS.map((basis) => (
                  <option key={basis} value={basis}>
                    {GOAL_BASIS_LABELS[basis]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label
                htmlFor={`goal-weight-${asset.id}`}
                className="text-xs"
              >
                Peso alvo (%)
              </Label>
              <Input
                id={`goal-weight-${asset.id}`}
                data-testid={`goal-input-weight-${asset.ticker}`}
                inputMode="decimal"
                value={targetWeightPct}
                onChange={(event) => setTargetWeightPct(event.target.value)}
                className="min-h-[44px]"
              />
            </div>

            {goalMode === 'fixed_cycle' || goalBasis === 'VALUE' ? (
              <div className="space-y-1">
                <Label
                  htmlFor={`goal-fixed-${asset.id}`}
                  className="text-xs"
                >
                  {goalBasis === 'VALUE'
                    ? 'Meta em valor (R$)'
                    : 'Valor fixo do ciclo (R$)'}
                </Label>
                <Input
                  id={`goal-fixed-${asset.id}`}
                  data-testid={`goal-input-fixed-${asset.ticker}`}
                  inputMode="decimal"
                  value={zenMode ? '' : targetFixedAmount}
                  onChange={(event) => setTargetFixedAmount(event.target.value)}
                  placeholder={zenMode ? '•••••' : 'Opcional'}
                  disabled={zenMode}
                  className="min-h-[44px]"
                />
              </div>
            ) : null}

            {goalBasis === 'SHARES' ? (
              <div className="space-y-1">
                <Label
                  htmlFor={`goal-shares-${asset.id}`}
                  className="text-xs"
                >
                  Meta em cotas
                </Label>
                <Input
                  id={`goal-shares-${asset.id}`}
                  data-testid={`goal-input-shares-${asset.ticker}`}
                  inputMode="decimal"
                  value={zenMode ? '' : targetShares}
                  onChange={(event) => setTargetShares(event.target.value)}
                  placeholder={zenMode ? '•••••' : 'Ex.: 100'}
                  disabled={zenMode}
                  className="min-h-[44px]"
                />
              </div>
            ) : null}

            <div className="space-y-1">
              <Label
                htmlFor={`goal-date-${asset.id}`}
                className="text-xs"
              >
                Data-alvo (opcional)
              </Label>
              <Input
                id={`goal-date-${asset.id}`}
                data-testid={`goal-input-date-${asset.ticker}`}
                type="date"
                value={targetDate}
                onChange={(event) => setTargetDate(event.target.value)}
                className="min-h-[44px]"
              />
            </div>

            <div className="space-y-1">
              <Label
                htmlFor={`goal-priority-${asset.id}`}
                className="text-xs"
              >
                Ordem de prioridade
              </Label>
              <Input
                id={`goal-priority-${asset.id}`}
                data-testid={`goal-input-priority-${asset.ticker}`}
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={priorityOrder}
                onChange={(event) => setPriorityOrder(event.target.value)}
                placeholder="Opcional"
                className="min-h-[44px]"
              />
            </div>

            <div className="space-y-1">
              <Label
                htmlFor={`goal-phase-${asset.id}`}
                className="text-xs"
              >
                Fase (opcional)
              </Label>
              <select
                id={`goal-phase-${asset.id}`}
                data-testid={`goal-input-phase-${asset.ticker}`}
                value={phaseGroup}
                onChange={(event) => setPhaseGroup(event.target.value)}
                className={cn(selectClass, 'min-h-[44px]')}
              >
                <option value="">Sem fase</option>
                <option value="1">Fase 1</option>
                <option value="2">Fase 2</option>
                <option value="3">Fase 3</option>
                <option value="4">Fase 4</option>
              </select>
            </div>
          </div>

          {error ? (
            <p role="alert" className="text-xs text-negative">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              data-testid={`goal-save-${asset.ticker}`}
              disabled={isSaving}
              className="min-h-[44px]"
            >
              <Save aria-hidden="true" className="size-4" />
              {isSaving ? 'Salvando…' : 'Salvar meta'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * Tela 4 — Gestão de Metas: portfolio goal mode, per-asset goals, optional
 * phases 1..4 and Magic Number progress.
 */
export function GoalsManager() {
  const { portfolio, evaluation } = useAppWorkspace();
  const state = portfolio.state;
  const evaluationRef = evaluation;

  const onSave = React.useCallback(
    async (
      mutator: (current: PortfolioState) => PortfolioState,
      successMessage: string,
    ): Promise<boolean> => {
      const saved = await portfolio.updatePortfolio(mutator);
      if (!saved) {
        toast.error('Não foi possível salvar as metas.');
        return false;
      }
      toast.success(successMessage, {
        action: {
          label: 'Desfazer',
          onClick: () => {
            void portfolio.undo().then((restored) => {
              if (restored) toast.success('Alteração desfeita.');
            })
          }
        }
      })
      return true;
    },
    [portfolio],
  );

  const [phaseFilter, setPhaseFilter] = React.useState<string>('all');
  const [goalFilter, setGoalFilter] = React.useState<'all' | 'with_goal' | 'without_goal' | 'almost'>(
    'all',
  );
  // Perfil de experiência (Essencial | Intermediário | Completo)
  const { mode: experienceMode, setMode: setExperienceMode, isEssential } =
    useExperienceMode();
  const goalsLayout: GoalsLayout = isEssential
    ? 'cards'
    : (state?.portfolio.uiPreferences?.goalsLayout ?? 'cards');

  const handleLayoutChange = React.useCallback(
    (layout: GoalsLayout) => {
      void onSave(
        (current) => ({
          ...current,
          portfolio: {
            ...current.portfolio,
            uiPreferences: {
              ...current.portfolio.uiPreferences,
              goalsLayout: layout,
            },
            updatedAt: new Date().toISOString(),
          },
        }),
        'Layout das metas atualizado.',
      );
    },
    [onSave],
  );

  const warnings = React.useMemo(() => {
    if (!evaluationRef) return [];
    return evaluationRef.positions.flatMap((position) =>
      position.valuation.warnings.map((warning) => ({
        ticker: position.ticker,
        warning,
      })),
    );
  }, [evaluationRef]);

  if (!state || !evaluationRef) {
    return (
      <EmptyState
        data-testid="goals-empty"
        title="Metas indisponíveis"
        description="Não foi possível calcular a avaliação da carteira."
        icon={Target}
      />
    );
  }

  const summary = evaluationRef.summary;
  const weightSumNumber = Number(summary.totalTargetWeightPct);
  const showWeightWarning =
    summary.targetWeightWarning ||
    (Number.isFinite(weightSumNumber) && Math.abs(weightSumNumber - 100) > 0.001);

  const goalPositions = [
    ...evaluationRef.positions,
    ...evaluationRef.watchlist,
  ].map((position) => {
    const asset = state.assets.find((item) => item.id === position.assetId);
    return asset ? { asset, position } : null;
  }).filter(
    (entry): entry is { asset: AssetConfig; position: PositionSnapshot } =>
      entry !== null,
  );

  const effectivePhaseFilter = isEssential ? 'all' : phaseFilter;
  const filtered = goalPositions.filter(({ asset, position }) => {
    let phaseOk = true;
    if (effectivePhaseFilter === 'all') {
      phaseOk = true;
    } else if (effectivePhaseFilter === 'none') {
      phaseOk = asset.phaseGroup === undefined;
    } else {
      phaseOk = asset.phaseGroup === Number(effectivePhaseFilter);
    }

    const progress = Number(position.goalProgressPct ?? 0);
    let goalOk = true;
    if (goalFilter === 'with_goal') {
      goalOk = (asset.goalBasis ?? 'WEIGHT') !== 'NONE';
    } else if (goalFilter === 'without_goal') {
      goalOk = (asset.goalBasis ?? 'WEIGHT') === 'NONE';
    } else if (goalFilter === 'almost') {
      goalOk = progress >= 90 && progress < 100;
    }

    return phaseOk && goalOk;
  });

  return (
    <section
      data-testid="goals-manager"
      aria-labelledby="goals-manager-title"
      className="space-y-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Target aria-hidden="true" className="size-4 text-primary" />
        <h2
          id="goals-manager-title"
          className="text-sm font-semibold tracking-tight text-foreground"
        >
          Gestão de Metas
        </h2>
        <EducationalTooltip
          term="Metas de Aporte"
          description="No modo Rebalanceamento (%) os pesos-alvo devem somar 100%. No modo Ciclo Fixo, cada ativo recebe um valor-alvo em reais por ciclo. O progresso compara a posição atual com o alvo definido por você."
        />
      </div>

      <div
        data-testid="experience-mode-selector"
        role="radiogroup"
        aria-label="Perfil de experiência da interface"
        className="flex flex-wrap items-center gap-1 rounded-lg border border-border-subtle bg-surface p-1"
      >
        {[
          { id: 'essential' as const, label: 'Essencial' },
          { id: 'intermediate' as const, label: 'Intermediário' },
          { id: 'complete' as const, label: 'Completo' },
        ].map((m) => {
          const active = experienceMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`experience-mode-${m.id}`}
              onClick={() => setExperienceMode(m.id)}
              className={cn(
                'inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                active
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground border-transparent hover:border-border/50',
              )}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {showWeightWarning ? (
        <div
          role="alert"
          data-testid="target-weight-warning"
          className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg/50 p-3 text-sm text-warning"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">
              A soma dos pesos-alvo ativos não é 100%.
            </p>
            <p className="text-xs">
              Soma atual:{' '}
              <MoneyValue
                value={summary.totalTargetWeightPct}
                kind="percent"
                sensitive={false}
                className="font-medium"
              />
              . Ajuste o peso alvo de cada ativo para que a carteira some 100%.
            </p>
          </div>
        </div>
      ) : null}

      <PortfolioSettingsCard
        key={`${state.portfolio.id}-${state.portfolio.goalMode}-${state.portfolio.cycleTargetAmount ?? ''}-${state.portfolio.toleranceBandPct}-${state.portfolio.updatedAt}`}
        state={state}
        onSave={onSave}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          <Layers aria-hidden="true" className="size-4 text-muted-foreground" />
          <span className="font-medium text-foreground">
            Metas por ativo
          </span>
          <Badge variant="outline">{filtered.length} ativos</Badge>
          {evaluationRef.watchlist.length > 0 ? (
            <span className="hidden text-xs text-muted-foreground sm:inline">
              · {evaluationRef.watchlist.length} no Radar (Watchlist)
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isEssential ? (
            <div
              role="group"
              aria-label="Layout da lista de metas"
              className="flex items-center gap-1 rounded-lg border border-border-subtle bg-surface p-1"
            >
              {(
                [
                  { id: 'cards', label: 'Cards Detalhados' },
                  { id: 'grid', label: 'Grade Compacta' },
                  { id: 'list', label: 'Lista/Fila' },
                ] as const
              ).map((option) => {
                const active = goalsLayout === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`goals-layout-${option.id}`}
                    aria-pressed={active}
                    onClick={() => handleLayoutChange(option.id)}
                    className={cn(
                      'inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {option.id === 'cards' ? (
                      <Target aria-hidden="true" className="size-3.5" />
                    ) : option.id === 'grid' ? (
                      <LayoutGrid aria-hidden="true" className="size-3.5" />
                    ) : (
                      <List aria-hidden="true" className="size-3.5" />
                    )}
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {!isEssential ? (
            <div className="flex items-center gap-2">
              <Label htmlFor="goal-phase-filter" className="text-xs">
                Filtrar por fase
              </Label>
              <select
                id="goal-phase-filter"
                data-testid="goal-phase-filter"
                value={phaseFilter}
                onChange={(event) => setPhaseFilter(event.target.value)}
                className={cn(selectClass, 'w-auto')}
              >
                <option value="all">Todas as fases</option>
                <option value="1">Fase 1</option>
                <option value="2">Fase 2</option>
                <option value="3">Fase 3</option>
                <option value="4">Fase 4</option>
                <option value="none">Sem fase</option>
              </select>
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <Label htmlFor="goal-goal-filter" className="text-xs">
              Filtrar por meta
            </Label>
            <select
              id="goal-goal-filter"
              data-testid="goal-goal-filter"
              value={goalFilter}
              onChange={(event) =>
                setGoalFilter(event.target.value as 'all' | 'with_goal' | 'without_goal' | 'almost')
              }
              className={cn(selectClass, 'w-auto')}
            >
              <option value="all">Todos</option>
              <option value="with_goal">Com meta</option>
              <option value="without_goal">Sem meta</option>
              <option value="almost">Falta pouco</option>
            </select>
          </div>
        </div>
      </div>

      {!isEssential && warnings.length > 0 ? (
        <div
          data-testid="valuation-warnings"
          className="space-y-1 rounded-lg border border-border bg-surface/60 p-3 text-xs text-muted-foreground"
        >
          {warnings.slice(0, 6).map((item, index) => (
            <p key={`${item.ticker}-${index}`} className="flex items-start gap-1.5">
              <Flag aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              <span>
                <span className="font-mono font-semibold text-foreground">
                  {item.ticker}
                </span>
                : {item.warning}
              </span>
            </p>
          ))}
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          data-testid="goals-list-empty"
          title="Nenhum ativo com meta neste filtro"
          description="Adicione ativos à Carteira-Alvo em Mercado ou Minha Carteira"
          icon={Target}
        />
      ) : (
        <div
          data-testid="goals-list"
          data-layout={goalsLayout}
          className={
            goalsLayout === 'list'
              ? 'flex flex-col gap-3'
              : goalsLayout === 'grid'
                ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3'
                : 'grid gap-4 xl:grid-cols-2'
          }
        >
          {filtered.map(({ asset, position }) => (
            <AssetGoalCard
              key={`${asset.id}-${asset.targetWeightPct}-${asset.targetFixedAmount ?? ''}-${asset.goalBasis ?? 'WEIGHT'}-${asset.targetShares ?? ''}-${asset.targetDate ?? ''}-${asset.priorityOrder ?? ''}-${asset.phaseGroup ?? ''}`}
              asset={asset}
              position={position}
              goalMode={state.portfolio.goalMode}
              onSave={onSave}
            />
          ))}
        </div>
      )}

      <CustomGoalsSection
        evaluation={evaluationRef}
        state={state}
        onSave={onSave}
      />
    </section>
  );
}

export default GoalsManager;
