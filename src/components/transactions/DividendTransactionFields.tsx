import type { Dispatch, SetStateAction } from 'react';
import Decimal from 'decimal.js';
import { Calculator } from 'lucide-react';

import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { ZenInput } from '@/components/shared/ZenInput';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { UseMarketDataResult } from '@/hooks/useMarketData';
import type { DividendType, PortfolioState } from '@/lib/domain/types';
import {
  ASSET_CLASS_LABELS,
  DIVIDEND_TYPE_LABELS,
  jcpRateLabel,
  moneyToInput,
  parseDecimalInput,
} from './utils';

interface DividendTransactionFieldsProps {
  assets: PortfolioState['assets'];
  dividendAssetId: string; setDividendAssetId: Dispatch<SetStateAction<string>>;
  dividendType: DividendType; setDividendType: Dispatch<SetStateAction<DividendType>>;
  payDate: string; setPayDate: Dispatch<SetStateAction<string>>;
  exDate: string; setExDate: Dispatch<SetStateAction<string>>;
  grossAmount: string; setGrossAmount: Dispatch<SetStateAction<string>>;
  withholdingTax: string; setWithholdingTax: Dispatch<SetStateAction<string>>;
  dividendFxRateToBrl: string; setDividendFxRateToBrl: Dispatch<SetStateAction<string>>;
  dividendNote: string; setDividendNote: Dispatch<SetStateAction<string>>;
  effectiveWithholding: string;
  effectiveNet: string;
  taxRatePercent: number;
  normalizedGrossForSummary: string;
  normalizedWithholdingForSummary: string;
  isDividendUsdOrInternational: boolean;
  market: UseMarketDataResult;
}

export function DividendTransactionFields({
  assets, dividendAssetId, setDividendAssetId,
  dividendType, setDividendType, payDate, setPayDate, exDate, setExDate,
  grossAmount, setGrossAmount, withholdingTax, setWithholdingTax,
  dividendFxRateToBrl, setDividendFxRateToBrl, dividendNote, setDividendNote,
  effectiveWithholding, effectiveNet, taxRatePercent,
  normalizedGrossForSummary, normalizedWithholdingForSummary,
  isDividendUsdOrInternational, market,
}: DividendTransactionFieldsProps) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="dividend-asset">Ativo</Label>
          <select
            id="dividend-asset"
            data-testid="dividend-asset-select"
            value={dividendAssetId}
            onChange={(event) => setDividendAssetId(event.target.value)}
            disabled={assets.length === 0}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none disabled:cursor-not-allowed disabled:opacity-60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {assets.length === 0 ? (
              <option value="">Cadastre um ativo primeiro</option>
            ) : null}
            {assets.map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.ticker} — {ASSET_CLASS_LABELS[asset.assetClass]}
              </option>
            ))}
          </select>
          {assets.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Registre uma ordem com um ticker para cadastrar o primeiro ativo.
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dividend-type">Tipo de provento</Label>
          <select
            id="dividend-type"
            data-testid="dividend-type-select"
            value={dividendType}
            onChange={(event) => {
              const next = event.target.value as DividendType;
              setDividendType(next);
              if (next === 'JCP') return;
              if (isDividendUsdOrInternational) {
                const gross = parseDecimalInput(grossAmount);
                setWithholdingTax(
                  gross ? gross.times(0.3).toFixed(2) : '0',
                );
              } else {
                setWithholdingTax('0');
              }
            }}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {(['DIVIDEND', 'JCP', 'FII_YIELD'] as const).map((type) => (
              <option key={type} value={type}>
                {DIVIDEND_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dividend-pay-date">Data de pagamento</Label>
          <Input
            id="dividend-pay-date"
            data-testid="dividend-pay-date-input"
            type="date"
            value={payDate}
            onChange={(event) => setPayDate(event.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dividend-ex-date">Data ex (opcional)</Label>
          <Input
            id="dividend-ex-date"
            data-testid="dividend-ex-date-input"
            type="date"
            value={exDate}
            onChange={(event) => setExDate(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dividend-gross">
            {isDividendUsdOrInternational ? 'Valor bruto (US$)' : 'Valor bruto (R$)'}
          </Label>
          <ZenInput
            sensitive
            id="dividend-gross"
            data-testid="dividend-gross-input"
            value={grossAmount}
            onChange={(event) => {
              setGrossAmount(event.target.value);
              if (
                isDividendUsdOrInternational &&
                dividendType !== 'JCP'
              ) {
                const gross = parseDecimalInput(event.target.value);
                setWithholdingTax(
                  gross ? gross.times(0.3).toFixed(2) : '0',
                );
              }
            }}
            inputMode="decimal"
            placeholder="Ex.: 100,00"
            required
          />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="dividend-withholding">
              {isDividendUsdOrInternational
                ? 'Imposto retido na fonte EUA'
                : 'IRRF retido (R$)'}
            </Label>
            {isDividendUsdOrInternational ? (
              <GlossaryHelp termKey="lei_14754_offshore" />
            ) : null}
          </div>
          <ZenInput
            sensitive
            id="dividend-withholding"
            data-testid="dividend-withholding-input"
            value={
              dividendType === 'JCP'
                ? moneyToInput(new Decimal(effectiveWithholding || 0))
                : withholdingTax
            }
            onChange={(event) => setWithholdingTax(event.target.value)}
            readOnly={dividendType === 'JCP'}
            inputMode="decimal"
            placeholder="0,00"
          />
          {isDividendUsdOrInternational ? (
            <p className="text-[11px] text-muted-foreground">
              Retenção na fonte de 30% sobre dividendos pagos por
              empresas dos EUA (retenção padrão na fonte nos EUA), aplicada
              antes do valor líquido ser creditado. Valor editável.
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="dividend-net">
            {isDividendUsdOrInternational
              ? 'Valor líquido (US$)'
              : 'Valor líquido (R$)'}
          </Label>
          <ZenInput
            sensitive
            id="dividend-net"
            data-testid="dividend-net-input"
            value={moneyToInput(new Decimal(effectiveNet || 0))}
            readOnly
            inputMode="decimal"
          />
        </div>
        {isDividendUsdOrInternational ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="dividend-fx-rate">
                Câmbio USD/BRL na data
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                id="dividend-use-current-fx"
                data-testid="dividend-use-current-fx"
                onClick={() => {
                  const usdBrl = market.macro?.usdBrl?.value;
                  if (usdBrl) {
                    setDividendFxRateToBrl(usdBrl);
                  }
                }}
                disabled={!market.macro?.usdBrl?.value}
              >
                Usar câmbio atual
              </Button>
            </div>
            <ZenInput
              sensitive
              id="dividend-fx-rate"
              data-testid="dividend-fx-rate-input"
              value={dividendFxRateToBrl}
              onChange={(event) =>
                setDividendFxRateToBrl(event.target.value)
              }
              inputMode="decimal"
              placeholder="Ex.: 5,4200"
            />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="dividend-tax-rate">Alíquota do IRRF</Label>
          <Input
            id="dividend-tax-rate"
            data-testid="dividend-tax-rate-input"
            value={`${taxRatePercent.toLocaleString('pt-BR', {
              maximumFractionDigits: 2,
            })}%`}
            readOnly
          />
        </div>
      </div>

      {dividendType === 'JCP' ? (
        <div
          data-testid="dividend-jcp-note"
          className="flex items-start gap-2 rounded-md border border-border-subtle bg-muted/50 px-3 py-2 text-xs text-muted-foreground"
        >
          <Calculator aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            {jcpRateLabel(payDate)} O IRRF e o valor líquido são calculados
            automaticamente conforme a data de pagamento.
          </span>
        </div>
      ) : null}

      <div className="rounded-lg border border-border-subtle bg-background p-3">
        <p className="text-xs font-medium text-muted-foreground">
          Resumo do provento
        </p>
        <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Bruto</dt>
            <dd>
              <MoneyValue
                value={normalizedGrossForSummary}
                currency={isDividendUsdOrInternational ? 'USD' : 'BRL'}
              />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">IRRF</dt>
            <dd>
              <MoneyValue
                value={normalizedWithholdingForSummary}
                currency={isDividendUsdOrInternational ? 'USD' : 'BRL'}
              />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Líquido</dt>
            <dd>
              <MoneyValue
                value={effectiveNet || '0'}
                currency={isDividendUsdOrInternational ? 'USD' : 'BRL'}
              />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Alíquota</dt>
            <dd>
              <MoneyValue value={taxRatePercent} kind="percent" />
            </dd>
          </div>
        </dl>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="dividend-note">Observação (opcional)</Label>
        <Textarea
          id="dividend-note"
          data-testid="dividend-note-input"
          value={dividendNote}
          onChange={(event) => setDividendNote(event.target.value)}
          maxLength={500}
          rows={2}
          placeholder="Notas pessoais sobre este provento"
        />
      </div>
    </div>
  );
}
