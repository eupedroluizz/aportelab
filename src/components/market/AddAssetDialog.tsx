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
  asCivilDate,
  asDecimalString,
  asTickerSymbol,
  type AssetClass,
  type AssetConfig,
  type AssetCurrency,
  type AssetStatus,
  type CustodyJurisdiction,
  type ValuationProfile,
  type ValuationRuleType,
  type FixedIncomeSpec,
  type FundSpec,
} from '@/lib/domain/types';
import {
  FixedIncomeSpecSchema,
  FundSpecSchema,
} from '@/lib/domain/schemas';
import {
  ASSET_CLASS_LABELS,
  buildRuleFromInput,
  DEFAULT_PROFILE_BY_CLASS,
  DEFAULT_RULE_BY_PROFILE,
  FIXED_INCOME_SUBTYPE_LABELS,
  FIXED_INCOME_INDEXER_LABELS,
  FIXED_INCOME_RATE_MODE_LABELS,
  FIXED_INCOME_LIQUIDITY_LABELS,
  FUND_TAX_REGIME_LABELS,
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
  fixedIncome?: string;
  fund?: string;
}

// Fixed Income form state
interface FixedIncomeFormState {
  subType: import('@/lib/domain/types').FixedIncomeSubType;
  indexer: import('@/lib/domain/types').FixedIncomeIndexer;
  rateMode: import('@/lib/domain/types').FixedIncomeRateMode;
  ratePct: string;
  maturityDate: string;
  issueDate: string;
  issuer: string;
  liquidity: import('@/lib/domain/types').FixedIncomeLiquidity;
  isTaxExempt: boolean;
  manualUnitPrice: string;
  tesouroCode: string;
}

const TESOURO_SUBTYPES = ['TESOURO_SELIC', 'TESOURO_IPCA', 'TESOURO_PREFIXADO', 'TESOURO_RENDA_MAIS', 'TESOURO_EDUCA_MAIS'] as const;

// Tesouro Direto selector state
type TesouroOption = { code: string; title: string };

const STATIC_TESOURO_OPTIONS: readonly TesouroOption[] = [
  { code: 'TESOURO_SELIC_2029', title: 'Tesouro Selic 2029' },
  { code: 'TESOURO_IPCA_2029', title: 'Tesouro IPCA+ 2029' },
  { code: 'TESOURO_IPCA_2035', title: 'Tesouro IPCA+ 2035' },
  { code: 'TESOURO_PREFIXADO_2028', title: 'Tesouro Prefixado 2028' },
  { code: 'TESOURO_RENDA_MAIS_2065', title: 'Tesouro RendA+ Aposentadoria Extra 2065' },
];

const TAX_EXEMPT_SUBTYPES: ReadonlyArray<
  import('@/lib/domain/types').FixedIncomeSubType
> = ['LCI', 'LCA', 'CRI', 'CRA', 'DEBENTURE_INCENTIVADA'];

function formatCnpjDigits(digits: string): string {
  const d = digits.replace(/\D/g, '');
  if (d.length !== 14) return digits;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12, 14)}`;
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
  const [currency, setCurrency] = React.useState<AssetCurrency>('BRL');
  const [custodyJurisdiction, setCustodyJurisdiction] = React.useState<
    CustodyJurisdiction | undefined
  >(undefined);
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

  // Fixed Income form state
  const [fixedIncomeState, setFixedIncomeState] = React.useState<FixedIncomeFormState>({
    subType: 'CDB',
    indexer: 'CDI',
    rateMode: 'PCT_CDI',
    ratePct: '100',
    maturityDate: '',
    issueDate: '',
    issuer: '',
    liquidity: 'DAILY',
    isTaxExempt: false,
    manualUnitPrice: '',
    tesouroCode: '',
  });

  // Tesouro Direto selector state
  const [tesouroOptions, setTesouroOptions] = React.useState<TesouroOption[]>([]);
  const [isTesouroLoading, setIsTesouroLoading] = React.useState(false);

  // Fetch Tesouro options when open, Fixed Income + Tesouro subtype, and NOT in Demo Mode
  React.useEffect(() => {
    const isTesouroType = TESOURO_SUBTYPES.includes(
      fixedIncomeState.subType as (typeof TESOURO_SUBTYPES)[number],
    );
    if (!open || assetClass !== 'FIXED_INCOME' || portfolio.isDemoMode || !isTesouroType) {
      return;
    }

    let cancelled = false;
    void (async () => {
      setIsTesouroLoading(true);
      try {
        const res = await fetch('/api/market/fixed-income');
        if (!res.ok) return;
        const data = (await res.json()) as {
          records?: Record<string, { title: string }>;
        };
        if (!cancelled && data?.records) {
          const options = Object.entries(data.records).map(([code, rec]) => ({
            code,
            title: rec.title,
          }));
          setTesouroOptions(options);
        }
      } catch {
        // Fallback: keep static offline options
      } finally {
        if (!cancelled) {
          setIsTesouroLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, assetClass, portfolio.isDemoMode, fixedIncomeState.subType]);

  // Fund form state
  const [fundCnpj, setFundCnpj] = React.useState('');
  const [fundTaxRegime, setFundTaxRegime] = React.useState<'LONG_TERM' | 'SHORT_TERM' | 'EQUITY_FUND' | 'PGBL' | 'VGBL'>('LONG_TERM');
  const [fundHasComeCotas, setFundHasComeCotas] = React.useState(false);

  const [errors, setErrors] = React.useState<FormErrors>({});
  const [isSaving, setIsSaving] = React.useState(false);

  const resetForm = React.useCallback(() => {
    setTicker('');
    setName('');
    setSector('');
    setStatus(defaultStatus);
    setAssetClass('STOCK');
    setCurrency('BRL');
    setCustodyJurisdiction(undefined);
    setProfile('STOCK_DIVIDEND');
    setRuleType('BAZIN');
    setTargetWeightPct('0');
    setTargetDyPct('6');
    setManualCeiling('');
    setPvpCap('1');
    setPlCap('15');
    setBazinBasis('AVG_5Y');
    setFixedIncomeState({
      subType: 'CDB',
      indexer: 'CDI',
      rateMode: 'PCT_CDI',
      ratePct: '100',
      maturityDate: '',
      issueDate: '',
      issuer: '',
      liquidity: 'DAILY',
      isTaxExempt: false,
      manualUnitPrice: '',
      tesouroCode: '',
    });
    setTesouroOptions([]);
    setFundCnpj('');
    setFundTaxRegime('LONG_TERM');
    setFundHasComeCotas(false);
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
    if (nextClass === 'CRYPTO') {
      setCurrency('BRL');
      setCustodyJurisdiction('BR_EXCHANGE');
    } else if (nextClass === 'INTERNATIONAL') {
      setCurrency('USD');
      setCustodyJurisdiction('FOREIGN_EXCHANGE');
    } else {
      setCurrency('BRL');
      setCustodyJurisdiction(undefined);
    }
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
    const trimmedIssuer = fixedIncomeState.issuer.trim();

    // Validate FIXED_INCOME before building the spec
    if (assetClass === 'FIXED_INCOME') {
      const fiErrors: string[] = [];
      const rateRaw = normalizeDecimalInput(fixedIncomeState.ratePct);
      if (!isValidNonNegativeDecimal(rateRaw)) {
        fiErrors.push('Informe uma taxa válida (≥ 0).');
      }
      if (fixedIncomeState.maturityDate && !/^\d{4}-\d{2}-\d{2}$/.test(fixedIncomeState.maturityDate)) {
        fiErrors.push('Vencimento inválido (formato YYYY-MM-DD).');
      }
      if (fixedIncomeState.issueDate && !/^\d{4}-\d{2}-\d{2}$/.test(fixedIncomeState.issueDate)) {
        fiErrors.push('Emissão inválida (formato YYYY-MM-DD).');
      }
      if (
        fixedIncomeState.maturityDate &&
        fixedIncomeState.issueDate &&
        fixedIncomeState.maturityDate < fixedIncomeState.issueDate
      ) {
        fiErrors.push('Vencimento não pode ser anterior à emissão.');
      }
      if (trimmedIssuer.length > 160) {
        fiErrors.push('Emissor deve ter no máximo 160 caracteres.');
      }
      if (fixedIncomeState.manualUnitPrice) {
        const puRaw = normalizeDecimalInput(fixedIncomeState.manualUnitPrice);
        if (!isValidNonNegativeDecimal(puRaw) || Number(puRaw) <= 0) {
          fiErrors.push('PU manual inválido (> 0).');
        }
      }
      if (fixedIncomeState.tesouroCode.trim().length > 64) {
        fiErrors.push('Código Tesouro deve ter no máximo 64 caracteres.');
      }
      if (fiErrors.length > 0) {
        nextErrors.fixedIncome = fiErrors.join(' ');
      }
    }

    // Validate FUND before building the spec
    const fundDigits = fundCnpj.replace(/\D/g, '');
    if (assetClass === 'FUND') {
      const fundErrors: string[] = [];
      if (!/^\d{14}$/.test(fundDigits)) {
        fundErrors.push('Informe um CNPJ com 14 dígitos (ex.: 00.000.000/0001-00).');
      }
      if (fundErrors.length > 0) {
        nextErrors.fund = fundErrors.join(' ');
      }
    }

    if (assetClass === 'FIXED_INCOME' || assetClass === 'FUND') {
      if (nextErrors.fixedIncome || nextErrors.fund) {
        setErrors(nextErrors);
        return;
      }
    }

    // Build fixed income spec (exact FixedIncomeSpecSchema shape)
    const fixedIncomeSpec: FixedIncomeSpec | undefined = assetClass === 'FIXED_INCOME'
      ? {
          subType: fixedIncomeState.subType,
          indexer: fixedIncomeState.indexer,
          rateMode: fixedIncomeState.rateMode,
          ratePct: asDecimalString(normalizeDecimalInput(fixedIncomeState.ratePct)),
        }
      : undefined;

    if (fixedIncomeSpec) {
      if (fixedIncomeState.maturityDate) {
        fixedIncomeSpec.maturityDate = asCivilDate(fixedIncomeState.maturityDate);
      }
      if (fixedIncomeState.issueDate) {
        fixedIncomeSpec.issueDate = asCivilDate(fixedIncomeState.issueDate);
      }
      if (trimmedIssuer) {
        fixedIncomeSpec.issuer = trimmedIssuer;
      }
      fixedIncomeSpec.liquidity = fixedIncomeState.liquidity;
      fixedIncomeSpec.isTaxExempt = TAX_EXEMPT_SUBTYPES.includes(fixedIncomeState.subType)
        ? true
        : fixedIncomeState.isTaxExempt;
      if (fixedIncomeState.manualUnitPrice) {
        fixedIncomeSpec.manualUnitPrice = asDecimalString(normalizeDecimalInput(fixedIncomeState.manualUnitPrice));
      }
      if (fixedIncomeState.tesouroCode.trim()) {
        fixedIncomeSpec.tesouroCode = fixedIncomeState.tesouroCode.trim();
      }
    }

    // Build fund spec (exact FundSpecSchema shape)
    const fundSpec: FundSpec | undefined = assetClass === 'FUND'
      ? {
          cnpj: formatCnpjDigits(fundDigits),
          fundTaxRegime: fundTaxRegime,
          hasComeCotas: fundHasComeCotas,
        }
      : undefined;

    // Enforce the frozen zod contracts before persisting
    if (assetClass === 'FIXED_INCOME' && fixedIncomeSpec) {
      const parsed = FixedIncomeSpecSchema.safeParse(fixedIncomeSpec);
      if (!parsed.success) {
        setErrors((current) => ({
          ...current,
          fixedIncome: 'Especificação de renda fixa inválida: ' + parsed.error.issues.map((issue) => issue.message).join(' '),
        }));
        return;
      }
    }
    if (assetClass === 'FUND' && fundSpec) {
      const parsed = FundSpecSchema.safeParse(fundSpec);
      if (!parsed.success) {
        setErrors((current) => ({
          ...current,
          fund: 'Especificação de fundo inválida: ' + parsed.error.issues.map((issue) => issue.message).join(' '),
        }));
        return;
      }
    }

    const newAsset: AssetConfig = {
      id: asAssetId(
        `asset-${normalizedTicker.toLowerCase()}-${Date.now().toString(36)}`,
      ),
      ticker: asTickerSymbol(normalizedTicker),
      tickerHistory: [],
      ...(trimmedName.length > 0 ? { name: trimmedName } : {}),
      ...(trimmedSector.length > 0 && assetClass !== 'FIXED_INCOME' ? { sector: trimmedSector } : {}),
      assetClass,
      status,
      valuationProfile: profile,
      valuationRule: built.rule,
      targetWeightPct: asDecimalString(weightRaw),
      ...(currency && currency !== 'BRL' ? { currency } : {}),
      ...(custodyJurisdiction ? { custodyJurisdiction } : {}),
      ...(status === 'portfolio' && nextPriority !== undefined
        ? { priorityOrder: nextPriority }
        : {}),
      ...(fixedIncomeSpec ? { fixedIncomeSpec } : {}),
      ...(fundSpec ? { fundSpec } : {}),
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
                  if (entry.currency) setCurrency(entry.currency);
                  if (
                    (entry.assetClass === 'CRYPTO' ||
                      entry.assetClass === 'INTERNATIONAL') &&
                    !custodyJurisdiction
                  ) {
                    setCustodyJurisdiction(
                      entry.assetClass === 'CRYPTO'
                        ? 'BR_EXCHANGE'
                        : 'FOREIGN_EXCHANGE',
                    );
                  }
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

            {(
              assetClass === 'CRYPTO' || assetClass === 'INTERNATIONAL'
            ) && (
              <div className="space-y-1.5">
                <Label htmlFor="add-asset-currency">Moeda</Label>
                <select
                  id="add-asset-currency"
                  data-testid="add-asset-currency"
                  className={selectClass}
                  value={currency}
                  onChange={(event) =>
                    setCurrency(event.target.value as AssetCurrency)
                  }
                >
                  <option value="BRL">BRL — Real brasileiro</option>
                  <option value="USD">USD — Dólar americano</option>
                </select>
                <p className="text-[11px] text-muted-foreground">
                  Define a moeda de cotação e de registro do ativo. Criptoativos
                  são cadastrados em BRL por padrão; ativos do Exterior em USD.
                </p>
              </div>
            )}

            {(
              assetClass === 'CRYPTO' || assetClass === 'INTERNATIONAL'
            ) && (
              <div className="space-y-1.5">
                <Label htmlFor="add-asset-custody">Custódia</Label>
                <select
                  id="add-asset-custody"
                  data-testid="add-asset-custody"
                  className={selectClass}
                  value={custodyJurisdiction ?? ''}
                  onChange={(event) =>
                    setCustodyJurisdiction(
                      (event.target.value as CustodyJurisdiction) || undefined,
                    )
                  }
                >
                  <option value="BR_EXCHANGE">Corretora no Brasil</option>
                  <option value="FOREIGN_EXCHANGE">
                    Corretora no Exterior
                  </option>
                  <option value="SELF_CUSTODY">
                    Autocustódia / Carteira
                  </option>
                </select>
                <p className="text-[11px] text-muted-foreground">
                  Onde as custódias dos ativos estão mantidas. Isso afeta o
                  enquadramento fiscal (DARF 4600 para cripto no Brasil vs. Lei
                  14.754/2023 para o exterior).
                </p>
              </div>
            )}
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

          {(
            assetClass === 'CRYPTO' || assetClass === 'INTERNATIONAL'
          ) && (
            <div
              className="space-y-2 rounded-lg border border-border-subtle bg-muted/50 p-3"
            >
              <p className="text-xs font-semibold text-foreground">
                Enquadramento fiscal (educativo)
              </p>
              <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-4">
                <li>
                  Criptoativos no Brasil: isenção de ganho de capital em vendas
                  de até R$ 35 mil por mês; acima, 15% via DARF 4600.
                  <GlossaryHelp termKey="darf_4600" />
                </li>
                <li>
                  Ativos no Exterior / Offshore: tributação anual de 15% sobre
                  ganhos e rendimentos (Lei 14.754/2023), apurados na declaração
                  de ajuste anual.
                  <GlossaryHelp termKey="lei_14754_offshore" />
                </li>
              </ul>
            </div>
          )}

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

          {/* Fixed Income Fields */}
          {assetClass === 'FIXED_INCOME' ? (
            <div className="space-y-4 border-t border-border pt-4">
              <h3 className="text-sm font-semibold">Especificação de Renda Fixa</h3>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-subtype">Subtipo</Label>
                  <select
                    id="add-fi-subtype"
                    data-testid="add-fi-subtype"
                    className={selectClass}
                    value={fixedIncomeState.subType}
                    onChange={(event) => {
                      const newType = event.target.value as typeof fixedIncomeState.subType;
                      setFixedIncomeState(prev => ({
                        ...prev,
                        subType: newType,
                        // Auto-set tax exemption for certain subtypes
                        isTaxExempt: TAX_EXEMPT_SUBTYPES.includes(newType),
                      }));
                    }}
                  >
                    {Object.entries(FIXED_INCOME_SUBTYPE_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-indexer">Indexador</Label>
                  <select
                    id="add-fi-indexer"
                    data-testid="add-fi-indexer"
                    className={selectClass}
                    value={fixedIncomeState.indexer}
                    onChange={(event) =>
                      setFixedIncomeState(prev => ({
                        ...prev,
                        indexer: event.target.value as typeof fixedIncomeState.indexer,
                      }))
                    }
                  >
                    {Object.entries(FIXED_INCOME_INDEXER_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-rate-mode">Modo de taxa</Label>
                  <select
                    id="add-fi-rate-mode"
                    data-testid="add-fi-rate-mode"
                    className={selectClass}
                    value={fixedIncomeState.rateMode}
                    onChange={(event) =>
                      setFixedIncomeState(prev => ({
                        ...prev,
                        rateMode: event.target.value as typeof fixedIncomeState.rateMode,
                      }))
                    }
                  >
                    {Object.entries(FIXED_INCOME_RATE_MODE_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-rate-pct">
                    Taxa ({fixedIncomeState.rateMode === 'PCT_CDI' ? '% do CDI' : fixedIncomeState.rateMode === 'SPREAD' ? 'Indexador + %' : 'Taxa fixa'})
                  </Label>
                  <Input
                    id="add-fi-rate-pct"
                    data-testid="add-fi-rate-pct"
                    inputMode="decimal"
                    value={fixedIncomeState.ratePct}
                    onChange={(event) =>
                      setFixedIncomeState(prev => ({ ...prev, ratePct: event.target.value }))
                    }
                    placeholder={fixedIncomeState.rateMode === 'PCT_CDI' ? '100' : fixedIncomeState.rateMode === 'SPREAD' ? '5.5' : '10.5'}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-maturity">Vencimento (opcional)</Label>
                  <Input
                    id="add-fi-maturity"
                    data-testid="add-fi-maturity"
                    type="date"
                    value={fixedIncomeState.maturityDate}
                    onChange={(event) =>
                      setFixedIncomeState(prev => ({ ...prev, maturityDate: event.target.value }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-issue">Emissão (opcional)</Label>
                  <Input
                    id="add-fi-issue"
                    data-testid="add-fi-issue"
                    type="date"
                    value={fixedIncomeState.issueDate}
                    onChange={(event) =>
                      setFixedIncomeState(prev => ({ ...prev, issueDate: event.target.value }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-issuer">Emissor (opcional)</Label>
                  <Input
                    id="add-fi-issuer"
                    data-testid="add-fi-issuer"
                    value={fixedIncomeState.issuer}
                    onChange={(event) =>
                      setFixedIncomeState(prev => ({ ...prev, issuer: event.target.value }))
                    }
                    placeholder="Ex.: Itaú, Caixa, ..."
                    maxLength={120}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-liquidity">Liquidez</Label>
                  <select
                    id="add-fi-liquidity"
                    data-testid="add-fi-liquidity"
                    className={selectClass}
                    value={fixedIncomeState.liquidity}
                    onChange={(event) =>
                      setFixedIncomeState(prev => ({
                        ...prev,
                        liquidity: event.target.value as typeof fixedIncomeState.liquidity,
                      }))
                    }
                  >
                    {Object.entries(FIXED_INCOME_LIQUIDITY_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fi-manual-pu">PU manual (opcional)</Label>
                  <Input
                    id="add-fi-manual-pu"
                    data-testid="add-fi-manual-pu"
                    inputMode="decimal"
                    value={fixedIncomeState.manualUnitPrice}
                    onChange={(event) =>
                      setFixedIncomeState(prev => ({ ...prev, manualUnitPrice: event.target.value }))
                    }
                    placeholder="Ex.: 10.50"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm">
                    <input
                      type="checkbox"
                      id="add-fi-tax-exempt"
                      data-testid="add-fi-tax-exempt"
                      checked={fixedIncomeState.isTaxExempt}
                      onChange={(event) =>
                        setFixedIncomeState(prev => ({ ...prev, isTaxExempt: event.target.checked }))
                      }
                      className="rounded border-border"
                    />
                    <span>Isento de Imposto de Renda</span>
                  </label>
                </div>

                <div className="space-y-1.5">
                  {isTesouroLoading ? (
                    <div className="h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-muted-foreground animate-pulse">
                      Carregando títulos do Tesouro Direto...
                    </div>
                  ) : (
                    (() => {
                      const availableTesouroOptions =
                        !portfolio.isDemoMode && tesouroOptions.length > 0
                          ? tesouroOptions
                          : STATIC_TESOURO_OPTIONS;
                      const isKnownOption = availableTesouroOptions.some(
                        (opt) => opt.code === fixedIncomeState.tesouroCode,
                      );
                      const selectValue = isKnownOption
                        ? fixedIncomeState.tesouroCode
                        : '';
                      return (
                        <>
                          <Label htmlFor="add-fi-tesouro-selector">
                            Tesouro Direto
                            <span className="ml-1 text-xs text-muted-foreground">
                              (opcional)
                            </span>
                          </Label>
                          <div className="space-y-2">
                            <select
                              id="add-fi-tesouro-selector"
                              data-testid="add-fi-tesouro-selector"
                              className={selectClass}
                              value={selectValue}
                              onChange={(event) => {
                                const code = event.target.value;
                                setFixedIncomeState((prev) => ({
                                  ...prev,
                                  tesouroCode: code,
                                  subType: code.startsWith('TESOURO_')
                                    ? code.includes('SELIC')
                                      ? 'TESOURO_SELIC'
                                      : code.includes('IPCA')
                                        ? 'TESOURO_IPCA'
                                        : code.includes('RENDA_MAIS') ||
                                            code.includes('APOSENTADORIA')
                                          ? 'TESOURO_RENDA_MAIS'
                                          : code.includes('EDUCA_MAIS')
                                            ? 'TESOURO_EDUCA_MAIS'
                                            : 'TESOURO_PREFIXADO'
                                    : prev.subType,
                                }));
                              }}
                            >
                              <option value="">Outro (digitar código)</option>
                              {availableTesouroOptions.map((opt) => (
                                <option key={opt.code} value={opt.code}>
                                  {opt.title}
                                </option>
                              ))}
                            </select>
                            {!isKnownOption ? (
                              <Input
                                id="add-fi-tesouro-custom"
                                data-testid="add-fi-tesouro-custom"
                                placeholder="Ex.: TESOURO_SELIC_2029"
                                value={fixedIncomeState.tesouroCode}
                                onChange={(event) =>
                                  setFixedIncomeState((prev) => ({
                                    ...prev,
                                    tesouroCode: event.target.value
                                      .toUpperCase()
                                      .replace(/\s+/g, '_'),
                                  }))
                                }
                              />
                            ) : null}
                            <div className="text-xs text-muted-foreground">
                              Código:{' '}
                              <code className="rounded bg-muted px-1">
                                {fixedIncomeState.tesouroCode || '—'}
                              </code>
                            </div>
                          </div>
                        </>
                      );
                    })()
                  )}
                </div>
              </div>

              {errors.fixedIncome ? (
                <p role="alert" className="text-xs text-negative">
                  {errors.fixedIncome}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Fund Fields */}
          {assetClass === 'FUND' ? (
            <div className="space-y-4 border-t border-border pt-4">
              <h3 className="text-sm font-semibold">Dados do Fundo</h3>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="add-fund-cnpj">
                    CNPJ <span className="text-xs text-muted-foreground">(obrigatório)</span>
                  </Label>
                  <Input
                    id="add-fund-cnpj"
                    data-testid="add-fund-cnpj"
                    value={fundCnpj}
                    onChange={(event) => setFundCnpj(event.target.value)}
                    placeholder="00.000.000/0001-00"
                    maxLength={18}
                  />
                  <p className="text-xs text-muted-foreground">
                    Formato: 00.000.000/0001-00
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="add-fund-tax-regime">Regime tributário</Label>
                  <select
                    id="add-fund-tax-regime"
                    data-testid="add-fund-tax-regime"
                    className={selectClass}
                    value={fundTaxRegime}
                    onChange={(event) =>
                      setFundTaxRegime(event.target.value as typeof fundTaxRegime)
                    }
                  >
                    {Object.entries(FUND_TAX_REGIME_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      data-testid="add-fund-come-cotas"
                      checked={fundHasComeCotas}
                      onChange={(event) => setFundHasComeCotas(event.target.checked)}
                      className="rounded border-border"
                    />
                    <span>Possui come-cotas (antecipação semestral)</span>
                  </label>
                </div>
              </div>

              {errors.fund ? (
                <p role="alert" className="text-xs text-negative">
                  {errors.fund}
                </p>
              ) : null}
            </div>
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
