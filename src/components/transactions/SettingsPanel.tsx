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
  Sliders,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { NAV_ITEMS } from '@/components/layout/nav-items';
import { useExperienceMode } from '@/hooks/useExperienceMode';
import { cn } from '@/lib/utils';
import {
  getLocalProfile,
  saveLocalProfile,
  hashPinSha256,
  clearLocalProfile,
} from '@/components/onboarding/local-profile';
import { EncryptedBackupControls } from './EncryptedBackupControls';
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

  // Personalization fields
  const uiPrefs = state?.portfolio.uiPreferences;
  const [hiddenNavIds, setHiddenNavIds] = React.useState<string[]>(
    uiPrefs?.hiddenNavIds ?? [],
  );
  const [hiddenHomeWidgets, setHiddenHomeWidgets] = React.useState<string[]>(
    uiPrefs?.hiddenHomeWidgets ?? [],
  );
  const [goalsLayout, setGoalsLayout] = React.useState<'cards' | 'grid' | 'list'>(
    uiPrefs?.goalsLayout ?? 'cards',
  );
  const [walletLayout, setWalletLayout] = React.useState<'cards' | 'table' | 'grid'>(
    uiPrefs?.walletLayout ?? 'cards',
  );
  const [homeGoalDisplay, setHomeGoalDisplay] = React.useState<'value' | 'shares' | 'both'>(
    uiPrefs?.homeGoalDisplay ?? 'value',
  );

  // Perfil de experiência (Essencial | Intermediário | Completo)
  const { mode: experienceMode, setMode: setExperienceMode } = useExperienceMode();

  const EXPERIENCE_MODES: ReadonlyArray<{
    id: 'essential' | 'intermediate' | 'complete';
    label: string;
    description: string;
  }> = [
    {
      id: 'essential',
      label: 'Essencial',
      description: 'Só o necessário: resumos limpos (Quanto tenho, Quanto rendeu, Quanto falta, Quanto recebo por mês) sem jargões avançados.',
    },
    {
      id: 'intermediate',
      label: 'Intermediário',
      description: 'Padrão equilibrado: critérios de teto, pesos-alvo, datas e detalhes. É o comportamento atual do app.',
    },
    {
      id: 'complete',
      label: 'Completo',
      description: 'Analítico: todas as colunas avançadas liberadas com atalhos de personalização rápida (Essencial / Padrão / Tudo).',
    },
  ];

  // Local profile & PIN
  const [ownerDisplayName, setOwnerDisplayName] = React.useState(
    state?.portfolio.ownerDisplayName ?? '',
  );
  const [ownerEmailLocal, setOwnerEmailLocal] = React.useState(
    state?.portfolio.ownerEmailLocal ?? '',
  );
  const [newPin, setNewPin] = React.useState('');
  const [confirmPin, setConfirmPin] = React.useState('');
  const [pinMessage, setPinMessage] = React.useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const [hasLocalPin, setHasLocalPin] = React.useState<boolean>(() => {
    const profile = getLocalProfile();
    return Boolean(profile?.hasLocalLock && profile?.pinHashSha256);
  });

  const [settingsError, setSettingsError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [isResetOpen, setIsResetOpen] = React.useState(false);
  const [isResetting, setIsResetting] = React.useState(false);

  const portfolioName = state?.portfolio.name;
  const portfolioGoalMode = state?.portfolio.goalMode;
  const portfolioCycleTarget = state?.portfolio.cycleTargetAmount;
  const portfolioTolerance = state?.portfolio.toleranceBandPct;
  const portfolioOwnerName = state?.portfolio.ownerDisplayName;
  const portfolioOwnerEmail = state?.portfolio.ownerEmailLocal;

  const portfolioSignature = `${portfolioName ?? ''}|${portfolioGoalMode ?? ''}|${portfolioCycleTarget ?? ''}|${portfolioTolerance ?? ''}|${portfolioOwnerName ?? ''}|${portfolioOwnerEmail ?? ''}|${JSON.stringify(uiPrefs ?? {})}`;
  const [syncedSignature, setSyncedSignature] = React.useState(portfolioSignature);

  if (state && portfolioSignature !== syncedSignature) {
    setSyncedSignature(portfolioSignature);
    setName(portfolioName ?? 'Minha Carteira');
    setGoalMode(portfolioGoalMode ?? 'percentage');
    setCycleTarget(portfolioCycleTarget ?? '');
    setToleranceBandPct(portfolioTolerance ?? '3');
    setOwnerDisplayName(portfolioOwnerName ?? '');
    setOwnerEmailLocal(portfolioOwnerEmail ?? '');
    setHiddenNavIds(uiPrefs?.hiddenNavIds ?? []);
    setHiddenHomeWidgets(uiPrefs?.hiddenHomeWidgets ?? []);
    setGoalsLayout(uiPrefs?.goalsLayout ?? 'cards');
    setWalletLayout(uiPrefs?.walletLayout ?? 'cards');
    setHomeGoalDisplay(uiPrefs?.homeGoalDisplay ?? 'value');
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
    setPinMessage(null);

    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > 120) {
      setSettingsError('Informe um nome de carteira com 1 a 120 caracteres.');
      return;
    }
    if (!isValidTolerance()) return;

    const targetParsed = cycleTarget.trim() ? parseDecimalInput(cycleTarget) : null;
    if (goalMode === 'fixed_cycle' && cycleTarget.trim() && (!targetParsed || !targetParsed.gt(0))) {
      setSettingsError('A meta do ciclo deve ser um valor numérico positivo.');
      return;
    }

    const tolerance = parseDecimalInput(toleranceBandPct);
    if (!tolerance) {
      setSettingsError('A banda de tolerância deve ser um número maior ou igual a zero.');
      return;
    }

    // Handle PIN if provided
    if (newPin.trim()) {
      if (newPin !== confirmPin) {
        setPinMessage({
          text: 'As senhas/PINs locais não conferem.',
          isError: true,
        });
        return;
      }
      try {
        const pinHash = await hashPinSha256(newPin.trim());
        const existingProfile = getLocalProfile() ?? {
          displayName: trimmedName,
          walletName: trimmedName,
          hasLocalLock: true,
        };
        saveLocalProfile({
          ...existingProfile,
          displayName: ownerDisplayName.trim() || trimmedName,
          walletName: trimmedName,
          email: ownerEmailLocal.trim() || undefined,
          pinHashSha256: pinHash,
          hasLocalLock: true,
        });
        setHasLocalPin(true);
        setPinMessage({
          text: 'PIN local definido com sucesso.',
          isError: false,
        });
        setNewPin('');
        setConfirmPin('');
      } catch {
        setPinMessage({
          text: 'Erro ao criptografar o PIN local.',
          isError: true,
        });
        return;
      }
    } else if (ownerDisplayName.trim() || ownerEmailLocal.trim()) {
      const existingProfile = getLocalProfile();
      if (existingProfile) {
        saveLocalProfile({
          ...existingProfile,
          displayName: ownerDisplayName.trim() || trimmedName,
          walletName: trimmedName,
          email: ownerEmailLocal.trim() || undefined,
        });
      }
    }

    setIsSaving(true);
    try {
      const saved = await portfolio.updatePortfolio((currentState) => {
        const draft = cloneState(currentState);
        draft.portfolio.name = trimmedName;
        draft.portfolio.goalMode = goalMode;
        draft.portfolio.toleranceBandPct = asDecimalString(
          tolerance.toDecimalPlaces(4).toFixed(),
        );
        if (ownerDisplayName.trim()) {
          draft.portfolio.ownerDisplayName = ownerDisplayName.trim();
        } else {
          delete draft.portfolio.ownerDisplayName;
        }
        if (ownerEmailLocal.trim()) {
          draft.portfolio.ownerEmailLocal = ownerEmailLocal.trim();
        } else {
          delete draft.portfolio.ownerEmailLocal;
        }

        draft.portfolio.uiPreferences = {
          ...currentState.portfolio.uiPreferences,
          goalsLayout,
          walletLayout,
          homeGoalDisplay,
          hiddenNavIds: hiddenNavIds.filter(
            (id) =>
              id !== '/' &&
              id !== '/lancamentos' &&
              id !== 'visao-geral' &&
              id !== 'lancamentos',
          ),
          hiddenHomeWidgets,
        };

        draft.portfolio.updatedAt = new Date().toISOString();
        if (goalMode === 'fixed_cycle' && targetParsed) {
          draft.portfolio.cycleTargetAmount = asDecimalString(
            moneyToInput(targetParsed),
          );
        } else {
          delete draft.portfolio.cycleTargetAmount;
        }
        return draft;
      });
      if (!saved) {
        setSettingsError('Não foi possível salvar as configurações.');
        return;
      }
      toast.success('Configurações da carteira e personalização salvas.', {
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

  const optionalNavs = NAV_ITEMS.filter(
    (item) => item.href !== '/' && item.href !== '/lancamentos',
  );

  const homeWidgets = [
    { id: 'kpis', label: 'KPIs e Patrimônio' },
    { id: 'allocation', label: 'Gráfico de Alocação por Classe' },
    { id: 'goal-deficit', label: 'Déficit e Metas do Ciclo' },
    { id: 'positions', label: 'Tabela de Posições da Carteira' },
    { id: 'watchlist', label: 'Watchlist / Radar' },
  ];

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

          <div className="border-t border-border pt-4 mt-4 space-y-4">
            <div className="flex items-center gap-2">
              <Sliders className="size-4 text-primary" />
              <h3 className="text-sm font-semibold">Personalização do App &amp; Menus</h3>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold">Abas opcionais no menu (Visão Geral e Lançamentos são fixas)</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {optionalNavs.map((item) => {
                  const isHidden = hiddenNavIds.includes(item.id) || hiddenNavIds.includes(item.href);
                  return (
                    <label key={item.id} className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!isHidden}
                        data-testid={`toggle-nav-${item.id}`}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          if (checked) {
                            setHiddenNavIds(hiddenNavIds.filter((id) => id !== item.id && id !== item.href));
                          } else {
                            setHiddenNavIds([...hiddenNavIds, item.id]);
                          }
                        }}
                        className="rounded border-input text-primary focus:ring-ring"
                      />
                      <span>Exibir aba {item.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold">Widgets visíveis na Home (Visão Geral)</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {homeWidgets.map((widget) => {
                  const isHidden = hiddenHomeWidgets.includes(widget.id);
                  return (
                    <label key={widget.id} className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!isHidden}
                        data-testid={`toggle-widget-${widget.id}`}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          if (checked) {
                            setHiddenHomeWidgets(hiddenHomeWidgets.filter((id) => id !== widget.id));
                          } else {
                            setHiddenHomeWidgets([...hiddenHomeWidgets, widget.id]);
                          }
                        }}
                        className="rounded border-input text-primary focus:ring-ring"
                      />
                      <span>Exibir {widget.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold">Perfil de experiência da interface</Label>
              <div
                data-testid="experience-mode-selector"
                role="radiogroup"
                aria-label="Perfil de experiência da interface"
                className="flex flex-wrap items-center gap-1 rounded-lg border border-border-subtle bg-surface p-1"
              >
                {EXPERIENCE_MODES.map((m) => {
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
              <p className="text-xs text-muted-foreground leading-relaxed">
                {EXPERIENCE_MODES.find((m) => m.id === experienceMode)?.description}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="settings-goals-layout">Layout padrão de Metas</Label>
                <select
                  id="settings-goals-layout"
                  data-testid="settings-goals-layout-select"
                  value={goalsLayout}
                  onChange={(e) => setGoalsLayout(e.target.value as 'cards' | 'grid' | 'list')}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <option value="cards">Cards</option>
                  <option value="grid">Grid</option>
                  <option value="list">Lista</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="settings-wallet-layout">Layout padrão de Carteira</Label>
                <select
                  id="settings-wallet-layout"
                  data-testid="settings-wallet-layout-select"
                  value={walletLayout}
                  onChange={(e) => setWalletLayout(e.target.value as 'cards' | 'table' | 'grid')}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <option value="cards">Cards</option>
                  <option value="table">Tabela</option>
                  <option value="grid">Grid</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="settings-home-goal-display">Exibição de metas na Home</Label>
                <select
                  id="settings-home-goal-display"
                  data-testid="settings-home-goal-display-select"
                  value={homeGoalDisplay}
                  onChange={(e) => setHomeGoalDisplay(e.target.value as 'value' | 'shares' | 'both')}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <option value="value">Valor (R$)</option>
                  <option value="shares">Quantidade de cotas/ações</option>
                  <option value="both">Ambos</option>
                </select>
              </div>
            </div>
          </div>

          {/* Monthly Planning Section */}
          <div className="border-t border-border pt-4 mt-4 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-primary" />
              <h3 className="text-sm font-semibold">Planejamento Mensal &amp; Cascata</h3>
            </div>
            <div className="space-y-3 rounded-lg border border-border p-3">
              <div className="flex items-start gap-3">
                <input
                  id="toggle-monthly-planning"
                  type="checkbox"
                  data-testid="toggle-monthly-planning"
                  checked={state.monthlyPlanning?.enabled ?? false}
                  onChange={async (e) => {
                    const nextEnabled = e.target.checked;
                    try {
                      await portfolio.updatePortfolio((current) => ({
                        ...current,
                        monthlyPlanning: {
                          ...current.monthlyPlanning,
                          enabled: nextEnabled,
                        },
                      }));
                      if (nextEnabled) {
                        toast.success('Planejamento Mensal & Cascata ativado.');
                      } else {
                        toast.success('Planejamento Mensal desativado.');
                      }
                    } catch (cause) {
                      toast.error(
                        cause instanceof Error
                          ? cause.message
                          : 'Não foi possível alterar a configuração.',
                      );
                    }
                  }}
                  className="mt-0.5 size-4 accent-primary"
                />
                <div>
                  <Label htmlFor="toggle-monthly-planning" className="text-sm font-normal cursor-pointer">
                    Ativar Planejamento Mensal &amp; Cascata
                  </Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Controle receitas recorrentes, distribua via cascata (waterfall) e
                    planeje saques mensais com auditoria de blindagem em /cofrinhos.
                  </p>
                </div>
              </div>
              {state.monthlyPlanning?.enabled ? (
                <div className="mt-2 text-xs text-muted-foreground">
                  <p>Status: <span className="text-positive">Ativado</span></p>
                  <p className="mt-1">
                    Fontes de renda: {state.monthlyPlanning.incomeSources?.length ?? 0} |
                    Regras de despesa: {state.monthlyPlanning.expenseRules?.length ?? 0} |
                    Cascata: {state.monthlyPlanning.waterfalls?.length ?? 0}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <div className="border-t border-border pt-4 mt-4 space-y-4">
            <div className="flex items-center gap-2">
              <User className="size-4 text-primary" />
              <h3 className="text-sm font-semibold">Perfil Local &amp; PIN de Acesso</h3>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="settings-owner-name">Seu Nome / Apelido</Label>
                <Input
                  id="settings-owner-name"
                  data-testid="settings-owner-name"
                  value={ownerDisplayName}
                  onChange={(e) => setOwnerDisplayName(e.target.value)}
                  placeholder="Ex.: Investidor"
                  maxLength={120}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="settings-owner-email">E-mail local (opcional)</Label>
                <Input
                  id="settings-owner-email"
                  data-testid="settings-owner-email"
                  value={ownerEmailLocal}
                  onChange={(e) => setOwnerEmailLocal(e.target.value)}
                  placeholder="exemplo@email.com"
                  maxLength={160}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="settings-new-pin">Novo PIN / Senha Local (opcional)</Label>
                <Input
                  id="settings-new-pin"
                  data-testid="settings-new-pin"
                  type="password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="Deixe em branco para manter"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="settings-confirm-pin">Confirmar PIN / Senha Local</Label>
                <Input
                  id="settings-confirm-pin"
                  data-testid="settings-confirm-pin"
                  type="password"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="Confirme o PIN"
                />
              </div>
            </div>
            {pinMessage ? (
              <p
                role={pinMessage.isError ? 'alert' : 'status'}
                data-testid="settings-pin-message"
                className={cn(
                  'text-xs font-medium',
                  pinMessage.isError ? 'text-negative' : 'text-positive',
                )}
              >
                {pinMessage.text}
              </p>
            ) : null}
            {hasLocalPin ? (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="settings-remove-pin-btn"
                  onClick={() => {
                    const existing = getLocalProfile();
                    if (existing) {
                      const updated = { ...existing, hasLocalLock: false };
                      delete updated.pinHashSha256;
                      saveLocalProfile(updated);
                    }
                    setHasLocalPin(false);
                    setNewPin('');
                    setConfirmPin('');
                    setPinMessage({
                      text: 'PIN local removido.',
                      isError: false,
                    });
                    toast.success('PIN local removido.');
                  }}
                >
                  Remover PIN local
                </Button>
              </div>
            ) : null}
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
            className="h-auto max-w-full whitespace-normal text-left"
            onClick={() => openBackupModal()}
          >
            <Download aria-hidden="true" className="size-4" />
            Backup &amp; Restauração (Exportar / Importar JSON)
          </Button>
          <Badge variant="outline">Último backup: {lastBackupLabel}</Badge>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          A exportação de backup preserva os valores reais mesmo com o Zen Mode
          ativo. Para proteção com senha, use o Backup Criptografado abaixo.
        </p>
      </section>

      <EncryptedBackupControls />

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
