'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  MoneyValue,
  redactMoneyText,
  toFiniteNumber,
} from '@/components/shared/MoneyValue';
import { useZenMode } from '@/hooks/useZenMode';
import type {
  PatchDiffReport,
  PatchOperation,
  PatchOperationDiff,
} from '@/lib/ai/patch-schema';
import { cn } from '@/lib/utils';

const OPERATION_LABELS: Record<PatchOperation['op'], string> = {
  UPSERT_ASSET: 'Cadastrar ou atualizar ativo',
  SET_ASSET_STATUS: 'Mover entre carteira e radar',
  ADD_CONTRIBUTION_SESSION: 'Registrar sessão de aporte',
  ADD_ORDER: 'Adicionar ordem',
  UPDATE_ORDER: 'Corrigir ordem',
  DELETE_ORDER: 'Excluir ordem',
  ADD_DIVIDEND: 'Registrar provento',
  ADD_CASH_ENTRY: 'Movimentar Caixinha',
  ADD_CORPORATE_ACTION: 'Registrar evento corporativo',
  UPDATE_PORTFOLIO_GOALS: 'Atualizar metas',
  CONFIGURE_CHALLENGE: 'Configurar Desafio',
  TOGGLE_CHALLENGE_CELL: 'Marcar casa do Desafio',
  SET_MANUAL_OVERRIDES: 'Atualizar valores manuais',
  UPSERT_CUSTOM_GOAL: 'Criar ou atualizar meta livre',
  DELETE_CUSTOM_GOAL: 'Remover meta livre',
  UPSERT_PIGGY_BANK: 'Criar ou atualizar cofrinho',
  UPSERT_CUSTODY_POOL: 'Criar ou atualizar pool de custódia',
  ADD_PIGGY_BANK_ENTRY: 'Lançar movimento em cofrinho',
  TRANSFER_PIGGY_BANK: 'Transferir entre cofrinhos',
  RECONCILE_CUSTODY_POOL: 'Reconciliar saldo real de pool',
  UPSERT_INCOME_SOURCE: 'Criar ou atualizar fonte de receita',
  UPSERT_INCOME_WATERFALL: 'Criar ou atualizar cascata de prioridades',
  UPSERT_MONTHLY_RULE: 'Criar ou atualizar regra mensal',
  EXECUTE_MONTHLY_DISTRIBUTION: 'Executar distribuição mensal',
};

export interface PatchDiffModalProps {
  report: PatchDiffReport | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Receives the indexes of the operations the user kept checked. */
  onApply: (selectedIndexes: number[]) => void | Promise<void>;
  isApplying?: boolean;
}

interface MetricRowProps {
  label: string;
  before: string;
  after: string;
  kind?: 'currency' | 'quantity';
}

function MetricRow({ label, before, after, kind = 'currency' }: MetricRowProps) {
  const beforeNumber = toFiniteNumber(before);
  const afterNumber = toFiniteNumber(after);
  const delta =
    beforeNumber !== null && afterNumber !== null
      ? afterNumber - beforeNumber
      : null;

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="flex flex-wrap items-baseline gap-1.5 text-sm">
        <MoneyValue value={before} kind={kind} className="text-muted-foreground" />
        <span aria-hidden="true" className="text-muted-foreground">
          →
        </span>
        <MoneyValue value={after} kind={kind} className="font-semibold" />
        {delta !== null && delta !== 0 ? (
          <MoneyValue
            value={delta}
            kind={kind}
            showSign
            className={cn(
              'text-xs font-medium',
              delta > 0 ? 'text-positive' : 'text-negative',
            )}
          />
        ) : null}
      </span>
    </div>
  );
}

interface OperationRowProps {
  operation: PatchOperationDiff;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

function OperationRow({
  operation,
  checked,
  onCheckedChange,
}: OperationRowProps) {
  const { zenMode } = useZenMode();
  const rejected = operation.status === 'REJECTED';
  const display = (text: string) => (zenMode ? redactMoneyText(text) : text);

  return (
    <li
      data-testid={`ai-patch-op-${operation.index}`}
      data-status={operation.status}
      className={cn(
        'flex gap-3 rounded-lg border p-3',
        rejected ? 'border-negative/30 bg-negative-bg/40' : 'border-border bg-surface',
      )}
    >
      <div className="pt-0.5">
        <Checkbox
          checked={checked}
          disabled={rejected}
          onCheckedChange={(value) => onCheckedChange(value === true)}
          aria-label={`Selecionar operação ${operation.index + 1}: ${operation.summary}`}
          data-testid={`ai-patch-op-checkbox-${operation.index}`}
        />
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-foreground">
            {OPERATION_LABELS[operation.op]}
          </span>
          <Badge variant={rejected ? 'negative' : 'positive'}>
            {rejected ? (
              <XCircle aria-hidden="true" />
            ) : (
              <CheckCircle2 aria-hidden="true" />
            )}
            {rejected ? 'Rejeitada' : 'Válida'}
          </Badge>
          <span className="font-mono text-[11px] text-muted-foreground">
            {operation.op}
          </span>
        </div>

        <p className="text-sm text-muted-foreground">
          {display(operation.summary)}
        </p>

        {operation.affectedTickers.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            Ativos: {operation.affectedTickers.join(', ')}
          </p>
        ) : null}

        {operation.changes.length > 0 ? (
          <ul className="space-y-0.5">
            {operation.changes.map((change, changeIndex) => (
              <li
                key={`${operation.index}-change-${changeIndex}`}
                className="flex gap-1.5 text-xs text-positive"
              >
                <span aria-hidden="true">+</span>
                <span>{display(change)}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {operation.warnings.length > 0 ? (
          <ul className="space-y-0.5">
            {operation.warnings.map((warning, warningIndex) => (
              <li
                key={`${operation.index}-warning-${warningIndex}`}
                className="flex gap-1.5 text-xs text-warning"
              >
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                <span>{display(warning)}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {operation.error ? (
          <p className="flex gap-1.5 text-xs font-medium text-negative">
            <XCircle aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
            <span>{display(operation.error)}</span>
          </p>
        ) : null}
      </div>
    </li>
  );
}

interface PatchDiffBodyProps
  extends Omit<PatchDiffModalProps, 'open' | 'report' | 'onOpenChange'> {
  report: PatchDiffReport;
}

function PatchDiffBody({
  report,
  onApply,
  isApplying = false,
}: PatchDiffBodyProps) {
  const { zenMode } = useZenMode();
  const display = (text: string) => (zenMode ? redactMoneyText(text) : text);
  const [selected, setSelected] = React.useState<Set<number>>(
    () =>
      new Set(
        report.operations
          .filter((operation) => operation.status === 'VALID')
          .map((operation) => operation.index),
      ),
  );

  const toggleOperation = (index: number, checked: boolean) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(index);
      else next.delete(index);
      return next;
    });
  };

  const selectedIndexes = React.useMemo(
    () => Array.from(selected).sort((a, b) => a - b),
    [selected],
  );

  const { metrics } = report;
  const challengeDelta =
    metrics.completedChallengeCellsAfter - metrics.completedChallengeCellsBefore;

  return (
    <DialogContent
      data-testid="ai-patch-diff-modal"
      className="sm:max-w-3xl"
      aria-describedby="ai-patch-diff-description"
    >
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2">
          Revisar alterações do agente
          <Badge variant={report.isValid ? 'positive' : 'warning'}>
            {report.isValid ? 'Patch válido' : 'Revisar operações rejeitadas'}
          </Badge>
        </DialogTitle>
        <DialogDescription id="ai-patch-diff-description">
          {display(report.summary)}
        </DialogDescription>
        <p className="text-xs text-muted-foreground">
          Proposto por {report.authorAgent} · {report.validCount} válida(s) ·{' '}
          {report.rejectedCount} rejeitada(s)
        </p>
      </DialogHeader>

      {report.warnings.length > 0 ? (
        <div className="rounded-lg border border-warning/30 bg-warning-bg p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-warning">
            <AlertTriangle aria-hidden="true" className="size-3.5" />
            Alertas de integridade
          </p>
          <ul className="mt-1 space-y-0.5">
            {report.warnings.map((warning, index) => (
              <li key={index} className="text-xs text-warning">
                {display(warning)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <section aria-label="Impacto nos indicadores" className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">
          Impacto nos indicadores
        </h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <MetricRow
            label="Patrimônio total"
            before={metrics.totalEquityBefore}
            after={metrics.totalEquityAfter}
          />
          <MetricRow
            label="Caixinha"
            before={metrics.cashBalanceBefore}
            after={metrics.cashBalanceAfter}
          />
          <MetricRow
            label="Aporte líquido externo"
            before={metrics.netExternalCashFlowBefore}
            after={metrics.netExternalCashFlowAfter}
          />
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3">
            <span className="text-xs font-medium text-muted-foreground">
              Casas do Desafio concluídas
            </span>
            <span className="flex flex-wrap items-baseline gap-1.5 text-sm tabular-nums">
              <span className="text-muted-foreground">
                {metrics.completedChallengeCellsBefore}
              </span>
              <span aria-hidden="true" className="text-muted-foreground">
                →
              </span>
              <span className="font-semibold">
                {metrics.completedChallengeCellsAfter}
              </span>
              {challengeDelta !== 0 ? (
                <span
                  className={cn(
                    'text-xs font-medium',
                    challengeDelta > 0 ? 'text-positive' : 'text-negative',
                  )}
                >
                  {challengeDelta > 0 ? '+' : '−'}
                  {Math.abs(challengeDelta)}
                </span>
              ) : null}
            </span>
          </div>
        </div>
      </section>

      <section aria-label="Operações propostas" className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">
          Operações propostas ({report.operations.length})
        </h3>
        <ul className="space-y-2">
          {report.operations.map((operation) => (
            <OperationRow
              key={operation.index}
              operation={operation}
              checked={selected.has(operation.index)}
              onCheckedChange={(checked) =>
                toggleOperation(operation.index, checked)
              }
            />
          ))}
        </ul>
      </section>

      <DialogFooter className="gap-2 border-t border-border pt-4">
        <p className="mr-auto text-xs text-muted-foreground">
          {selectedIndexes.length} de {report.validCount} operação(ões) válida(s)
          selecionada(s)
        </p>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={isApplying}>
            Cancelar
          </Button>
        </DialogClose>
        <Button
          type="button"
          data-testid="ai-patch-apply-btn"
          disabled={selectedIndexes.length === 0 || isApplying}
          onClick={() => {
            void onApply(selectedIndexes);
          }}
        >
          {isApplying ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : null}
          {isApplying
            ? 'Aplicando...'
            : `Aplicar ${selectedIndexes.length} operação(ões)`}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/**
 * Human-in-the-loop review modal for `aportelab.patch.v1.json` dry-runs.
 * Each valid operation can be individually unchecked for partial application.
 */
export function PatchDiffModal({
  report,
  open,
  onOpenChange,
  onApply,
  isApplying = false,
}: PatchDiffModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {report ? (
        <PatchDiffBody
          key={report.patchId}
          report={report}
          onApply={onApply}
          isApplying={isApplying}
        />
      ) : null}
    </Dialog>
  );
}
