'use client';

import * as React from 'react';
import { AlertTriangle, Pencil, Save, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { useZenMode } from '@/hooks/useZenMode';
import { formatCivilDateShort } from '@/components/charts/chart-format';
import {
  FIXED_INCOME_INDEXER_LABELS,
  FIXED_INCOME_LIQUIDITY_LABELS,
  FIXED_INCOME_SUBTYPE_LABELS,
  FUND_TAX_REGIME_LABELS,
  isValidPositiveDecimal,
} from '@/components/market/market-utils';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  asDecimalString,
  type AssetConfig,
  type AssetId,
} from '@/lib/domain/types';
import type { FixedIncomeValuationResult } from '@/lib/finance/fixed-income';
import type { FundCvmQuotaRecord } from '@/lib/market/contracts';
import { FIXED_INCOME_PRICE_SOURCE_LABELS } from './asset-detail-helpers';

interface ManualUnitPriceEditorProps {
  assetId: AssetId;
  currentValue: string | null;
}

function ManualUnitPriceEditor({
  assetId,
  currentValue,
}: ManualUnitPriceEditorProps) {
  const { portfolio } = useAppWorkspace();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(currentValue ?? '');
  const [saving, setSaving] = React.useState(false);

  const startEdit = () => {
    setDraft(currentValue ?? '');
    setEditing(true);
  };

  const cancelEdit = () => {
    setDraft(currentValue ?? '');
    setEditing(false);
  };

  const clearManualPrice = async () => {
    setSaving(true);
    try {
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: current.assets.map((item) => {
          if (item.id !== assetId) return item;
          if (!item.fixedIncomeSpec) return item;
          const nextSpec = { ...item.fixedIncomeSpec };
          delete nextSpec.manualUnitPrice;
          return { ...item, fixedIncomeSpec: nextSpec };
        }),
      }));
      if (!saved) {
        toast.error('Não foi possível limpar o PU manual.');
        return;
      }
      toast.success('PU manual removido.');
      setEditing(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Não foi possível limpar o PU manual.',
      );
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    const trimmed = draft.trim().replace(',', '.');
    if (trimmed.length === 0) {
      await clearManualPrice();
      return;
    }
    if (!isValidPositiveDecimal(trimmed)) {
      toast.error('Informe um preço unitário válido (maior que zero).');
      return;
    }
    setSaving(true);
    try {
      const saved = await portfolio.updatePortfolio((current) => ({
        ...current,
        assets: current.assets.map((item) => {
          if (item.id !== assetId) return item;
          if (!item.fixedIncomeSpec) return item;
          return {
            ...item,
            fixedIncomeSpec: {
              ...item.fixedIncomeSpec,
              manualUnitPrice: asDecimalString(trimmed),
            },
          };
        }),
      }));
      if (!saved) {
        toast.error('Não foi possível salvar o PU manual.');
        return;
      }
      toast.success('PU manual atualizado.');
      setEditing(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Não foi possível salvar o PU manual.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <div className="flex items-center gap-2">
        <p className="font-medium">
          {currentValue ? (
            <MoneyValue value={currentValue} kind="currency" />
          ) : (
            <span className="text-xs text-muted-foreground">Não informado</span>
          )}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={startEdit}
          aria-label="Editar PU manual"
        >
          <Pencil className="size-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="text"
          inputMode="decimal"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="0,00"
          aria-label="PU manual"
          className="h-9 max-w-[140px]"
          disabled={saving}
        />
        <Button
          type="button"
          size="sm"
          onClick={saveEdit}
          disabled={saving}
          aria-label="Salvar PU manual"
        >
          <Save className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={cancelEdit}
          disabled={saving}
          aria-label="Cancelar edição de PU manual"
        >
          <X className="size-3.5" />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Preço unitário manual de referência. Deixe vazio para remover.
      </p>
    </div>
  );
}

interface AssetDetailValuationSectionProps {
  asset: AssetConfig;
  fixedIncomeValuation: FixedIncomeValuationResult | null;
  fixedIncomeDaysToMaturity: number | null;
}

export function AssetDetailValuationSection({
  asset,
  fixedIncomeValuation,
  fixedIncomeDaysToMaturity,
}: AssetDetailValuationSectionProps) {
  return (
    <>
      {fixedIncomeValuation ? (
        <section
          data-testid="fixed-income-summary"
          aria-label={`Resumo de Renda Fixa de ${asset.ticker}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Resumo de Renda Fixa
            </h2>
            <Badge variant="neutral">Estimativa matemática</Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Valores estimados a partir da marcação atual do título, sem
            recomendação de aquisição ou resgate.
          </p>
          <div
            data-testid="fixed-income-valuation"
            className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div data-testid="fixed-income-gross-value">
              <p className="text-xs text-muted-foreground">Valor Bruto</p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                <MoneyValue
                  value={fixedIncomeValuation.grossValue}
                  kind="currency"
                />
              </p>
            </div>
            <div data-testid="fixed-income-ir-estimate">
              <p className="text-xs text-muted-foreground">
                IR Regressivo Estimado
              </p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                <MoneyValue
                  value={fixedIncomeValuation.estimatedIrRatePct}
                  kind="percent"
                />{' '}
                <MoneyValue
                  value={fixedIncomeValuation.estimatedIrAmount}
                  kind="currency"
                />
              </p>
              {fixedIncomeValuation.isTaxExempt ? (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Isento de IR
                </p>
              ) : null}
            </div>
            <div data-testid="fixed-income-net-value">
              <p className="text-xs text-muted-foreground">
                Valor Líquido Estimado
              </p>
              <p className="mt-1 text-base font-semibold tabular-nums">
                <MoneyValue
                  value={fixedIncomeValuation.estimatedNetValue}
                  kind="currency"
                />
              </p>
            </div>
            <div data-testid="fixed-income-days-to-maturity">
              <p className="text-xs text-muted-foreground">
                Dias até o vencimento
              </p>
              {fixedIncomeDaysToMaturity === null ? (
                <p className="mt-1 text-sm font-medium text-foreground">
                  Sem vencimento informado
                </p>
              ) : fixedIncomeDaysToMaturity < 0 ? (
                <p className="mt-1 text-sm font-medium tabular-nums">
                  Vencido há {Math.abs(fixedIncomeDaysToMaturity)} dias
                </p>
              ) : fixedIncomeDaysToMaturity === 0 ? (
                <p className="mt-1 text-sm font-medium text-foreground">
                  Vence hoje
                </p>
              ) : (
                <p className="mt-1 text-sm font-medium tabular-nums">
                  {fixedIncomeDaysToMaturity} dias
                </p>
              )}
              {asset.fixedIncomeSpec?.maturityDate ? (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Vencimento{' '}
                  {formatCivilDateShort(asset.fixedIncomeSpec.maturityDate)}
                </p>
              ) : null}
            </div>
            <div data-testid="fixed-income-price-source">
              <p className="text-xs text-muted-foreground">
                Fonte da marcação
              </p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {
                  FIXED_INCOME_PRICE_SOURCE_LABELS[
                    fixedIncomeValuation.priceSource
                  ]
                }
              </p>
            </div>
          </div>
        </section>
      ) : null}

    </>
  );
}

interface AssetDetailSpecSectionsProps {
  asset: AssetConfig;
  fundQuotas: Record<string, FundCvmQuotaRecord> | undefined;
}

export function AssetDetailSpecSections({
  asset,
  fundQuotas,
}: AssetDetailSpecSectionsProps) {
  const { isZenMode } = useZenMode();
  return (
    <>
      {/* Fixed Income Detail Section */}
      {asset.assetClass === 'FIXED_INCOME' && asset.fixedIncomeSpec ? (
        <section
          data-testid="fixed-income-detail-section"
          aria-label={`Especificação de Renda Fixa de ${asset.ticker}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-foreground">
            Especificação de Renda Fixa
            <GlossaryHelp
              termKey={
                asset.fixedIncomeSpec.subType.startsWith('TESOURO_')
                  ? 'tesouro_direto'
                  : 'marcacao_na_curva'
              }
              ariaLabel="Explicação sobre marcação na curva e Tesouro Direto"
            />
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Subtipo</p>
              <p className="font-medium">
                {FIXED_INCOME_SUBTYPE_LABELS[asset.fixedIncomeSpec.subType] ?? asset.fixedIncomeSpec.subType}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Indexador</p>
              <p className="font-medium">
                {FIXED_INCOME_INDEXER_LABELS[asset.fixedIncomeSpec.indexer] ?? asset.fixedIncomeSpec.indexer}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Taxa contratada</p>
              <p className="font-medium tabular-nums">
                <MoneyValue value={asset.fixedIncomeSpec.ratePct} kind="percent" sensitive={true} /> {' '}
                {asset.fixedIncomeSpec.rateMode === 'PCT_CDI' ? 'do CDI' : asset.fixedIncomeSpec.rateMode === 'SPREAD' ? 'do indexador' : 'a.a.'}
              </p>
            </div>
            {asset.fixedIncomeSpec.maturityDate ? (
              <div>
                <p className="text-xs text-muted-foreground">Vencimento</p>
                <p className="font-medium">{formatCivilDateShort(asset.fixedIncomeSpec.maturityDate)}</p>
              </div>
            ) : null}
            {asset.fixedIncomeSpec.issueDate ? (
              <div>
                <p className="text-xs text-muted-foreground">Emissão</p>
                <p className="font-medium">{formatCivilDateShort(asset.fixedIncomeSpec.issueDate)}</p>
              </div>
            ) : null}
            {asset.fixedIncomeSpec.issuer ? (
              <div>
                <p className="text-xs text-muted-foreground">Emissor</p>
                <p className="font-medium">{asset.fixedIncomeSpec.issuer}</p>
              </div>
            ) : null}
            {asset.fixedIncomeSpec.liquidity ? (
              <div>
                <p className="text-xs text-muted-foreground">Liquidez</p>
                <p className="font-medium">
                  {FIXED_INCOME_LIQUIDITY_LABELS[asset.fixedIncomeSpec.liquidity]}
                </p>
              </div>
            ) : null}
            <div>
              <p className="text-xs text-muted-foreground">PU manual</p>
              <ManualUnitPriceEditor
                assetId={asset.id}
                currentValue={asset.fixedIncomeSpec.manualUnitPrice ?? null}
              />
            </div>
            {asset.fixedIncomeSpec.isTaxExempt ? (
              <div className="sm:col-span-2">
                <Badge variant="neutral" data-testid="tax-exempt-badge">
                  Isento de IR
                </Badge>
                <p className="mt-1 text-xs text-muted-foreground">
                  Isento de Imposto de Renda sobre rendimentos.
                </p>
              </div>
            ) : null}
          </div>
          {!asset.fixedIncomeSpec.isTaxExempt ? (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-dashed border-border bg-surface-muted/40 p-3">
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  Imposto de Renda regressivo (informativo)
                  <GlossaryHelp
                    termKey="irrf_fonte"
                    ariaLabel="Explicação sobre retenção de IR na fonte"
                  />
                </p>
                <p className="text-xs leading-6 text-muted-foreground">
                  O IR sobre renda fixa brasileira segue alíquota regressiva: 22,5% em prazos
                  de até 180 dias, reduzindo ao longo dos meses, até 15% acima de 24 meses.
                  Informação educativa, não constitui cálculo tributário.
                </p>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Fund Detail Section */}
      {asset.assetClass === 'FUND' && asset.fundSpec ? (
        <section
          data-testid="fund-detail-section"
          aria-label={`Dados do Fundo de ${asset.ticker}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-foreground">
            Dados do Fundo
            <GlossaryHelp
              termKey="cnpj_fundo"
              ariaLabel="Explicação sobre consulta de cota CVM por CNPJ"
            />
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">CNPJ</p>
              <p className="font-medium monospace">
                {isZenMode ? '••.•••.•••/••••-••' : asset.fundSpec.cnpj}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Regime tributário</p>
              <p className="font-medium">
                {FUND_TAX_REGIME_LABELS[asset.fundSpec.fundTaxRegime] ?? asset.fundSpec.fundTaxRegime}
              </p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  Come-cotas
                  <GlossaryHelp
                    termKey="come_cotas"
                    ariaLabel="Explicação sobre come-cotas e antecipação de IR"
                  />
                </span>
              </p>
              <div className="flex items-center gap-2">
                {asset.fundSpec.hasComeCotas ? (
                  <>
                    <Badge variant="positive">Sim</Badge>
                    <span className="text-xs text-muted-foreground">
                      Antecipação semestral em maio e novembro
                    </span>
                  </>
                ) : (
                  <>
                    <Badge variant="neutral">Não</Badge>
                    <span className="text-xs text-muted-foreground">
                      Sem come-cotas semestral
                    </span>
                  </>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Cota CVM (mais recente)</p>
              {(() => {
                const cnpjDigits = asset.fundSpec.cnpj.replace(/\D/g, '');
                const quota =
                  fundQuotas && cnpjDigits.length > 0
                    ? (fundQuotas[cnpjDigits] ??
                        fundQuotas[asset.fundSpec.cnpj] ??
                        Object.values(fundQuotas).find(
                          (item) => item.cnpj.replace(/\D/g, '') === cnpjDigits,
                        ))
                    : undefined;
                if (!quota) {
                  return (
                    <p className="text-xs text-muted-foreground">Indisponível</p>
                  );
                }
                return (
                  <div>
                    <MoneyValue value={quota.quotaValue} kind="currency" className="font-medium" />
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Referência: {formatCivilDateShort(quota.referenceDate)}
                    </p>
                    {quota.netEquity ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Patrimônio líquido:{' '}
                        <MoneyValue value={quota.netEquity} kind="currency" />
                      </p>
                    ) : null}
                  </div>
                );
              })()}
            </div>
          </div>
        </section>
      ) : null}

    </>
  );
}
