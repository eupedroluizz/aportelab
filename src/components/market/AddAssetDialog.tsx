'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AssetAutocomplete } from '@/components/shared/AssetAutocomplete';
import {
  B3_TICKER_REGEX,
  DEFAULT_PROXIMITY_BAND_PCT,
  GLOBAL_TICKER_REGEX,
  normalizeB3Ticker,
} from '@/lib/domain/constants';
import {
  asAssetId,
  asDecimalString,
  asTickerSymbol,
  type AssetClass,
  type AssetConfig,
  type AssetStatus,
  type ValuationProfile,
  type ValuationRuleType,
} from '@/lib/domain/types';
import {
  ASSET_CLASS_LABELS,
  buildRuleFromInput,
  DEFAULT_PROFILE_BY_CLASS,
  DEFAULT_RULE_BY_PROFILE,
  isValidNonNegativeDecimal,
  normalizeDecimalInput,
  VALUATION_PROFILE_LABELS,
  VALUATION_RULE_LABELS,
} from './market-utils';

export interface AddAssetDialogProps {
  /** Optional controlled open state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Pre-selects whether the asset is created in the portfolio or radar. */
  defaultStatus?: AssetStatus;
  /** Optional custom trigger; omitted renders the default toolbar button. */
  trigger?: React.ReactNode;
}

const B3_CLASSES: AssetClass[] = ['STOCK', 'FII', 'ETF', 'BDR'];

const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

interface FormErrors {
  ticker?: string;
  targetWeightPct?: string;
  rule?: string;
  form?: string;
}

/**
 * Validates ticker / class / profile / rule and adds a new asset to the
 * portfolio or watchlist, persisting through `portfolio.updatePortfolio`.
 */
export function AddAssetDialog({
  open: controlledOpen,
  onOpenChange,
  defaultStatus = 'portfolio',
  trigger,
}: AddAssetDialogProps) {
  const { portfolio } = useAppWorkspace();
  const router = useRouter();
  const [internalOpen, setInternalOpen] = React.useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;

  const [ticker, setTicker] = React.useState('');
  const [name, setName] = React.useState('');
  const [sector, setSector] = React.useState('');
  const [status, setStatus] = React.useState<AssetStatus>(defaultStatus);
  const [assetClass, setAssetClass] = React.useState<AssetClass>('STOCK');
  const [profile, setProfile] = React.useState<ValuationProfile>(
    DEFAULT_PROFILE_BY_CLASS.STOCK,
  );
  const [ruleType, setRuleType] = React.useState<ValuationRuleType>(
    DEFAULT_RULE_BY_PROFILE.STOCK_DIVIDEND,
  );
  const [targetWeightPct, setTargetWeightPct] = React.useState('0');
  const [targetDyPct, setTargetDyPct] = React.useState('6');
  const [manualCeiling, setManualCeiling] = React.useState('');
  const [pvpCap, setPvpCap] = React.useState('1');
  const [plCap, setPlCap] = React.useState('15');
  const [bazinBasis, setBazinBasis] = React.useState<'AVG_5Y' | 'TTM_12M'>(
    'AVG_5Y',
  );
  const [errors, setErrors] = React.useState<FormErrors>({});
  const [isSaving, setIsSaving] = React.useState(false);

  const resetForm = React.useCallback(() => {
    setTicker('');
    setName('');
    setSector('');
    setStatus(defaultStatus);
    setAssetClass('STOCK');
    setProfile('STOCK_DIVIDEND');
    setRuleType('BAZIN');
    setTargetWeightPct('0');
    setTargetDyPct('6');
    setManualCeiling('');
    setPvpCap('1');
    setPlCap('15');
    setBazinBasis('AVG_5Y');
    setErrors({});
  }, [defaultStatus]);

  const handleOpenChange = (next: boolean) => {
    if (next) {
      resetForm();
    }
    setOpen(next);
  };

  const handleClassChange = (nextClass: AssetClass) => {
    setAssetClass(nextClass);
    const nextProfile = DEFAULT_PROFILE_BY_CLASS[nextClass];
    setProfile(nextProfile);
    setRuleType(DEFAULT_RULE_BY_PROFILE[nextProfile]);
  };

  const handleProfileChange = (nextProfile: ValuationProfile) => {
    setProfile(nextProfile);
    setRuleType(DEFAULT_RULE_BY_PROFILE[nextProfile]);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const state = portfolio.state;
    if (!state) {
      setErrors({ form: 'Carteira indisponível no momento.' });
      return;
    }

    const nextErrors: FormErrors = {};
    const normalizedTicker = B3_CLASSES.includes(assetClass)
      ? normalizeB3Ticker(ticker)
      : ticker.trim().toUpperCase();

    if (normalizedTicker.length === 0) {
      nextErrors.ticker = 'Informe o ticker do ativo.';
    } else {
      const tickerValid = B3_CLASSES.includes(assetClass)
        ? B3_TICKER_REGEX.test(normalizedTicker)
        : GLOBAL_TICKER_REGEX.test(normalizedTicker);
      if (!tickerValid) {
        nextErrors.ticker = B3_CLASSES.includes(assetClass)
          ? 'Ticker B3 inválido (ex.: ITSA4, MXRF11, BOVA11).'
          : 'Ticker inválido (1–15 caracteres A–Z, números, ponto ou hífen).';
      } else if (
        state.assets.some(
          (asset) =>
            asset.ticker.toUpperCase() === normalizedTicker.toUpperCase(),
        )
      ) {
        nextErrors.ticker = 'Este ticker já está cadastrado na carteira ou no radar.';
      }
    }

    const weightRaw = normalizeDecimalInput(targetWeightPct || '0');
    if (!isValidNonNegativeDecimal(weightRaw)) {
      nextErrors.targetWeightPct = 'Peso alvo deve ser um número ≥ 0.';
    }

    if (
      (profile === 'FII_PAPER' ||
        profile === 'FII_BRICK' ||
        profile === 'ETF_ACCUMULATION') &&
      assetClass !== 'FII' &&
      assetClass !== 'ETF'
    ) {
      nextErrors.rule =
        'Perfil de FII/ETF só é compatível com as classes FII ou ETF.';
    }

    const built = buildRuleFromInput(
      ruleType,
      {
        targetDyPct,
        manualCeiling,
        pvpCap,
        plCap,
        bazinBasis,
        proximityBandPct: DEFAULT_PROXIMITY_BAND_PCT,
      },
      DEFAULT_PROXIMITY_BAND_PCT,
    );
    if (built.error && !nextErrors.rule) {
      nextErrors.rule = built.error;
    }

    if (
      (profile === 'ETF_ACCUMULATION' || profile === 'GENERIC_DCA') &&
      (ruleType === 'BAZIN' || ruleType === 'GRAHAM')
    ) {
      // Still allowed: user-defined criterion. No blocking error.
    }

    if (Object.keys(nextErrors).length > 0 || !built.rule) {
      setErrors(nextErrors);
      return;
    }

    const priorityOrders = state.assets
      .filter((asset) => asset.status === status)
      .map((asset) => asset.priorityOrder ?? 0);
    const nextPriority =
      priorityOrders.length > 0 ? Math.max(...priorityOrders) + 1 : undefined;

    const trimmedName = name.trim();
    const trimmedSector = sector.trim();

    const newAsset: AssetConfig = {
      id: asAssetId(
        `asset-${normalizedTicker.toLowerCase()}-${Date.now().toString(36)}`,
      ),
      ticker: asTickerSymbol(normalizedTicker),
      tickerHistory: [],
      ...(trimmedName.length > 0 ? { name: trimmedName } : {}),
      ...(trimmedSector.length > 0 ? { sector: trimmedSector } : {}),
      assetClass,
      status,
      valuationProfile: profile,
      valuationRule: built.rule,
      targetWeightPct: asDecimalString(weightRaw),
      ...(status === 'portfolio' && nextPriority !== undefined
        ? { priorityOrder: nextPriority }
        : {}),
    };

    setIsSaving(true);
    try {
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: [...current.assets, newAsset],
      }));
      if (!saved) {
        toast.error('Não foi possível adicionar o ativo.');
        return;
      }
      toast.success(
        `Ativo ${normalizedTicker} adicionado ${
          status === 'portfolio' ? 'à Carteira-Alvo' : 'ao Radar (Watchlist)'
        }.`,
        {
          action: {
            label: 'Registrar 1º aporte agora',
            onClick: () => router.push('/lancamentos?novo=1'),
          },
        },
      );
      handleOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button
            type="button"
            variant="default"
            size="sm"
            data-testid="add-asset-button"
          >
            <Plus aria-hidden="true" className="size-4" />
            Adicionar ativo
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Adicionar ativo</DialogTitle>
          <DialogDescription>
            Cadastre um ativo com ticker, classe, perfil de valuation e
            critério matemático definido por você.
          </DialogDescription>
        </DialogHeader>
        <GlossaryHelp termKey="adicionar_vs_aportar" />

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="add-asset-ticker">Ticker</Label>
              <AssetAutocomplete
                id="add-asset-ticker"
                data-testid="add-asset-ticker"
                isDemo={portfolio.isDemoMode}
                value={ticker}
                onChange={setTicker}
                onSelect={(entry) => {
                  setTicker(entry.ticker);
                  setName(entry.name);
                  handleClassChange(entry.assetClass as AssetClass);
                  setSector(entry.sector);
                }}
                aria-invalid={Boolean(errors.ticker)}
              />
              {errors.ticker ? (
                <p
                  id="add-asset-ticker-error"
                  role="alert"
                  className="text-xs text-negative"
                >
                  {errors.ticker}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-asset-status">Destino</Label>
              <select
                id="add-asset-status"
                data-testid="add-asset-status"
                className={selectClass}
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as AssetStatus)
                }
              >
                <option value="portfolio">Carteira-Alvo</option>
                <option value="watchlist">Radar (Watchlist)</option>
              </select>
              <GlossaryHelp termKey="carteira_vs_radar" />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-asset-name">Nome (opcional)</Label>
              <Input
                id="add-asset-name"
                data-testid="add-asset-name-input"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ex.: Itaúsa"
                maxLength={160}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-asset-sector">Setor (opcional)</Label>
              <Input
                id="add-asset-sector"
                data-testid="add-asset-sector-input"
                value={sector}
                onChange={(event) => setSector(event.target.value)}
                placeholder="Ex.: Bancos / Logística"
                maxLength={120}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-asset-class">Classe</Label>
              <select
                id="add-asset-class"
                data-testid="add-asset-class"
                className={selectClass}
                value={assetClass}
                onChange={(event) =>
                  handleClassChange(event.target.value as AssetClass)
                }
              >
                {(Object.keys(ASSET_CLASS_LABELS) as AssetClass[]).map((key) => (
                  <option key={key} value={key}>
                    {ASSET_CLASS_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-asset-profile">Perfil de valuation</Label>
              <select
                id="add-asset-profile"
                data-testid="add-asset-profile"
                className={selectClass}
                value={profile}
                onChange={(event) =>
                  handleProfileChange(event.target.value as ValuationProfile)
                }
              >
                {(Object.keys(VALUATION_PROFILE_LABELS) as ValuationProfile[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {VALUATION_PROFILE_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="add-asset-rule">Critério de valuation</Label>
              <select
                id="add-asset-rule"
                data-testid="add-asset-rule"
                className={selectClass}
                value={ruleType}
                onChange={(event) =>
                  setRuleType(event.target.value as ValuationRuleType)
                }
              >
                {(Object.keys(VALUATION_RULE_LABELS) as ValuationRuleType[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {VALUATION_RULE_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="add-asset-weight">Peso alvo (%)</Label>
              <Input
                id="add-asset-weight"
                data-testid="add-asset-weight"
                inputMode="decimal"
                value={targetWeightPct}
                onChange={(event) => setTargetWeightPct(event.target.value)}
                placeholder="Ex.: 20"
                aria-invalid={Boolean(errors.targetWeightPct)}
              />
              {errors.targetWeightPct ? (
                <p role="alert" className="text-xs text-negative">
                  {errors.targetWeightPct}
                </p>
              ) : null}
            </div>
          </div>

          {ruleType === 'BAZIN' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="add-asset-dy">DY alvo (%)</Label>
                <Input
                  id="add-asset-dy"
                  data-testid="add-asset-dy"
                  inputMode="decimal"
                  value={targetDyPct}
                  onChange={(event) => setTargetDyPct(event.target.value)}
                  placeholder="Ex.: 6"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-asset-bazin-basis">Base do DY</Label>
                <select
                  id="add-asset-bazin-basis"
                  className={selectClass}
                  value={bazinBasis}
                  onChange={(event) =>
                    setBazinBasis(event.target.value as 'AVG_5Y' | 'TTM_12M')
                  }
                >
                  <option value="AVG_5Y">Média 5 anos</option>
                  <option value="TTM_12M">12 meses (TTM)</option>
                </select>
              </div>
            </div>
          ) : null}

          {ruleType === 'MANUAL_CEILING' ? (
            <div className="space-y-1.5">
              <Label htmlFor="add-asset-ceiling">Preço-teto manual (R$)</Label>
              <Input
                id="add-asset-ceiling"
                data-testid="add-asset-ceiling"
                inputMode="decimal"
                value={manualCeiling}
                onChange={(event) => setManualCeiling(event.target.value)}
                placeholder="Ex.: 13.50"
              />
            </div>
          ) : null}

          {ruleType === 'PVP_CAP' ? (
            <div className="space-y-1.5">
              <Label htmlFor="add-asset-pvp">Teto de P/VP</Label>
              <Input
                id="add-asset-pvp"
                data-testid="add-asset-pvp"
                inputMode="decimal"
                value={pvpCap}
                onChange={(event) => setPvpCap(event.target.value)}
                placeholder="Ex.: 1.05"
              />
            </div>
          ) : null}

          {ruleType === 'PL_CAP' ? (
            <div className="space-y-1.5">
              <Label htmlFor="add-asset-pl">Teto de P/L</Label>
              <Input
                id="add-asset-pl"
                data-testid="add-asset-pl"
                inputMode="decimal"
                value={plCap}
                onChange={(event) => setPlCap(event.target.value)}
                placeholder="Ex.: 15"
              />
            </div>
          ) : null}

          {errors.rule ? (
            <p role="alert" className="text-xs text-negative">
              {errors.rule}
            </p>
          ) : null}
          {errors.form ? (
            <p role="alert" className="text-xs text-negative">
              {errors.form}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              data-testid="add-asset-submit"
              disabled={isSaving}
            >
              {isSaving ? 'Salvando…' : 'Adicionar ativo'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
