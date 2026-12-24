'use client';

import * as React from 'react';
import { CheckCircle2, Rocket, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ONBOARDING_DONE_KEY,
  useAppWorkspace,
} from '@/components/layout/AppWorkspaceProvider';
import type { AssetClass, GoalMode } from '@/lib/domain/types';
import { asDecimalString } from '@/lib/domain/types';
import { createEmptyPortfolioState } from '@/lib/storage/repository';
import {
  ASSET_CLASS_LABELS,
  createDefaultAsset,
  isValidTicker,
  moneyToInput,
  normalizeTickerInput,
  parseDecimalInput,
} from '@/components/transactions/utils';

export interface QuickStartWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComplete?: () => void;
}

const ASSET_CLASSES: AssetClass[] = [
  'STOCK',
  'FII',
  'ETF',
  'BDR',
  'FIXED_INCOME',
  'INTERNATIONAL',
  'CRYPTO',
];

/**
 * Lightweight scratch onboarding: portfolio name, goal mode, optional first
 * asset and optional 60-Aportes challenge. Saves straight to IndexedDB through
 * the shared portfolio repository (ACID + Zod validation).
 */
export function QuickStartWizard({
  open,
  onOpenChange,
  onComplete,
}: QuickStartWizardProps) {
  const { portfolio, markOnboardingDone } = useAppWorkspace();
  const [name, setName] = React.useState('Minha Carteira');
  const [goalMode, setGoalMode] = React.useState<GoalMode>('percentage');
  const [cycleTarget, setCycleTarget] = React.useState('');
  const [firstTicker, setFirstTicker] = React.useState('');
  const [firstAssetClass, setFirstAssetClass] = React.useState<AssetClass>('STOCK');
  const [enableChallenge, setEnableChallenge] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 120) {
      setError('Informe um nome de carteira com 1 a 120 caracteres.');
      return;
    }

    const ticker = normalizeTickerInput(firstTicker);
    if (ticker && !isValidTicker(ticker)) {
      setError('Ticker inválido. Use letras maiúsculas, números, ponto ou hífen (até 15 caracteres).');
      return;
    }

    let cycleTargetValue: string | null = null;
    if (goalMode === 'fixed_cycle' && cycleTarget.trim()) {
      const parsed = parseDecimalInput(cycleTarget);
      if (!parsed || !parsed.gt(0)) {
        setError('A meta do ciclo deve ser um valor positivo.');
        return;
      }
      cycleTargetValue = moneyToInput(parsed);
    }

    if (portfolio.isLoading) {
      setError('Aguarde o carregamento da carteira e tente novamente.');
      return;
    }

    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const next = createEmptyPortfolioState(trimmedName);
      next.portfolio = {
        ...next.portfolio,
        name: trimmedName,
        goalMode,
        updatedAt: now,
        ...(cycleTargetValue ? { cycleTargetAmount: asDecimalString(cycleTargetValue) } : {}),
      };

      if (ticker) {
        const asset = createDefaultAsset({
          ticker,
          assetClass: firstAssetClass,
          targetWeightPct: '100',
          priorityOrder: 1,
        });
        next.assets.push(asset);
      }

      if (enableChallenge) {
        next.challenge = {
          enabled: true,
          preset: '60_aportes',
          cycleNumber: 1,
          enforceFloorRule: true,
          cells: Array.from({ length: 60 }, (_, index) => ({
            id: index + 1,
            nominalValue: asDecimalString(String(index + 1)),
            status: 'OPEN' as const,
          })),
        };
      }

      const saved = await portfolio.saveState(next);
      if (!saved) {
        setError('Não foi possível salvar a carteira no armazenamento local.');
        return;
      }

      try {
        window.localStorage.setItem(ONBOARDING_DONE_KEY, 'true');
      } catch {
        // Handled by markOnboardingDone fallback when storage is unavailable.
      }
      markOnboardingDone();

      toast.success('Carteira criada e salva no dispositivo.');
      onOpenChange(false);
      onComplete?.();
    } catch {
      setError('Não foi possível salvar a carteira. Verifique os dados e tente novamente.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onOpenChange(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-start-title"
        data-testid="quick-start-wizard"
        className="my-6 w-full max-w-lg rounded-xl border border-border-subtle bg-surface p-5 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Rocket aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 id="quick-start-title" className="text-lg font-semibold tracking-tight">
              Começar minha carteira do zero
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Configure o essencial agora. Você poderá adicionar ativos, metas e
              lançamentos depois.
            </p>
          </div>
        </div>

        <form className="mt-5 space-y-4" onSubmit={(event) => void handleSubmit(event)}>
          <div className="space-y-1.5">
            <Label htmlFor="quick-start-name">Nome da carteira</Label>
            <Input
              id="quick-start-name"
              data-testid="quick-start-name-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              placeholder="Ex.: Carteira Principal"
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="quick-start-goal-mode">Modo de meta</Label>
            <select
              id="quick-start-goal-mode"
              data-testid="quick-start-goal-mode-select"
              value={goalMode}
              onChange={(event) => setGoalMode(event.target.value as GoalMode)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <option value="percentage">Percentual por ativo (rebalanceamento)</option>
              <option value="fixed_cycle">Ciclo fixo (meta por aporte)</option>
            </select>
          </div>

          {goalMode === 'fixed_cycle' ? (
            <div className="space-y-1.5">
              <Label htmlFor="quick-start-cycle-target">
                Meta do ciclo (opcional, em R$)
              </Label>
              <Input
                id="quick-start-cycle-target"
                data-testid="quick-start-cycle-target-input"
                value={cycleTarget}
                onChange={(event) => setCycleTarget(event.target.value)}
                inputMode="decimal"
                placeholder="Ex.: 500,00"
              />
            </div>
          ) : null}

          <fieldset className="rounded-lg border border-border-subtle p-3">
            <legend className="px-1 text-xs font-medium text-muted-foreground">
              Primeiro ativo (opcional)
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="quick-start-ticker">Ticker</Label>
                <Input
                  id="quick-start-ticker"
                  data-testid="quick-start-ticker-input"
                  value={firstTicker}
                  onChange={(event) => setFirstTicker(event.target.value.toUpperCase())}
                  placeholder="Ex.: ITSA4"
                  maxLength={15}
                  autoCapitalize="characters"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="quick-start-asset-class">Classe</Label>
                <select
                  id="quick-start-asset-class"
                  data-testid="quick-start-asset-class-select"
                  value={firstAssetClass}
                  onChange={(event) => setFirstAssetClass(event.target.value as AssetClass)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {ASSET_CLASSES.map((assetClass) => (
                    <option key={assetClass} value={assetClass}>
                      {ASSET_CLASS_LABELS[assetClass]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              O ativo entra com peso meta inicial de 100% e critério DCA (sem
              sugestão de compra).
            </p>
          </fieldset>

          <div className="flex items-start gap-2 rounded-lg border border-border-subtle p-3">
            <input
              id="quick-start-challenge"
              data-testid="quick-start-challenge-checkbox"
              type="checkbox"
              checked={enableChallenge}
              onChange={(event) => setEnableChallenge(event.target.checked)}
              className="mt-0.5 size-4 accent-primary"
            />
            <label
              htmlFor="quick-start-challenge"
              className="cursor-pointer text-sm"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <CheckCircle2 aria-hidden="true" className="size-4 text-primary" />
                Ativar Desafio 60 Aportes
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                Cria as 60 casas do ciclo inicial com valores nominais de 1 a 60.
              </span>
            </label>
          </div>

          {error ? (
            <p
              role="alert"
              data-testid="quick-start-error"
              className="rounded-md border border-negative/30 bg-negative-bg px-3 py-2 text-sm text-negative"
            >
              {error}
            </p>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              data-testid="quick-start-submit-btn"
              disabled={isSaving || portfolio.isLoading}
            >
              <ShieldCheck aria-hidden="true" className="size-4" />
              {isSaving ? 'Salvando...' : 'Criar carteira'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
