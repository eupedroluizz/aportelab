'use client';

import * as React from 'react';
import { Pencil } from 'lucide-react';
import { toast } from 'sonner';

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
import { DEFAULT_PROXIMITY_BAND_PCT } from '@/lib/domain/constants';
import {
  asCivilDate,
  asDecimalString,
  type AssetConfig,
  type AssetManualOverrides,
  type ValuationRuleType,
} from '@/lib/domain/types';
import {
  buildRuleFromInput,
  isValidDecimal,
  isValidNonNegativeDecimal,
  isValidPositiveDecimal,
  normalizeDecimalInput,
  VALUATION_RULE_LABELS,
} from './market-utils';

export interface CriteriaEditorDialogProps {
  asset: AssetConfig;
  /** Optional custom trigger. Omitted renders the row edit button. */
  trigger?: React.ReactNode;
}

const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

/**
 * Quick editor for `valuationRule` and `manualOverrides` persisted through
 * `portfolio.updatePortfolio`. All copy is neutral/user-defined (CVM safe).
 */
export function CriteriaEditorDialog({
  asset,
  trigger,
}: CriteriaEditorDialogProps) {
  const { portfolio } = useAppWorkspace();
  const [open, setOpen] = React.useState(false);

  const [ruleType, setRuleType] = React.useState<ValuationRuleType>(
    asset.valuationRule.type,
  );
  const [targetDyPct, setTargetDyPct] = React.useState(
    asset.valuationRule.targetDyPct ?? '',
  );
  const [manualCeilingRule, setManualCeilingRule] = React.useState(
    asset.valuationRule.manualCeiling ?? '',
  );
  const [pvpCapRule, setPvpCapRule] = React.useState(
    asset.valuationRule.pvpCap ?? '',
  );
  const [plCapRule, setPlCapRule] = React.useState(
    asset.valuationRule.plCap ?? '',
  );
  const [bazinBasis, setBazinBasis] = React.useState<'AVG_5Y' | 'TTM_12M'>(
    asset.valuationRule.bazinBasis ?? 'AVG_5Y',
  );
  const [proximityBandPct, setProximityBandPct] = React.useState(
    String(asset.valuationRule.proximityBandPct ?? DEFAULT_PROXIMITY_BAND_PCT),
  );

  const [vpReference, setVpReference] = React.useState(
    asset.manualOverrides?.vpReference ?? '',
  );
  const [lpa, setLpa] = React.useState(asset.manualOverrides?.lpa ?? '');
  const [vpa, setVpa] = React.useState(asset.manualOverrides?.vpa ?? '');
  const [dpaBase, setDpaBase] = React.useState(
    asset.manualOverrides?.dpaBase ?? '',
  );
  const [manualCeilingOverride, setManualCeilingOverride] = React.useState(
    asset.manualOverrides?.manualCeiling ?? '',
  );
  const [pvpCapOverride, setPvpCapOverride] = React.useState(
    asset.manualOverrides?.pvpCap ?? '',
  );

  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setRuleType(asset.valuationRule.type);
      setTargetDyPct(asset.valuationRule.targetDyPct ?? '');
      setManualCeilingRule(asset.valuationRule.manualCeiling ?? '');
      setPvpCapRule(asset.valuationRule.pvpCap ?? '');
      setPlCapRule(asset.valuationRule.plCap ?? '');
      setBazinBasis(asset.valuationRule.bazinBasis ?? 'AVG_5Y');
      setProximityBandPct(
        String(
          asset.valuationRule.proximityBandPct ?? DEFAULT_PROXIMITY_BAND_PCT,
        ),
      );
      setVpReference(asset.manualOverrides?.vpReference ?? '');
      setLpa(asset.manualOverrides?.lpa ?? '');
      setVpa(asset.manualOverrides?.vpa ?? '');
      setDpaBase(asset.manualOverrides?.dpaBase ?? '');
      setManualCeilingOverride(asset.manualOverrides?.manualCeiling ?? '');
      setPvpCapOverride(asset.manualOverrides?.pvpCap ?? '');
      setError(null);
    }
    setOpen(next);
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const built = buildRuleFromInput(
      ruleType,
      {
        targetDyPct,
        manualCeiling: manualCeilingRule,
        pvpCap: pvpCapRule,
        plCap: plCapRule,
        bazinBasis,
        proximityBandPct,
      },
      DEFAULT_PROXIMITY_BAND_PCT,
    );
    if (built.error || !built.rule) {
      setError(built.error ?? 'Critério inválido.');
      return;
    }

    const overrides: AssetManualOverrides = {};
    const checks: Array<{
      label: string;
      raw: string;
      set: (value: string) => void;
      kind: 'positive' | 'decimal' | 'nonNegative';
    }> = [
      {
        label: 'VP de referência',
        raw: vpReference,
        set: (value) => {
          overrides.vpReference = asDecimalString(value);
        },
        kind: 'positive',
      },
      {
        label: 'LPA',
        raw: lpa,
        set: (value) => {
          overrides.lpa = asDecimalString(value);
        },
        kind: 'decimal',
      },
      {
        label: 'VPA',
        raw: vpa,
        set: (value) => {
          overrides.vpa = asDecimalString(value);
        },
        kind: 'decimal',
      },
      {
        label: 'DPA base',
        raw: dpaBase,
        set: (value) => {
          overrides.dpaBase = asDecimalString(value);
        },
        kind: 'nonNegative',
      },
      {
        label: 'Teto manual (override)',
        raw: manualCeilingOverride,
        set: (value) => {
          overrides.manualCeiling = asDecimalString(value);
        },
        kind: 'positive',
      },
      {
        label: 'Teto de P/VP (override)',
        raw: pvpCapOverride,
        set: (value) => {
          overrides.pvpCap = asDecimalString(value);
        },
        kind: 'positive',
      },
    ];

    for (const check of checks) {
      const raw = check.raw.trim();
      if (raw.length === 0) continue;
      const valid =
        check.kind === 'positive'
          ? isValidPositiveDecimal(raw)
          : check.kind === 'nonNegative'
            ? isValidNonNegativeDecimal(raw)
            : isValidDecimal(raw);
      if (!valid) {
        setError(`Valor inválido em "${check.label}".`);
        return;
      }
      check.set(normalizeDecimalInput(raw));
    }

    let nextOverrides: AssetManualOverrides | undefined;
    if (Object.keys(overrides).length > 0) {
      if (asset.manualOverrides?.vpReferenceDate && overrides.vpReference) {
        // Keep the original CVM reference date when VP is manually overridden.
        overrides.vpReferenceDate = asCivilDate(
          asset.manualOverrides.vpReferenceDate,
        );
      }
      overrides.updatedAt = new Date().toISOString();
      nextOverrides = overrides;
    }

    setIsSaving(true);
    try {
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: current.assets.map((item) =>
          item.id === asset.id
            ? {
                ...item,
                valuationRule: built.rule!,
                ...(nextOverrides
                  ? { manualOverrides: nextOverrides }
                  : { manualOverrides: undefined }),
              }
            : item,
        ),
      }));
      if (!saved) {
        toast.error('Não foi possível salvar o critério.');
        return;
      }
      toast.success(`Critério de ${asset.ticker} atualizado.`);
      setOpen(false);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'Não foi possível salvar o critério.',
      );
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
            variant="ghost"
            size="sm"
            data-testid={`edit-criteria-${asset.ticker}`}
            aria-label={`Editar Critério / Override de ${asset.ticker}`}
          >
            <Pencil aria-hidden="true" className="size-3.5" />
            <span className="hidden xl:inline">Editar Critério / Override</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Editar Critério / Override — {asset.ticker}</DialogTitle>
          <DialogDescription>
            Defina o critério matemático e os valores manuais usados na
            avaliação deste ativo. Nenhuma recomendação é gerada: a comparação
            é feita apenas contra os seus parâmetros.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="space-y-5" noValidate>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              Critério matemático
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`criteria-rule-type-${asset.id}`}>Tipo de critério</Label>
                <select
                  id={`criteria-rule-type-${asset.id}`}
                  data-testid="criteria-rule-type"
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
                <Label htmlFor={`criteria-band-${asset.id}`}>
                  Banda de proximidade (±%)
                </Label>
                <Input
                  id={`criteria-band-${asset.id}`}
                  data-testid="criteria-proximity-band"
                  inputMode="decimal"
                  value={proximityBandPct}
                  onChange={(event) => setProximityBandPct(event.target.value)}
                />
              </div>

              {ruleType === 'BAZIN' ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor={`criteria-dy-${asset.id}`}>DY alvo (%)</Label>
                    <Input
                      id={`criteria-dy-${asset.id}`}
                      data-testid="criteria-target-dy"
                      inputMode="decimal"
                      value={targetDyPct}
                      onChange={(event) => setTargetDyPct(event.target.value)}
                      placeholder="Ex.: 6"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`criteria-bazin-basis-${asset.id}`}>
                      Base do DY
                    </Label>
                    <select
                      id={`criteria-bazin-basis-${asset.id}`}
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
                </>
              ) : null}

              {ruleType === 'MANUAL_CEILING' ? (
                <div className="space-y-1.5">
                  <Label htmlFor={`criteria-manual-ceiling-${asset.id}`}>
                    Preço-teto manual (R$)
                  </Label>
                  <Input
                    id={`criteria-manual-ceiling-${asset.id}`}
                    data-testid="criteria-manual-ceiling"
                    inputMode="decimal"
                    value={manualCeilingRule}
                    onChange={(event) => setManualCeilingRule(event.target.value)}
                    placeholder="Ex.: 13.50"
                  />
                </div>
              ) : null}

              {ruleType === 'PVP_CAP' ? (
                <div className="space-y-1.5">
                  <Label htmlFor={`criteria-pvp-cap-${asset.id}`}>
                    Teto de P/VP
                  </Label>
                  <Input
                    id={`criteria-pvp-cap-${asset.id}`}
                    data-testid="criteria-pvp-cap"
                    inputMode="decimal"
                    value={pvpCapRule}
                    onChange={(event) => setPvpCapRule(event.target.value)}
                    placeholder="Ex.: 1.05"
                  />
                </div>
              ) : null}

              {ruleType === 'PL_CAP' ? (
                <div className="space-y-1.5">
                  <Label htmlFor={`criteria-pl-cap-${asset.id}`}>
                    Teto de P/L
                  </Label>
                  <Input
                    id={`criteria-pl-cap-${asset.id}`}
                    data-testid="criteria-pl-cap"
                    inputMode="decimal"
                    value={plCapRule}
                    onChange={(event) => setPlCapRule(event.target.value)}
                    placeholder="Ex.: 15"
                  />
                </div>
              ) : null}
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-border bg-surface/60 p-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Overrides manuais
              </h3>
              <p className="text-xs text-muted-foreground">
                Preencha apenas os campos que deseja sobrescrever. Valores em
                branco usam os dados de mercado/CVM.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`criteria-vp-ref-${asset.id}`}>
                  VP de referência (R$)
                </Label>
                <Input
                  id={`criteria-vp-ref-${asset.id}`}
                  data-testid="criteria-override-vp-reference"
                  inputMode="decimal"
                  value={vpReference}
                  onChange={(event) => setVpReference(event.target.value)}
                  placeholder="Ex.: 100.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`criteria-lpa-${asset.id}`}>LPA (R$)</Label>
                <Input
                  id={`criteria-lpa-${asset.id}`}
                  data-testid="criteria-override-lpa"
                  inputMode="decimal"
                  value={lpa}
                  onChange={(event) => setLpa(event.target.value)}
                  placeholder="Ex.: 2.50"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`criteria-vpa-${asset.id}`}>VPA (R$)</Label>
                <Input
                  id={`criteria-vpa-${asset.id}`}
                  data-testid="criteria-override-vpa"
                  inputMode="decimal"
                  value={vpa}
                  onChange={(event) => setVpa(event.target.value)}
                  placeholder="Ex.: 20.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`criteria-dpa-${asset.id}`}>DPA base (R$)</Label>
                <Input
                  id={`criteria-dpa-${asset.id}`}
                  data-testid="criteria-override-dpa-base"
                  inputMode="decimal"
                  value={dpaBase}
                  onChange={(event) => setDpaBase(event.target.value)}
                  placeholder="Ex.: 0.45"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`criteria-override-ceiling-${asset.id}`}>
                  Teto manual (override) (R$)
                </Label>
                <Input
                  id={`criteria-override-ceiling-${asset.id}`}
                  data-testid="criteria-override-manual-ceiling"
                  inputMode="decimal"
                  value={manualCeilingOverride}
                  onChange={(event) =>
                    setManualCeilingOverride(event.target.value)
                  }
                  placeholder="Ex.: 12.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`criteria-override-pvp-${asset.id}`}>
                  Teto de P/VP (override)
                </Label>
                <Input
                  id={`criteria-override-pvp-${asset.id}`}
                  data-testid="criteria-override-pvp-cap"
                  inputMode="decimal"
                  value={pvpCapOverride}
                  onChange={(event) => setPvpCapOverride(event.target.value)}
                  placeholder="Ex.: 1.00"
                />
              </div>
            </div>
          </div>

          {error ? (
            <p role="alert" className="text-xs text-negative">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              data-testid="criteria-save-button"
              disabled={isSaving}
            >
              {isSaving ? 'Salvando…' : 'Salvar critério'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
