'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { ZenInput } from '@/components/shared/ZenInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type {
  IncomeOriginKind,
  IncomeSource,
  IncomeWaterfall,
  PiggyBank,
  PortfolioState,
} from '@/lib/domain/types';
import {
  ORIGIN_LABELS,
  buildWaterfallStepsFromDraft,
  makeId,
  type WaterfallDraftStep,
} from './monthly-planning-helpers';

interface WaterfallsSectionProps {
  waterfalls: IncomeWaterfall[];
  incomeSources: IncomeSource[];
  activeBanks: PiggyBank[];
  piggyBankNameById: Map<string, string>;
  onUpdateState: (updater: (current: PortfolioState) => PortfolioState) => Promise<void>;
  selectedWaterfallId: string;
  setSelectedWaterfallId: React.Dispatch<React.SetStateAction<string>>;
}

export function WaterfallsSection({
  waterfalls,
  incomeSources,
  activeBanks,
  piggyBankNameById,
  onUpdateState,
  selectedWaterfallId,
  setSelectedWaterfallId,
}: WaterfallsSectionProps) {
  const [wfEditorOpen, setWfEditorOpen] = React.useState(false);
  const [editingWaterfallId, setEditingWaterfallId] = React.useState<string | null>(null);
  const [wfName, setWfName] = React.useState('');
  const [wfOriginKind, setWfOriginKind] = React.useState<IncomeOriginKind>('FIXED_RECURRING');
  const [wfIncomeSourceId, setWfIncomeSourceId] = React.useState('');
  const [wfSteps, setWfSteps] = React.useState<WaterfallDraftStep[]>([]);

  const openCreateWaterfall = () => {
    const defaultBankId = activeBanks[0]?.id ?? '';
    setEditingWaterfallId(null);
    setWfName('');
    setWfOriginKind('FIXED_RECURRING');
    setWfIncomeSourceId('');
    setWfSteps([
      {
        id: makeId('wfstep'),
        label: 'Etapa 1',
        targetPiggyBankId: defaultBankId,
        targetAmount: '',
        isRemainder: true,
      },
    ]);
    setWfEditorOpen(true);
  };

  const openEditWaterfall = (wf: IncomeWaterfall) => {
    setEditingWaterfallId(wf.id);
    setWfName(wf.name);
    setWfOriginKind(wf.originKind);
    setWfIncomeSourceId(wf.incomeSourceId ?? '');
    setWfSteps(
      [...wf.steps]
        .sort((a, b) => a.priority - b.priority)
        .map((step) => ({
          id: step.id,
          label: step.label,
          targetPiggyBankId: step.targetPiggyBankId,
          targetAmount: step.targetAmount ?? '',
          isRemainder: Boolean(step.isRemainder),
        })),
    );
    setWfEditorOpen(true);
  };

  const closeWaterfallEditor = () => {
    setWfEditorOpen(false);
    setEditingWaterfallId(null);
    setWfName('');
    setWfSteps([]);
  };

  const addDraftStep = () => {
    setWfSteps((prev) => [
      ...prev,
      {
        id: makeId('wfstep'),
        label: `Etapa ${prev.length + 1}`,
        targetPiggyBankId: activeBanks[0]?.id ?? '',
        targetAmount: '',
        isRemainder: false,
      },
    ]);
  };

  const moveDraftStep = (index: number, direction: -1 | 1) => {
    setWfSteps((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const currentItem = next[index];
      const swapItem = next[target];
      if (!currentItem || !swapItem) return prev;
      next[index] = swapItem;
      next[target] = currentItem;
      return next;
    });
  };

  const handleSaveWaterfall = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = wfName.trim();
    if (!trimmedName) {
      toast.error('Informe o nome da cascata.');
      return;
    }
    if (wfSteps.length === 0) {
      toast.error('Adicione pelo menos uma etapa à cascata.');
      return;
    }

    const remainderIndexes = wfSteps
      .map((draft, idx) => (draft?.isRemainder ? idx : -1))
      .filter((idx) => idx >= 0);
    if (remainderIndexes.length > 1) {
      toast.error('Marque "Recebe o restante" em no máximo uma etapa da cascata.');
      return;
    }
    if (
      remainderIndexes.length === 1 &&
      remainderIndexes[0] !== wfSteps.length - 1
    ) {
      toast.error('A etapa marcada como "Recebe o restante" deve ficar por último na ordem de prioridade.');
      return;
    }

    const result = buildWaterfallStepsFromDraft(wfSteps);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    const steps = result.steps;

    const targetId = editingWaterfallId ?? makeId('wf');

    await onUpdateState((current) => {
      const existing = current.monthlyPlanning.waterfalls.find(
        (wf) => wf.id === targetId,
      );
      const nextWaterfall: IncomeWaterfall = {
        ...(existing ?? {}),
        id: targetId,
        name: trimmedName,
        originKind: wfOriginKind,
        steps,
        active: existing ? existing.active : true,
      };
      if (wfIncomeSourceId) {
        nextWaterfall.incomeSourceId = wfIncomeSourceId;
      } else {
        delete nextWaterfall.incomeSourceId;
      }
      return {
        ...current,
        monthlyPlanning: {
          ...current.monthlyPlanning,
          waterfalls: existing
            ? current.monthlyPlanning.waterfalls.map((wf) =>
                wf.id === targetId ? nextWaterfall : wf,
              )
            : [...current.monthlyPlanning.waterfalls, nextWaterfall],
        },
      };
    });

    setSelectedWaterfallId(targetId);
    closeWaterfallEditor();
    toast.success(editingWaterfallId ? 'Cascata atualizada.' : 'Cascata criada.');
  };

  const handleDeleteWaterfall = async (wf: IncomeWaterfall) => {
    await onUpdateState((current) => ({
      ...current,
      monthlyPlanning: {
        ...current.monthlyPlanning,
        waterfalls: current.monthlyPlanning.waterfalls.filter((item) => item.id !== wf.id),
      },
    }));
    if (selectedWaterfallId === wf.id) {
      setSelectedWaterfallId('');
    }
    toast.success('Cascata removida.');
  };

  return (
    <section
      data-testid="waterfall-crud-section"
      className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Wallet aria-hidden="true" className="size-4 text-primary" />
            Cascatas de Prioridade
            <GlossaryHelp termKey="cascata_prioridade" />
          </h3>
          <p className="text-xs text-muted-foreground">
            Defina a ordem de preenchimento dos cofrinhos quando uma receita entrar.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="create-waterfall-btn"
          onClick={openCreateWaterfall}
        >
          <Plus aria-hidden="true" className="size-3.5" />
          Nova cascata
        </Button>
      </div>

      {waterfalls.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Nenhuma cascata configurada. Crie uma para distribuir receitas em 1 clique.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {waterfalls.map((wf) => (
            <div
              key={wf.id}
              data-testid={`waterfall-card-${wf.id}`}
              className="space-y-2 rounded-lg border border-border bg-muted/20 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{wf.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Origem: {ORIGIN_LABELS[wf.originKind]} · {wf.steps.length} etapa(s)
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    data-testid={`edit-waterfall-${wf.id}`}
                    aria-label={`Editar cascata ${wf.name}`}
                    onClick={() => openEditWaterfall(wf)}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7 text-muted-foreground hover:text-negative"
                    data-testid={`delete-waterfall-${wf.id}`}
                    aria-label={`Excluir cascata ${wf.name}`}
                    onClick={() => void handleDeleteWaterfall(wf)}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                  </Button>
                </div>
              </div>
              <ol className="space-y-1 text-xs">
                {[...wf.steps]
                  .sort((a, b) => a.priority - b.priority)
                  .map((step) => (
                    <li
                      key={step.id}
                      className="flex flex-wrap items-center justify-between gap-1 text-muted-foreground"
                    >
                      <span className="text-foreground">
                        <span className="font-mono text-muted-foreground">#{step.priority}</span>{' '}
                        {step.label} →{' '}
                        <strong>
                          {piggyBankNameById.get(step.targetPiggyBankId) ?? step.targetPiggyBankId}
                        </strong>
                      </span>
                      <span className="font-medium text-foreground">
                        {step.isRemainder ? (
                          'Restante'
                        ) : step.targetAmount ? (
                          <MoneyValue value={step.targetAmount} kind="currency" />
                        ) : (
                          '—'
                        )}
                      </span>
                    </li>
                  ))}
              </ol>
            </div>
          ))}
        </div>
      )}

      {wfEditorOpen ? (
        <form
          onSubmit={(e) => void handleSaveWaterfall(e)}
          data-testid="waterfall-editor-form"
          className="space-y-3 rounded-lg border border-primary/40 bg-background p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">
              {editingWaterfallId ? 'Editar cascata' : 'Nova cascata de prioridades'}
            </p>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-7"
              aria-label="Cancelar edição de cascata"
              onClick={closeWaterfallEditor}
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="wf-editor-name" className="text-xs">
                Nome da cascata
              </Label>
              <Input
                id="wf-editor-name"
                data-testid="waterfall-name-input"
                value={wfName}
                onChange={(e) => setWfName(e.target.value)}
                placeholder="Ex.: Salário Mensal"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wf-editor-origin" className="text-xs">
                Tipo de origem
              </Label>
              <select
                id="wf-editor-origin"
                value={wfOriginKind}
                onChange={(e) => setWfOriginKind(e.target.value as IncomeOriginKind)}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                <option value="FIXED_RECURRING">Renda fixa</option>
                <option value="EXTRA_VARIABLE">Renda extra</option>
                <option value="YIELD">Rendimento</option>
                <option value="TRANSFER">Transferência</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="wf-editor-source" className="text-xs">
                Fonte vinculada (opcional)
              </Label>
              <select
                id="wf-editor-source"
                value={wfIncomeSourceId}
                onChange={(e) => setWfIncomeSourceId(e.target.value)}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                <option value="">Sem vínculo específico</option>
                {incomeSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">Etapas (ordem de prioridade)</Label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                data-testid="add-waterfall-step-btn"
                onClick={addDraftStep}
              >
                <Plus aria-hidden="true" className="size-3.5" />
                Adicionar etapa
              </Button>
            </div>

            {wfSteps.map((step, index) => (
              <div
                key={step.id}
                className="grid grid-cols-1 gap-2 rounded-md border border-border bg-muted/20 p-2 sm:grid-cols-[auto_1fr_1fr_120px_auto_auto] sm:items-end"
              >
                <div className="flex items-center gap-1">
                  <span className="w-6 font-mono text-xs font-semibold text-muted-foreground">
                    #{index + 1}
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label={`Subir prioridade da etapa ${index + 1}`}
                    disabled={index === 0}
                    onClick={() => moveDraftStep(index, -1)}
                  >
                    <ArrowUp aria-hidden="true" className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    aria-label={`Descer prioridade da etapa ${index + 1}`}
                    disabled={index === wfSteps.length - 1}
                    onClick={() => moveDraftStep(index, 1)}
                  >
                    <ArrowDown aria-hidden="true" className="size-3.5" />
                  </Button>
                </div>

                <div className="space-y-1">
                  <Label htmlFor={`step-label-${step.id}`} className="text-[11px]">
                    Descrição
                  </Label>
                  <Input
                    id={`step-label-${step.id}`}
                    value={step.label}
                    onChange={(e) =>
                      setWfSteps((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, label: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder="Ex.: Custos fixos"
                    className="h-8 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor={`step-bank-${step.id}`} className="text-[11px]">
                    Cofrinho destino
                  </Label>
                  <select
                    id={`step-bank-${step.id}`}
                    value={step.targetPiggyBankId}
                    onChange={(e) =>
                      setWfSteps((prev) =>
                        prev.map((item, i) =>
                          i === index
                            ? { ...item, targetPiggyBankId: e.target.value }
                            : item,
                        ),
                      )
                    }
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                  >
                    {activeBanks.map((pb) => (
                      <option key={pb.id} value={pb.id}>
                        {pb.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label htmlFor={`step-amt-${step.id}`} className="text-[11px]">
                    Alvo (R$)
                  </Label>
                  <ZenInput
                    id={`step-amt-${step.id}`}
                    sensitive
                    value={step.targetAmount}
                    disabled={step.isRemainder}
                    onChange={(e) =>
                      setWfSteps((prev) =>
                        prev.map((item, i) =>
                          i === index ? { ...item, targetAmount: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={step.isRemainder ? 'Restante' : '500.00'}
                    className="h-8 text-xs"
                  />
                </div>

                <label className="flex h-8 cursor-pointer items-center gap-1.5 text-[11px] text-foreground">
                  <input
                    type="checkbox"
                    checked={step.isRemainder}
                    onChange={(e) =>
                      setWfSteps((prev) =>
                        prev.map((item, i) =>
                          i === index
                            ? { ...item, isRemainder: e.target.checked }
                            : item,
                        ),
                      )
                    }
                  />
                  Restante
                </label>

                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-negative"
                  aria-label={`Remover etapa ${index + 1}`}
                  disabled={wfSteps.length <= 1}
                  onClick={() =>
                    setWfSteps((prev) => prev.filter((_, i) => i !== index))
                  }
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={closeWaterfallEditor}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" data-testid="save-waterfall-btn">
              {editingWaterfallId ? 'Salvar alterações' : 'Criar cascata'}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
