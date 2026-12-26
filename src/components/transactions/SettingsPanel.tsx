'use client';

import * as React from 'react';
import {
  AlertTriangle,
  DatabaseBackup,
  Download,
  Info,
  RotateCcw,
  Save,
  ShieldAlert,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { clearLocalProfile } from '@/components/onboarding/local-profile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { asDecimalString, type GoalMode } from '@/lib/domain/types';
import {
  cloneState,
  formatDateTimePtBr,
  moneyToInput,
  parseDecimalInput,
} from './utils';

export function SettingsPanel() {
  const { portfolio, openBackupModal, clearOnboardingDone } = useAppWorkspace();
  const state = portfolio.state;

  const [name, setName] = React.useState(state?.portfolio.name ?? 'Minha Carteira');
  const [goalMode, setGoalMode] = React.useState<GoalMode>(
    state?.portfolio.goalMode ?? 'percentage',
  );
  const [cycleTarget, setCycleTarget] = React.useState(
    state?.portfolio.cycleTargetAmount ?? '',
  );
  const [toleranceBandPct, setToleranceBandPct] = React.useState(
    state?.portfolio.toleranceBandPct ?? '3',
  );
  const [settingsError, setSettingsError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isResetOpen, setIsResetOpen] = React.useState(false);
  const [isResetting, setIsResetting] = React.useState(false);

  const portfolioName = state?.portfolio.name;
  const portfolioGoalMode = state?.portfolio.goalMode;
  const portfolioCycleTarget = state?.portfolio.cycleTargetAmount;
  const portfolioTolerance = state?.portfolio.toleranceBandPct;

  const portfolioSignature = `${portfolioName ?? ''}|${portfolioGoalMode ?? ''}|${portfolioCycleTarget ?? ''}|${portfolioTolerance ?? ''}`;
  const [syncedSignature, setSyncedSignature] = React.useState(portfolioSignature);

  if (state && portfolioSignature !== syncedSignature) {
    setSyncedSignature(portfolioSignature);
    setName(portfolioName ?? 'Minha Carteira');
    setGoalMode(portfolioGoalMode ?? 'percentage');
    setCycleTarget(portfolioCycleTarget ?? '');
    setToleranceBandPct(portfolioTolerance ?? '3');
  }

  const isClient = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const { pwaAdvisory, browserLabel } = React.useMemo(() => {
    if (!isClient || typeof window === 'undefined') {
      return { pwaAdvisory: false, browserLabel: 'navegador' };
    }
    const nav = navigator as Navigator & { standalone?: boolean };
    const userAgent = nav.userAgent ?? '';
    const isIos =
      /iPad|iPhone|iPod/.test(userAgent) ||
      (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    const isSafari =
      isIos || /^((?!chrome|android|crios|fxios).)*safari/i.test(userAgent);
    let standalone = nav.standalone === true;
    try {
      standalone =
        standalone ||
        window.matchMedia('(display-mode: standalone)').matches;
    } catch {
      // matchMedia unavailable in some test environments.
    }
    return {
      browserLabel: isIos ? 'iOS/Safari' : isSafari ? 'Safari' : 'navegador',
      pwaAdvisory: isSafari && !standalone,
    };
  }, [isClient]);

  if (!state) return null;

  async function handleSaveSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSettingsError(null);
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > 120) {
      setSettingsError('Informe um nome de carteira com 1 a 120 caracteres.');
      return;
    }
    if (!isValidTolerance()) return;

    const targetParsed = cycleTarget.trim() ? parseDecimalInput(cycleTarget) : null;
    if (targetParsed && !targetParsed.gt(0)) {
      setSettingsError('A meta do ciclo deve ser um valor positivo.');
      return;
    }

    const tolerance = parseDecimalInput(toleranceBandPct);
    if (!tolerance) {
      setSettingsError('A banda de tolerância deve ser um número maior ou igual a zero.');
      return;
    }

    if (!state) {
      setSettingsError('Carteira ainda não carregada.');
      return;
    }

    setIsSaving(true);
    try {
      const draft = cloneState(state);
      draft.portfolio.name = trimmedName;
      draft.portfolio.goalMode = goalMode;
      draft.portfolio.toleranceBandPct = asDecimalString(
        tolerance.toDecimalPlaces(4).toFixed(),
      );
      draft.portfolio.updatedAt = new Date().toISOString();
      if (goalMode === 'fixed_cycle' && targetParsed) {
        draft.portfolio.cycleTargetAmount = asDecimalString(moneyToInput(targetParsed));
      } else {
        delete draft.portfolio.cycleTargetAmount;
      }

      const saved = await portfolio.saveState(draft);
      if (!saved) {
        setSettingsError('Não foi possível salvar as configurações.');
        return;
      }
      toast.success('Configurações da carteira salvas.', {
        action: {
          label: 'Desfazer',
          onClick: () => {
            void portfolio.undo().then((restored) => {
              if (restored) toast.success('Alteração desfeita.');
            });
          },
        },
      });
    } catch {
      setSettingsError('Não foi possível salvar as configurações.');
    } finally {
      setIsSaving(false);
    }
  }

  function isValidTolerance(): boolean {
    if (!parseDecimalInput(toleranceBandPct)) {
      setSettingsError('A banda de tolerância deve ser um número maior ou igual a zero.');
      return false;
    }
    return true;
  }

  async function handleConfirmReset() {
    if (isResetting) return;
    setIsResetting(true);
    try {
      const saved = await portfolio.resetPortfolio();
      if (!saved) {
        toast.error('Não foi possível redefinir a carteira.');
        return;
      }
      clearOnboardingDone();
      clearLocalProfile();
      setIsResetOpen(false);
      toast.success('Carteira redefinida para o estado inicial.');
    } catch {
      toast.error('Não foi possível redefinir a carteira.');
    } finally {
      setIsResetting(false);
    }
  }

  const lastBackupLabel = portfolio.backupStatus?.lastExportedAt
    ? formatDateTimePtBr(portfolio.backupStatus.lastExportedAt)
    : 'Nenhum backup registrado';

  return (
    <div className="space-y-4" data-testid="settings-panel">
      <section
        aria-labelledby="portfolio-settings-title"
        className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Save aria-hidden="true" className="size-4" />
          </span>
          <div>
            <h2
              id="portfolio-settings-title"
              className="text-base font-semibold tracking-tight sm:text-lg"
            >
              Configurações da carteira
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Nome e padrões de meta usados pelo app e pelo Context Pack.
            </p>
          </div>
        </div>

        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => void handleSaveSettings(event)}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="settings-portfolio-name">Nome da carteira</Label>
              <Input
                id="settings-portfolio-name"
                data-testid="settings-name-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={120}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settings-goal-mode">Modo de meta</Label>
              <select
                id="settings-goal-mode"
                data-testid="settings-goal-mode-select"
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
                <Label htmlFor="settings-cycle-target">Meta do ciclo (R$, opcional)</Label>
                <Input
                  id="settings-cycle-target"
                  data-testid="settings-cycle-target-input"
                  value={cycleTarget}
                  onChange={(event) => setCycleTarget(event.target.value)}
                  inputMode="decimal"
                  placeholder="Ex.: 500,00"
                />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="settings-tolerance">Banda de tolerância (%)</Label>
              <Input
                id="settings-tolerance"
                data-testid="settings-tolerance-input"
                value={toleranceBandPct}
                onChange={(event) => setToleranceBandPct(event.target.value)}
                inputMode="decimal"
                placeholder="3"
              />
            </div>
          </div>

          {settingsError ? (
            <p
              role="alert"
              data-testid="settings-error"
              className="rounded-md border border-negative/30 bg-negative-bg px-3 py-2 text-sm text-negative"
            >
              {settingsError}
            </p>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={isSaving}
              data-testid="settings-save-btn"
            >
              <Save aria-hidden="true" className="size-4" />
              {isSaving ? 'Salvando…' : 'Salvar configurações'}
            </Button>
          </div>
        </form>
      </section>

      <section
        id="backup"
        aria-labelledby="backup-settings-title"
        data-testid="settings-backup-section"
        className="scroll-mt-24 rounded-xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-positive-bg text-positive">
            <DatabaseBackup aria-hidden="true" className="size-4" />
          </span>
          <div>
            <h2
              id="backup-settings-title"
              className="text-base font-semibold tracking-tight sm:text-lg"
            >
              Backup &amp; Restauração
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Exporte um envelope JSON versionado e validado por checksum para
              guardar ou restaurar sua carteira.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            data-testid="open-backup-modal-btn"
            onClick={() => openBackupModal()}
          >
            <Download aria-hidden="true" className="size-4" />
            Backup &amp; Restauração (Exportar / Importar JSON)
          </Button>
          <Badge variant="outline">Último backup: {lastBackupLabel}</Badge>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          A exportação de backup preserva os valores reais mesmo com o Zen Mode
          ativo. Este botão não sincroniza automaticamente com ferramentas externas
          ou backup local: use o arquivo exportado com seu conector local ou com a
          vinculação opcional em Arquivo Local na Central de IA.
        </p>
      </section>

      <section
        aria-labelledby="pwa-advisory-title"
        data-testid="pwa-persistence-advisory"
        className={
          pwaAdvisory
            ? 'rounded-xl border border-warning/30 bg-warning-bg p-4 text-warning'
            : 'rounded-xl border border-border-subtle bg-surface p-4'
        }
      >
        <div className="flex items-start gap-2.5">
          {pwaAdvisory ? (
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          ) : (
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
          )}
          <div>
            <h2 id="pwa-advisory-title" className="text-sm font-semibold">
              {pwaAdvisory
                ? `Atenção à persistência no ${browserLabel} fora do modo instalado`
                : 'Persistência local e PWA'}
            </h2>
            <p className="mt-1 text-xs leading-relaxed opacity-90">
              Seus dados ficam no IndexedDB deste dispositivo. Em Safari/iOS,
              quando o app não está instalado como PWA na tela de início, o
              navegador pode remover o armazenamento local após cerca de 7 dias
              sem uso. Instale o AporteLab como PWA e exporte backups JSON
              regularmente para não perder seus dados.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="reset-portfolio-title"
        data-testid="reset-portfolio-section"
        className="rounded-xl border border-negative/30 bg-surface p-4 shadow-sm sm:p-5"
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-negative-bg text-negative">
            <ShieldAlert aria-hidden="true" className="size-4" />
          </span>
          <div>
            <h2
              id="reset-portfolio-title"
              className="text-base font-semibold tracking-tight sm:text-lg"
            >
              Redefinir carteira
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Remove ativos, ordens, proventos, Caixinha, metas e patches
              aplicados, voltando a uma carteira vazia. Exporte um backup antes
              se quiser guardar o histórico.
            </p>
            <Button
              type="button"
              variant="destructive"
              className="mt-3"
              data-testid="reset-portfolio-btn"
              onClick={() => setIsResetOpen(true)}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Redefinir carteira
            </Button>
          </div>
        </div>
      </section>

      {isResetOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isResetting) {
              setIsResetOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-confirm-title"
            data-testid="reset-confirm-modal"
            className="w-full max-w-md rounded-xl border border-negative/30 bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="reset-confirm-title" className="text-base font-semibold">
                Confirmar redefinição da carteira?
              </h2>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Fechar confirmação"
                onClick={() => setIsResetOpen(false)}
                disabled={isResetting}
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Esta ação apaga permanentemente todos os dados desta carteira no
              dispositivo e não pode ser desfeita pelo botão Desfazer. Recomendamos
              exportar um backup JSON antes de continuar.
            </p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsResetOpen(false)}
                disabled={isResetting}
                data-testid="cancel-reset-btn"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void handleConfirmReset()}
                disabled={isResetting}
                data-testid="confirm-reset-btn"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                {isResetting ? 'Redefinindo…' : 'Confirmar redefinição'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default SettingsPanel;
