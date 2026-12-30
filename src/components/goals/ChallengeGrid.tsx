'use client';

import * as React from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Grid3X3,
  PiggyBank,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { EducationalTooltip } from '@/components/shared/EducationalTooltip';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { useZenMode } from '@/hooks/useZenMode';
import {
  asDecimalString,
  type ChallengeCell,
  type ChallengePreset,
  type PortfolioState,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  computeTotalDepositedCents,
  getTodayCivilDate,
  isValidPositiveDecimal,
  normalizeDecimalInput,
} from '@/components/market/market-utils';

const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

const PRESET_LABELS: Record<ChallengePreset, string> = {
  '60_aportes': '60 Aportes',
  '52_semanas': '52 Semanas',
  custom: 'Customizado',
};

function clampPct(value: string | number | null | undefined): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(100, numeric));
}

function openCell(id: number): ChallengeCell {
  return {
    id,
    nominalValue: asDecimalString(String(id)),
    status: 'OPEN',
  };
}

function buildCellsForPreset(
  preset: ChallengePreset,
  existing: ChallengeCell[],
): ChallengeCell[] {
  if (preset === 'custom') {
    return existing.length > 0
      ? existing
      : Array.from({ length: 60 }, (_, index) => openCell(index + 1));
  }
  const count = preset === '52_semanas' ? 52 : 60;
  return Array.from({ length: count }, (_, index) => {
    const id = index + 1;
    const previous = existing.find((cell) => cell.id === id);
    return previous ?? openCell(id);
  });
}

function cellsNominalCents(cells: ChallengeCell[]): number {
  return cells.reduce(
    (total, cell) => total + Math.round(Number(cell.nominalValue) * 100),
    0,
  );
}

/**
 * Tela 4 — Grade Visual do Desafio de Aportes (opcional).
 *
 * Desktop: 6×10 (`md:grid-cols-10`). Mobile: 4×15 (`grid-cols-4`) with
 * `>= 44×44px` touch targets. Every cell carries the exact contract
 * `data-testid="challenge-cell-${cell.id}"`.
 */
export function ChallengeGrid() {
  const { portfolio, evaluation } = useAppWorkspace();
  const state = portfolio.state;
  const challenge = state?.challenge;
  const { zenMode } = useZenMode();

  const [selectedCellId, setSelectedCellId] = React.useState<number | null>(
    null,
  );
  const [customNominal, setCustomNominal] = React.useState('');
  const [cellError, setCellError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);


  const persistChallenge = React.useCallback(
    async (
      update: (current: PortfolioState) => PortfolioState,
      successMessage: string,
    ): Promise<boolean> => {
      const saved = await portfolio.updatePortfolio(update);
      if (!saved) {
        toast.error('Não foi possível salvar o Desafio de Aportes.');
        return false;
      }
      toast.success(successMessage);
      return true;
    },
    [portfolio],
  );

  const selectedCell = React.useMemo(() => {
    if (!challenge || selectedCellId === null) return null;
    return challenge.cells.find((cell) => cell.id === selectedCellId) ?? null;
  }, [challenge, selectedCellId]);

  const openCellDialog = (cell: ChallengeCell) => {
    setSelectedCellId(cell.id);
    setCustomNominal(cell.nominalValue);
    setCellError(null);
  };

  const closeCellDialog = (open: boolean) => {
    if (!open) {
      setSelectedCellId(null);
      setCellError(null);
    }
  };

  if (!state || !challenge) return null;

  const summary = evaluation?.challenge ?? null;
  const totalDepositsCents = computeTotalDepositedCents(state, getTodayCivilDate());
  const completedCents = cellsNominalCents(
    challenge.cells.filter((cell) => cell.status === 'COMPLETED'),
  );
  const hasCells = challenge.cells.length > 0;

  const handleToggleEnabled = async (enabled: boolean) => {
    const nextCells =
      enabled && challenge.cells.length === 0
        ? buildCellsForPreset(challenge.preset, [])
        : challenge.cells;
    await persistChallenge(
      (current) => ({
        ...current,
        challenge: {
          ...current.challenge,
          enabled,
          cells: nextCells,
        },
      }),
      enabled
        ? 'Desafio de Aportes ativado.'
        : 'Desafio de Aportes desativado.',
    );
  };

  const handleGenerateCells = async () => {
    const cells = buildCellsForPreset(challenge.preset, challenge.cells);
    await persistChallenge(
      (current) => ({
        ...current,
        challenge: { ...current.challenge, cells },
      }),
      'Casas do Desafio geradas.',
    );
  };

  const handlePresetChange = async (preset: ChallengePreset) => {
    if (preset === challenge.preset) return;
    const cells = buildCellsForPreset(preset, challenge.cells);
    await persistChallenge(
      (current) => ({
        ...current,
        challenge: { ...current.challenge, preset, cells },
      }),
      `Preset do Desafio atualizado para ${PRESET_LABELS[preset]}.`,
    );
  };

  const handleFloorRuleChange = async (checked: boolean) => {
    await persistChallenge(
      (current) => ({
        ...current,
        challenge: { ...current.challenge, enforceFloorRule: checked },
      }),
      checked
        ? 'Regra de piso do Desafio ativada.'
        : 'Regra de piso do Desafio desativada.',
    );
  };

  const handleCycleBlur = async (rawValue: string) => {
    const parsed = Number(rawValue);
    if (!Number.isInteger(parsed) || parsed < 1) {
      toast.error('Ciclo deve ser um número inteiro maior ou igual a 1.');
      return;
    }
    if (parsed === challenge.cycleNumber) return;
    await persistChallenge(
      (current) => ({
        ...current,
        challenge: { ...current.challenge, cycleNumber: parsed },
      }),
      'Número do ciclo do Desafio atualizado.',
    );
  };

  // Floor-rule preview for the currently open cell dialog.
  const isCustomPreset = challenge.preset === 'custom';
  const normalizedNominal = normalizeDecimalInput(customNominal || '0');
  const nominalValid = isValidPositiveDecimal(customNominal || '0');
  const nominalCents = nominalValid
    ? Math.round(Number(normalizedNominal) * 100)
    : 0;
  const otherCompletedCents =
    selectedCell !== null && selectedCell.status === 'COMPLETED'
      ? completedCents - Math.round(Number(selectedCell.nominalValue) * 100)
      : completedCents;
  const nextCompletedCents = otherCompletedCents + nominalCents;
  const floorAvailableCents =
    totalDepositsCents - otherCompletedCents;
  const floorBlocked =
    selectedCell !== null &&
    selectedCell.status === 'OPEN' &&
    challenge.enforceFloorRule &&
    totalDepositsCents > 0 &&
    nextCompletedCents > totalDepositsCents;

  const handleConfirmCell = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedCell) return;
    setCellError(null);

    if (isCustomPreset && !nominalValid) {
      setCellError('Informe um valor nominal positivo (ex.: 25.00).');
      return;
    }
    const nextNominalValue = isCustomPreset
      ? asDecimalString(normalizedNominal)
      : selectedCell.nominalValue;

    if (floorBlocked) {
      setCellError(
        'Regra de piso ativa: os depósitos registrados não cobrem esta casa.',
      );
      return;
    }

    const markingComplete = selectedCell.status === 'OPEN';
    const nextCell: ChallengeCell = markingComplete
      ? {
          id: selectedCell.id,
          nominalValue: nextNominalValue,
          status: 'COMPLETED',
          actualAmount: nextNominalValue,
          completedDate: getTodayCivilDate(),
        }
      : {
          id: selectedCell.id,
          nominalValue: nextNominalValue,
          status: 'OPEN',
        };

    setIsSaving(true);
    try {
      const ok = await persistChallenge(
        (current) => ({
          ...current,
          challenge: {
            ...current.challenge,
            cells: current.challenge.cells.map((cell) =>
              cell.id === selectedCell.id ? nextCell : cell,
            ),
          },
        }),
        markingComplete
          ? `Casa ${selectedCell.id} marcada como concluída.`
          : `Casa ${selectedCell.id} reaberta.`,
      );
      if (ok) {
        setSelectedCellId(null);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const invariantSatisfied = summary?.invariantSatisfied ?? true;

  return (
    <section
      data-testid="challenge-grid-section"
      aria-labelledby="challenge-grid-title"
      className="space-y-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Grid3X3 aria-hidden="true" className="size-4 text-primary" />
        <h2
          id="challenge-grid-title"
          className="text-sm font-semibold tracking-tight text-foreground"
        >
          Desafio de Aportes
        </h2>
        <EducationalTooltip
          term="Desafio de Aportes"
          description="Módulo opcional de metas de poupança em casas numeradas. A invariante contábil exige que a soma do dinheiro novo depositado seja maior ou igual à soma das casas concluídas (anti-duplicação da Caixinha)."
        />
      </div>

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Configuração do Desafio</CardTitle>
              <CardDescription>
                Ative ou desative o módulo opcional, escolha o preset e a regra
                de piso contábil.
              </CardDescription>
            </div>
            <div className="flex min-h-[44px] items-center gap-2 rounded-lg border border-border bg-surface/60 px-3 py-2">
              <Label
                htmlFor="challenge-enabled-toggle"
                className="cursor-pointer text-sm font-normal"
              >
                Ativar Desafio de Aportes
              </Label>
              <Switch
                id="challenge-enabled-toggle"
                data-testid="challenge-enabled-toggle"
                checked={challenge.enabled}
                onCheckedChange={(checked) => void handleToggleEnabled(checked)}
              />
            </div>
          </div>
        </CardHeader>

        {challenge.enabled ? (
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="challenge-preset">Preset</Label>
                <select
                  id="challenge-preset"
                  data-testid="challenge-preset"
                  value={challenge.preset}
                  onChange={(event) =>
                    void handlePresetChange(
                      event.target.value as ChallengePreset,
                    )
                  }
                  className={cn(selectClass, 'min-h-[44px]')}
                >
                  {(Object.keys(PRESET_LABELS) as ChallengePreset[]).map((key) => (
                    <option key={key} value={key}>
                      {PRESET_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="challenge-cycle">Ciclo</Label>
                <Input
                  key={challenge.cycleNumber}
                  id="challenge-cycle"
                  data-testid="challenge-cycle-input"
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  defaultValue={zenMode ? '' : challenge.cycleNumber}
                  onBlur={(event) =>
                    zenMode ? void setSelectedCellId(null) : void handleCycleBlur(event.currentTarget.value)
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      if (zenMode) {
                        setSelectedCellId(null);
                      } else {
                        void handleCycleBlur(event.currentTarget.value);
                      }
                    }
                  }}
                  className="min-h-[44px]"
                  disabled={zenMode}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Regra de piso contábil
                </Label>
                <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border border-border bg-surface/60 px-3 py-2">
                  <Label
                    htmlFor="challenge-floor-rule"
                    className="cursor-pointer text-sm font-normal"
                  >
                    Aplicar regra de piso
                  </Label>
                  <Switch
                    id="challenge-floor-rule"
                    data-testid="challenge-floor-rule"
                    checked={challenge.enforceFloorRule}
                    onCheckedChange={(checked) =>
                      void handleFloorRuleChange(checked)
                    }
                  />
                </div>
              </div>
            </div>

            <p className="rounded-lg border border-border bg-surface/60 p-3 text-xs leading-relaxed text-muted-foreground">
              <strong className="font-medium text-foreground">
                Regra de piso:
              </strong>{' '}
              a soma das casas concluídas não pode ultrapassar o total de
              dinheiro novo depositado no caixa. Dinheiro já existente na
              Caixinha não risca casas novas (anti-duplicação).
            </p>

            {summary ? (
              <div
                data-testid="challenge-summary"
                className="space-y-3 rounded-lg border border-border bg-surface/60 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <PiggyBank aria-hidden="true" className="size-4 text-primary" />
                    Progresso do Desafio
                  </span>
                  <span
                    data-testid="challenge-invariant-badge"
                    data-satisfied={invariantSatisfied ? 'true' : 'false'}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
                      invariantSatisfied
                        ? 'border-positive/30 bg-positive-bg text-positive'
                        : 'border-warning/40 bg-warning-bg text-warning',
                    )}
                  >
                    {invariantSatisfied ? (
                      <ShieldCheck aria-hidden="true" className="size-3.5" />
                    ) : (
                      <CircleAlert aria-hidden="true" className="size-3.5" />
                    )}
                    {invariantSatisfied
                      ? 'Saldo conferido com os aportes'
                      : 'Aportes pendentes de conferência'}
                  </span>
                </div>

                <Progress
                  value={clampPct(summary.progressPct)}
                  aria-label="Progresso do Desafio de Aportes"
                />

                <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <div>
                    <dt className="text-muted-foreground">Casas concluídas</dt>
                    <dd
                      data-testid="challenge-completed-count"
                      className="mt-0.5 font-semibold text-foreground"
                    >
                      {zenMode ? '••' : summary.completedCount} / {summary.totalCount}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Progresso</dt>
                    <dd className="mt-0.5 font-semibold text-foreground">
                      <MoneyValue value={summary.progressPct} kind="percent" />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">
                      Total concluído
                    </dt>
                    <dd className="mt-0.5 font-semibold text-foreground">
                      <MoneyValue
                        value={summary.completedNominalTotal}
                        data-testid="challenge-completed-total"
                      />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">
                      Restante nominal
                    </dt>
                    <dd className="mt-0.5 font-semibold text-foreground">
                      <MoneyValue
                        value={summary.remainingNominalTotal}
                        data-testid="challenge-remaining-total"
                      />
                    </dd>
                  </div>
                </dl>

                {!invariantSatisfied ? (
                  <p className="text-xs text-warning">
                    A soma das casas concluídas está acima dos depósitos
                    registrados no caixa. Registre um novo aporte ou reabra
                    casas para restabelecer a invariante.
                  </p>
                ) : null}
              </div>
            ) : null}

            {!hasCells ? (
              <div
                data-testid="challenge-empty-cells"
                className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-surface/60 p-6 text-center"
              >
                <p className="text-sm font-medium text-foreground">
                  Nenhuma casa gerada para o Desafio.
                </p>
                <p className="max-w-md text-xs text-muted-foreground">
                  Gere a grade de casas para o preset selecionado e comece a
                  acompanhar o desafio.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleGenerateCells()}
                  data-testid="challenge-generate-cells"
                >
                  <RefreshCw aria-hidden="true" className="size-4" />
                  Gerar casas do Desafio
                </Button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 aria-hidden="true" className="size-3.5 text-positive" />
                    Concluída
                    <span className="mx-1 inline-block size-2.5 rounded-sm border border-border bg-surface" />
                    Aberta
                  </span>
                  <span>
                    {challenge.cells.length} casas no desafio
                  </span>
                </div>

                <div
                  data-testid="challenge-grid"
                  role="group"
                  aria-label="Grade do Desafio de Aportes"
                  className="grid grid-cols-4 gap-2 md:grid-cols-10"
                >
                  {challenge.cells.map((cell) => {
                    const completed = cell.status === 'COMPLETED';
                    const isZen = zenMode;
                    return (
                      <button
                        key={cell.id}
                        type="button"
                        data-testid={`challenge-cell-${cell.id}`}
                        data-status={isZen ? 'HIDDEN' : cell.status}
                        aria-label={
                          isZen
                            ? 'Casa oculta no Modo Zen'
                            : `Casa — ${completed ? 'concluída' : 'aberta'}`
                        }
                        aria-pressed={isZen ? undefined : completed}
                        disabled={isZen}
                        onClick={() => {
                          if (!isZen) openCellDialog(cell);
                        }}
                        className={cn(
                          'flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-center transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                          isZen
                            ? 'border-border bg-surface text-foreground'
                            : completed
                            ? 'border-positive/40 bg-positive-bg text-positive'
                            : 'border-border bg-surface text-foreground hover:border-primary/60 hover:bg-muted',
                        )}
                      >
                        <span className={isZen ? 'font-mono text-[11px] leading-none text-muted-foreground' : 'font-mono text-[11px] leading-none font-semibold'}>
                          {isZen ? '•••' : `#${cell.id}`}
                        </span>
                        <MoneyValue
                          value={zenMode ? '' : cell.nominalValue}
                          kind="currency"
                          minimumFractionDigits={0}
                          maximumFractionDigits={0}
                          className={isZen ? 'max-w-full truncate text-[10px] leading-tight' : 'max-w-full truncate text-[10px] leading-tight'}
                        />
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </CardContent>
        ) : (
          <CardContent>
            <div
              data-testid="challenge-disabled-message"
              className="rounded-lg border border-dashed border-border bg-surface/60 p-4 text-sm text-muted-foreground"
            >
              O Desafio de Aportes é opcional e está desativado. Ative-o acima
              para usar a grade de casas com a invariante contábil.
            </div>
          </CardContent>
        )}
      </Card>

      <Dialog open={selectedCellId !== null} onOpenChange={closeCellDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Casa #{selectedCell?.id ?? ''} —{' '}
              {selectedCell?.status === 'COMPLETED'
                ? 'Concluída'
                : 'Aberta'}
            </DialogTitle>
            <DialogDescription>
              {selectedCell?.status === 'COMPLETED'
                ? 'Reabrir a casa remove a marcação e volta o status para aberta.'
                : 'Confirmar a marcação registra esta casa como concluída no ciclo atual do Desafio.'}
            </DialogDescription>
          </DialogHeader>

          {selectedCell ? (
            <form onSubmit={handleConfirmCell} className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-border bg-surface/60 p-3 text-sm">
                <span className="text-muted-foreground">
                  Status atual
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    selectedCell.status === 'COMPLETED'
                      ? 'border-positive/40 bg-positive-bg text-positive'
                      : 'border-border bg-muted text-muted-foreground',
                  )}
                >
                  {selectedCell.status === 'COMPLETED'
                    ? 'Concluída'
                    : 'Aberta'}
                </Badge>
              </div>

              {isCustomPreset ? (
                <div className="space-y-1.5">
                  <Label htmlFor="challenge-custom-nominal">
                    Valor nominal da casa (R$)
                  </Label>
                  <Input
                    id="challenge-custom-nominal"
                    data-testid="challenge-custom-nominal"
                    inputMode="decimal"
                    value={zenMode ? '' : customNominal}
                    onChange={(event) => setCustomNominal(event.target.value)}
                    className="min-h-[44px]"
                    disabled={zenMode}
                  />
                </div>
              ) : (
                <p className="text-sm">
                  Valor nominal:{' '}
                  <MoneyValue
                    value={normalizedNominal}
                    data-testid="challenge-cell-nominal"
                    className="font-semibold"
                  />
                </p>
              )}

              {selectedCell.status === 'OPEN' && selectedCell.nominalValue ? (
                <p className="text-xs text-muted-foreground">
                  Valor nominal da casa:{' '}
                  <MoneyValue
                    value={
                      isCustomPreset ? normalizedNominal : selectedCell.nominalValue
                    }
                    className="font-medium text-foreground"
                  />
                  {challenge.enforceFloorRule ? (
                    <>
                      {' '}
                      · Disponível pela regra de piso:{' '}
                      <MoneyValue
                        value={Math.max(0, floorAvailableCents) / 100}
                        className="font-medium text-foreground"
                      />
                    </>
                  ) : null}
                </p>
              ) : null}

              {floorBlocked ? (
                <div
                  role="alert"
                  data-testid="challenge-floor-blocked"
                  className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg/50 p-3 text-xs text-warning"
                >
                  <CircleAlert
                    aria-hidden="true"
                    className="mt-0.5 size-3.5 shrink-0"
                  />
                  <span>
                    Regra de piso ativa: esta casa ultrapassa os depósitos
                    registrados. Registre um novo aporte antes de concluí-la ou
                    desative a regra de piso.
                  </span>
                </div>
              ) : null}

              {cellError ? (
                <p role="alert" className="text-xs text-negative">
                  {cellError}
                </p>
              ) : null}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => closeCellDialog(false)}
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  data-testid="challenge-cell-confirm"
                  disabled={isSaving || floorBlocked}
                >
                  {isSaving
                    ? 'Salvando…'
                    : selectedCell.status === 'COMPLETED'
                      ? 'Reabrir casa'
                      : 'Marcar como concluída'}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default ChallengeGrid;
