'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Lock,
  Rocket,
  ShieldCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  ONBOARDING_DONE_KEY,
  useAppWorkspace,
} from '@/components/layout/AppWorkspaceProvider';
import { AssetAutocomplete } from '@/components/shared/AssetAutocomplete';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  asDecimalString,
  type AssetClass,
  type AssetStatus,
  type GoalMode,
} from '@/lib/domain/types';
import { type B3CatalogEntry } from '@/lib/market/b3-catalog-seed';
import { createEmptyPortfolioState } from '@/lib/storage/repository';
import { cn } from '@/lib/utils';
import {
  createDefaultAsset,
} from '@/components/transactions/utils';
import {
  hashPinSha256,
  saveLocalProfile,
  unlockSession,
} from './local-profile';

export interface QuickStartWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComplete?: () => void;
}

type WizardStep = 1 | 2 | 3 | 4;

interface SelectedWizardAsset extends B3CatalogEntry {
  status: AssetStatus;
}

export function QuickStartWizard({
  open,
  onOpenChange,
  onComplete,
}: QuickStartWizardProps) {
  const router = useRouter();
  const { portfolio, markOnboardingDone } = useAppWorkspace();
  const [step, setStep] = React.useState<WizardStep>(1);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Step 1: Profile
  const [displayName, setDisplayName] = React.useState('');
  const [walletName, setWalletName] = React.useState('Minha Carteira');
  const [email, setEmail] = React.useState('');
  const [pin, setPin] = React.useState('');

  // Step 2: Assets
  const [selectedAssets, setSelectedAssets] = React.useState<
    SelectedWizardAsset[]
  >([]);
  const [assetStatus, setAssetStatus] = React.useState<AssetStatus>('portfolio');
  const [currentTicker, setCurrentTicker] = React.useState('');

  // Step 3: Goals & Challenge
  const [goalMode, setGoalMode] = React.useState<GoalMode>('percentage');
  const [enableChallenge, setEnableChallenge] = React.useState(false);
  const [challengeMin, setChallengeMin] = React.useState('1');
  const [challengeMax, setChallengeMax] = React.useState('60');

  React.useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isSaving, onOpenChange]);

  if (!open) return null;

  const nextStep = () => {
    setError(null);
    if (step === 1) {
      if (!walletName.trim()) {
        setError('O nome da carteira é obrigatório.');
        return;
      }
    }
    if (step < 4) setStep((s) => (s + 1) as WizardStep);
  };

  const prevStep = () => {
    setError(null);
    if (step > 1) setStep((s) => (s - 1) as WizardStep);
  };

  const skipStep = () => {
    nextStep();
  };

  const addAsset = (entry: B3CatalogEntry) => {
    if (selectedAssets.some((a) => a.ticker === entry.ticker)) {
      toast.error('Este ativo já foi adicionado.');
      return;
    }
    setSelectedAssets([...selectedAssets, { ...entry, status: assetStatus }]);
    setCurrentTicker('');
  };

  const removeAsset = (ticker: string) => {
    setSelectedAssets(selectedAssets.filter((a) => a.ticker !== ticker));
  };

  async function handleFinish(options?: { redirectToHelp?: boolean }) {
    setIsSaving(true);
    setError(null);

    try {
      // 1. Save Local Profile
      const pinHash = pin ? await hashPinSha256(pin) : undefined;
      saveLocalProfile({
        displayName: displayName || 'Usuário',
        walletName: walletName || 'Minha Carteira',
        email: email || undefined,
        pinHashSha256: pinHash,
        hasLocalLock: !!pin,
      });
      if (pin) {
        unlockSession();
      }

      // 2. Create Portfolio State
      const now = new Date().toISOString();
      const next = createEmptyPortfolioState(walletName || 'Minha Carteira');

      next.portfolio = {
        ...next.portfolio,
        name: walletName || 'Minha Carteira',
        goalMode,
        updatedAt: now,
      };

      // 3. Add Selected Assets (distribute 100% evenly among portfolio assets)
      const portfolioAssets = selectedAssets.filter(
        (item) => item.status === 'portfolio',
      );
      const portfolioCount = portfolioAssets.length;
      const baseWeight =
        portfolioCount > 0 ? Math.floor(10000 / portfolioCount) / 100 : 0;
      const remainder =
        portfolioCount > 0
          ? Math.round((100 - baseWeight * portfolioCount) * 100) / 100
          : 0;

      let portfolioIndex = 0;
      selectedAssets.forEach((entry, index) => {
        const isPortfolio = entry.status === 'portfolio';
        const weight =
          isPortfolio && portfolioCount > 0
            ? String(
                portfolioIndex === 0
                  ? Math.round((baseWeight + remainder) * 100) / 100
                  : baseWeight,
              )
            : '0';
        if (isPortfolio) {
          portfolioIndex += 1;
        }
        const asset = createDefaultAsset({
          ticker: entry.ticker,
          assetClass: entry.assetClass as AssetClass,
          targetWeightPct: weight,
          priorityOrder: index + 1,
        });
        // Manually set extra fields from catalog
        asset.name = entry.name;
        asset.sector = entry.sector;
        asset.status = entry.status;

        next.assets.push(asset);
      });

      // 4. Configure Challenge
      if (enableChallenge) {
        const min = Math.max(1, parseInt(challengeMin) || 1);
        const max = Math.max(min, Math.min(365, parseInt(challengeMax) || 60));
        const length = max - min + 1;
        
        next.challenge = {
          enabled: true,
          preset: 'custom',
          cycleNumber: 1,
          enforceFloorRule: true,
          cells: Array.from({ length }, (_, index) => ({
            id: index + 1,
            nominalValue: asDecimalString(String(min + index)),
            status: 'OPEN' as const,
          })),
        };
      }

      // 5. Persist
      const saved = await portfolio.saveState(next);
      if (!saved) {
        throw new Error('Erro ao salvar no IndexedDB');
      }

      localStorage.setItem(ONBOARDING_DONE_KEY, 'true');
      markOnboardingDone();
      
      toast.success('Onboarding concluído! Bem-vindo.');
      onOpenChange(false);
      onComplete?.();
      if (options?.redirectToHelp) {
        router.push('/ajuda');
      }
    } catch (err) {
      console.error(err);
      setError('Não foi possível salvar as configurações. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-start-wizard-title"
        data-testid="quick-start-wizard"
        className="my-6 w-full max-w-xl rounded-2xl border border-border-subtle bg-surface shadow-2xl animate-in zoom-in-95 duration-200"
      >
        {/* Progress Header */}
        <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Rocket className="size-4" />
            </div>
            <h2 id="quick-start-wizard-title" className="text-sm font-semibold">
              Configuração Inicial ({step}/4)
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex gap-1">
              {[1, 2, 3, 4].map((s) => (
                <div
                  key={s}
                  className={cn(
                    'h-1.5 w-6 rounded-full transition-colors',
                    s <= step ? 'bg-primary' : 'bg-muted',
                  )}
                />
              ))}
            </div>
            <button
              type="button"
              data-testid="quick-start-close-btn"
              aria-label="Cancelar e fechar configuração inicial"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
              className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>

        <div className="p-6">
          {/* Step 1: Profile & Lock */}
          {step === 1 && (
            <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
              <div className="space-y-1">
                <h3 className="text-lg font-semibold">Perfil & Segurança Local</h3>
                <p className="text-sm text-muted-foreground">
                  Seus dados são salvos apenas neste dispositivo. O PIN é opcional mas recomendado.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-display-name">Como quer ser chamado?</Label>
                  <Input
                    id="wiz-display-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex.: Investidor"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-wallet-name">Nome da Carteira</Label>
                  <Input
                    id="wiz-wallet-name"
                    data-testid="quick-start-name-input"
                    value={walletName}
                    onChange={(e) => setWalletName(e.target.value)}
                    placeholder="Ex.: Minha Aposentadoria"
                    required
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border-subtle bg-muted/30 p-4 space-y-4">
                <div className="flex items-center gap-2 text-primary">
                  <Lock className="size-4" />
                  <span className="text-sm font-semibold">Segurança Local (Opcional)</span>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="wiz-email">E-mail (apenas exibição)</Label>
                    <Input
                      id="wiz-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="seu@email.com"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="wiz-pin">PIN ou Senha de Acesso</Label>
                    <Input
                      id="wiz-pin"
                      type="password"
                      value={pin}
                      onChange={(e) => setPin(e.target.value)}
                      placeholder="Defina se desejar travar"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Nota: Não temos servidor. Se esquecer o PIN, você precisará redefini-lo localmente.
                </p>
              </div>
            </div>
          )}

          {/* Step 2: Assets */}
          {step === 2 && (
            <div className="min-h-[340px] space-y-6 pb-8 animate-in slide-in-from-right-4 duration-300">
              <div className="space-y-1">
                <h3 className="text-lg font-semibold">Escolher Primeiros Ativos</h3>
                <p className="text-sm text-muted-foreground">
                  Busque e adicione alguns ativos para começar a acompanhar.
                </p>
              </div>

              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="relative z-20 flex-1 space-y-1.5">
                    <Label>Buscar Ticker (B3)</Label>
                    <AssetAutocomplete
                      data-testid="quick-start-ticker-input"
                      isDemo={portfolio.isDemoMode}
                      value={currentTicker}
                      onChange={setCurrentTicker}
                      onSelect={addAsset}
                      placeholder="Ex.: PETR4, MXRF11, IVVB11..."
                    />
                  </div>
                  <div className="w-full sm:w-40 space-y-1.5">
                    <Label>Destino</Label>
                    <select
                      value={assetStatus}
                      onChange={(e) => setAssetStatus(e.target.value as AssetStatus)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="portfolio">Carteira</option>
                      <option value="watchlist">Radar</option>
                    </select>
                    <GlossaryHelp termKey="carteira_vs_radar" />
                  </div>
                </div>

                <div className="min-h-[100px] rounded-xl border border-dashed border-border-subtle p-3">
                  {selectedAssets.length === 0 ? (
                    <div className="flex h-20 items-center justify-center text-sm text-muted-foreground">
                      Nenhum ativo selecionado ainda.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedAssets.map((asset) => (
                        <div
                          key={asset.ticker}
                          data-testid={`wizard-chip-${asset.ticker}`}
                          className="flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5"
                        >
                          <span className="text-sm font-bold">{asset.ticker}</span>
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            {asset.status === 'portfolio' ? 'Carteira' : 'Radar'}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remover ${asset.ticker}`}
                            onClick={() => removeAsset(asset.ticker)}
                            className="rounded-full p-0.5 hover:bg-negative/10 hover:text-negative"
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Goals & Challenge */}
          {step === 3 && (
            <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
              <div className="space-y-1">
                <h3 className="text-lg font-semibold">Metas & Desafios</h3>
                <p className="text-sm text-muted-foreground">
                  Como você quer organizar seus aportes?
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div
                  className={cn(
                    'relative flex flex-col items-start rounded-xl border p-4 text-left transition-all',
                    goalMode === 'percentage'
                      ? 'border-primary bg-primary/5 ring-1 ring-primary'
                      : 'border-border-subtle hover:border-primary/50',
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setGoalMode('percentage')}
                      className="flex-1 text-left font-semibold focus-visible:outline-none focus-visible:underline"
                    >
                      Percentual Alvo
                    </button>
                    <GlossaryHelp termKey="percentual" />
                  </div>
                  <button
                    type="button"
                    onClick={() => setGoalMode('percentage')}
                    className="mt-2 text-left text-xs leading-relaxed text-muted-foreground"
                  >
                    Defina pesos (ex: 5% por ativo) e visualize desvios para rebalancear.
                  </button>
                  {goalMode === 'percentage' && (
                    <CheckCircle2 className="absolute -right-2 -top-2 size-5 fill-primary text-white" />
                  )}
                </div>

                <div
                  className={cn(
                    'relative flex flex-col items-start rounded-xl border p-4 text-left transition-all',
                    goalMode === 'fixed_cycle'
                      ? 'border-primary bg-primary/5 ring-1 ring-primary'
                      : 'border-border-subtle hover:border-primary/50',
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setGoalMode('fixed_cycle')}
                      className="flex-1 text-left font-semibold focus-visible:outline-none focus-visible:underline"
                    >
                      Ciclo Fixo
                    </button>
                    <GlossaryHelp termKey="ciclo_fixo" />
                  </div>
                  <button
                    type="button"
                    onClick={() => setGoalMode('fixed_cycle')}
                    className="mt-2 text-left text-xs leading-relaxed text-muted-foreground"
                  >
                    Meta de valor total por aporte. Ideal para foco em acumulação bruta.
                  </button>
                  {goalMode === 'fixed_cycle' && (
                    <CheckCircle2 className="absolute -right-2 -top-2 size-5 fill-primary text-white" />
                  )}
                </div>
              </div>

              <div className={cn(
                "rounded-xl border border-border-subtle p-4 space-y-4 transition-colors",
                enableChallenge ? "bg-primary/5 border-primary/30" : "bg-muted/30"
              )}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={cn("size-5", enableChallenge ? "text-primary" : "text-muted-foreground")} />
                    <span className="text-sm font-semibold">Ativar Desafio de Aportes</span>
                  </div>
                  <input
                    type="checkbox"
                    data-testid="quick-start-challenge-checkbox"
                    checked={enableChallenge}
                    onChange={(e) => setEnableChallenge(e.target.checked)}
                    className="size-5 accent-primary"
                  />
                </div>
                
                {enableChallenge && (
                  <div className="grid grid-cols-2 gap-4 animate-in fade-in slide-in-from-top-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="chal-min">Valor Mínimo (R$)</Label>
                      <Input
                        id="chal-min"
                        type="number"
                        min="1"
                        value={challengeMin}
                        onChange={(e) => setChallengeMin(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="chal-max">Valor Máximo (R$)</Label>
                      <Input
                        id="chal-max"
                        type="number"
                        min={challengeMin}
                        max="365"
                        value={challengeMax}
                        onChange={(e) => setChallengeMax(e.target.value)}
                      />
                    </div>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  Gera uma lista de objetivos de aporte sequenciais para estimular sua constância.
                </p>
              </div>
            </div>
          )}

          {/* Step 4: Summary */}
          {step === 4 && (
            <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
              <div className="text-center space-y-2">
                <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-positive-bg text-positive">
                  <Check className="size-6" />
                </div>
                <h3 className="text-lg font-semibold">Tudo Pronto!</h3>
                <p className="text-sm text-muted-foreground">
                  Confira o resumo das suas configurações iniciais.
                </p>
              </div>

              <div className="rounded-xl border border-border-subtle bg-muted/20 p-5 space-y-4">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Nome:</span>
                  <span className="font-medium">{walletName}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Segurança:</span>
                  <span className="font-medium text-primary">
                    {pin ? 'Protegida com PIN' : 'Sem trava local'}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Ativos iniciais:</span>
                  <span className="font-medium">
                    {selectedAssets.length}{' '}
                    {selectedAssets.length === 1 ? 'ativo' : 'ativos'}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Modo de Meta:</span>
                  <span className="font-medium">
                    {goalMode === 'percentage' ? 'Percentual Alvo' : 'Ciclo Fixo'}
                  </span>
                </div>
                {enableChallenge && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Desafio:</span>
                    <span className="font-medium">Ativado ({challengeMin} a {challengeMax})</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="outline"
                  data-testid="quick-start-tutorial-btn"
                  className="w-full"
                  disabled={isSaving}
                  onClick={() => void handleFinish({ redirectToHelp: true })}
                >
                  Ver Tutorial Completo
                </Button>
                <p className="text-center text-[10px] text-muted-foreground">
                  Você pode alterar todas essas configurações a qualquer momento no painel.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-lg bg-negative-bg p-3 text-xs text-negative border border-negative/20">
              {error}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="relative z-0 flex items-center justify-between border-t border-border-subtle px-6 py-4 bg-muted/10">
          <Button
            variant="ghost"
            onClick={prevStep}
            className={cn(step === 1 && 'invisible')}
            disabled={isSaving}
          >
            <ArrowLeft className="mr-2 size-4" />
            Voltar
          </Button>

          <div className="flex gap-2">
            {step < 4 ? (
              <>
                <Button
                  variant="ghost"
                  data-testid="quick-start-skip-btn"
                  onClick={skipStep}
                  disabled={isSaving}
                >
                  Pular etapa
                </Button>
                <Button
                  data-testid="quick-start-next-btn"
                  onClick={nextStep}
                  disabled={isSaving}
                >
                  Avançar
                  <ArrowRight className="ml-2 size-4" />
                </Button>
              </>
            ) : (
              <Button
                data-testid="quick-start-submit-btn"
                onClick={() => void handleFinish()}
                disabled={isSaving}
                className="min-w-[140px]"
              >
                {isSaving ? (
                  'Configurando...'
                ) : (
                  <>
                    <ShieldCheck className="mr-2 size-4" />
                    Finalizar Onboarding
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
