'use client';

import * as React from 'react';
import {
  CheckCircle2,
  FileUp,
  History,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { PatchDiffModal } from '@/components/shared/PatchDiffModal';
import { redactMoneyText } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useZenMode } from '@/hooks/useZenMode';
import { portfolioEvaluator } from '@/lib/finance';
import {
  ActionPatchSchema,
  type ActionPatch,
  type PatchDiffReport,
} from '@/lib/ai/patch-schema';
import { formatDateTimeIso } from '@/components/ai/utils';

const EXAMPLE_PLACEHOLDER = `{
  "schemaVersion": 4,
  "kind": "aportelab.patch",
  "patchId": "exemplo-aporte-001",
  "createdAt": "2026-12-24T12:00:00Z",
  "authorAgent": "SeuAgente/Modelo",
  "summary": "Registra um aporte fictício",
  "operations": []
}`;

function readJsonFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('file read failed'));
    reader.readAsText(file);
  });
}

export interface ActionPatchPanelProps {
  incomingPatchJson?: string | null;
  onIncomingPatchConsumed?: () => void;
}

export function ActionPatchPanel({
  incomingPatchJson,
  onIncomingPatchConsumed,
}: ActionPatchPanelProps = {}) {
  const { portfolio, market } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const state = portfolio.state;

  const [patchText, setPatchText] = React.useState('');
  const [lastIncomingPatch, setLastIncomingPatch] = React.useState<string | null>(
    null,
  );
  const [error, setError] = React.useState<string | null>(null);
  const [report, setReport] = React.useState<PatchDiffReport | null>(null);
  const [activePatch, setActivePatch] = React.useState<ActionPatch | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [isApplying, setIsApplying] = React.useState(false);

  if (
    incomingPatchJson &&
    incomingPatchJson.trim().length > 0 &&
    incomingPatchJson !== lastIncomingPatch
  ) {
    setLastIncomingPatch(incomingPatchJson);
    setPatchText(incomingPatchJson);
    setError(null);
    setReport(null);
    setActivePatch(null);
  }

  React.useEffect(() => {
    if (!incomingPatchJson || incomingPatchJson.trim().length === 0) return;
    onIncomingPatchConsumed?.();
  }, [incomingPatchJson, onIncomingPatchConsumed]);

  const appliedPatches = React.useMemo(() => {
    if (!state) return [];
    return [...state.appliedPatches].sort((a, b) =>
      b.appliedAt.localeCompare(a.appliedAt),
    );
  }, [state]);

  function handleSimulate() {
    setError(null);
    const trimmed = patchText.trim();
    if (!trimmed) {
      setError('Cole o JSON de um Action Patch ou carregue um arquivo .json.');
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      setError('JSON inválido. Verifique a sintaxe e tente novamente.');
      return;
    }

    const parsed = ActionPatchSchema.safeParse(parsedJson);
    if (!parsed.success) {
      const details = parsed.error.issues
        .slice(0, 6)
        .map((issue) => {
          const path = issue.path.length > 0 ? issue.path.map(String).join('.') : '(raiz)';
          return `${path}: ${issue.message}`;
        })
        .join(' · ');
      const extra =
        parsed.error.issues.length > 6
          ? ` (+${parsed.error.issues.length - 6} problemas)`
          : '';
      setError(`Action Patch inválido pelo schema v4: ${details}${extra}`);
      return;
    }

    try {
      const simulated = portfolio.simulatePatch(
        parsed.data,
        portfolioEvaluator,
        { market: market.context },
      );
      if (!simulated) {
        setError('Não foi possível simular o Action Patch sobre a carteira atual.');
        return;
      }
      setActivePatch(parsed.data);
      setReport(simulated);
      setModalOpen(true);
    } catch {
      setError('Não foi possível simular o Action Patch. Revise as operações e tente novamente.');
    }
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await readJsonFileAsText(file);
      setPatchText(text);
      toast.success('Arquivo carregado no campo do Action Patch.');
    } catch {
      setError('Não foi possível ler o arquivo selecionado.');
    } finally {
      input.value = '';
    }
  }

  async function handleApply(selectedIndexes: number[]) {
    if (!activePatch || !report || isApplying) return;
    setIsApplying(true);
    setError(null);
    try {
      const result = await portfolio.applyPatch(
        activePatch,
        portfolioEvaluator,
        { selectedIndexes, market: market.context },
      );
      if (result?.persisted) {
        setModalOpen(false);
        setReport(null);
        toast.success('Action Patch aplicado com sucesso.', {
          action: {
            label: 'Desfazer',
            onClick: () => {
              void portfolio.undo().then((restored) => {
                if (restored) toast.success('Aplicação do patch desfeita.');
              });
            },
          },
        });
        return;
      }
      if (result?.report) setReport(result.report);
      setModalOpen(false);
      setError(
        'Não foi possível aplicar as operações selecionadas. Revise o relatório de simulação e tente novamente.',
      );
      toast.error('Não foi possível aplicar o Action Patch.');
    } catch {
      setModalOpen(false);
      setError('Não foi possível aplicar o Action Patch.');
      toast.error('Não foi possível aplicar o Action Patch.');
    } finally {
      setIsApplying(false);
    }
  }

  if (!state) return null;

  return (
    <section
      aria-labelledby="action-patch-title"
      data-testid="ai-action-patch-panel"
      className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning-bg text-warning">
            <Play aria-hidden="true" className="size-4" />
          </span>
          <div>
            <h2
              id="action-patch-title"
              className="text-base font-semibold tracking-tight sm:text-lg"
            >
              2. Aplicar Ações de um Agente
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Cole ou envie um arquivo <code className="rounded bg-muted px-1">aportelab.patch.v4.json</code>.
              Nada é alterado antes de você simular, revisar o diff e confirmar.
            </p>
          </div>
        </div>
        <Badge variant="outline">Revisão humana obrigatória</Badge>
      </div>

      <div className="mt-4 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="ai-patch-textarea">
            JSON do Action Patch (aportelab.patch.v4.json)
          </Label>
          <Textarea
            id="ai-patch-textarea"
            data-testid="ai-patch-textarea"
            value={patchText}
            onChange={(event) => setPatchText(event.target.value)}
            rows={9}
            spellCheck={false}
            placeholder={EXAMPLE_PLACEHOLDER}
            className="font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="ai-patch-file">Enviar arquivo .json</Label>
            <div className="flex items-center gap-2">
              <label
                htmlFor="ai-patch-file"
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm font-medium shadow-xs transition-colors hover:bg-accent"
              >
                <Upload aria-hidden="true" className="size-4" />
                Escolher arquivo .json
              </label>
              <input
                id="ai-patch-file"
                data-testid="ai-patch-file-input"
                type="file"
                accept=".json,application/json"
                onChange={(event) => void handleFileUpload(event)}
                className="sr-only"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              data-testid="ai-patch-validate-btn"
              onClick={handleSimulate}
              disabled={isApplying}
            >
              <FileUp aria-hidden="true" className="size-4" />
              Simular e Revisar Mudanças
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPatchText('');
                setLastIncomingPatch(null);
                setError(null);
                setReport(null);
                setActivePatch(null);
              }}
              disabled={isApplying}
              data-testid="ai-patch-clear-btn"
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Limpar
            </Button>
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            data-testid="ai-patch-error"
            className="rounded-md border border-negative/30 bg-negative-bg px-3 py-2 text-sm text-negative"
          >
            {error}
          </p>
        ) : null}
      </div>

      <div className="mt-5 border-t border-border-subtle pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <History aria-hidden="true" className="size-4 text-muted-foreground" />
            Patches aplicados recentemente
          </h3>
          <Badge variant="neutral">{appliedPatches.length} registro(s)</Badge>
        </div>
        {appliedPatches.length === 0 ? (
          <p
            data-testid="ai-applied-patches-empty"
            className="mt-2 text-sm text-muted-foreground"
          >
            Nenhum Action Patch aplicado ainda.
          </p>
        ) : (
          <ul
            data-testid="ai-applied-patches-log"
            className="mt-2 space-y-2"
          >
            {appliedPatches.slice(0, 12).map((record) => (
              <li
                key={`${record.patchId}-${record.appliedAt}`}
                className="rounded-lg border border-border-subtle bg-background p-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <CheckCircle2 aria-hidden="true" className="size-4 text-positive" />
                  <span className="font-medium">{record.authorAgent}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTimeIso(record.appliedAt)}
                  </span>
                  <Badge variant="outline">
                    {record.operationCount} operação(ões)
                  </Badge>
                </div>
                <p className="mt-1 break-words text-xs text-muted-foreground">
                  {zenMode ? redactMoneyText(record.summary) : record.summary}
                </p>
                <p className="mt-1 break-all text-[11px] text-muted-foreground">
                  patchId: {record.patchId} · índices:{' '}
                  {record.appliedOperationIndexes.join(', ') || '—'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <PatchDiffModal
        report={report}
        open={modalOpen}
        onOpenChange={(open) => {
          if (!isApplying) setModalOpen(open);
        }}
        onApply={handleApply}
        isApplying={isApplying}
      />
    </section>
  );
}

export default ActionPatchPanel;
