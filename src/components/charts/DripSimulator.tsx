'use client';

import * as React from 'react';
import { Sparkles } from 'lucide-react';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useZenMode } from '@/hooks/useZenMode';
import { D, Decimal, HUNDRED, ONE, ZERO, roundDecimal, toDecimalString } from '@/lib/finance';

export interface DripSimulatorProps {
  initialEquity?: string | null;
  /** Patrimonio total real da carteira para preenchimento atalho. */
  portfolioTotalEquity?: string | null;
  /** Renda mensal estimada real da carteira para calcular DY. */
  portfolioMonthlyIncome?: string | null;
}

interface ProjectionPoint {
  month: number;
  dripTotal: Decimal;
  noDripTotal: Decimal;
}

interface DripProjection {
  dripTotal: Decimal;
  noDripTotal: Decimal;
  dripEquity: Decimal;
  noDripEquity: Decimal;
  noDripDividendsCash: Decimal;
  dripDividendsTotal: Decimal;
  totalContributed: Decimal;
  dripAdvantage: Decimal;
  finalMonthlyIncome: Decimal;
  series: ProjectionPoint[];
}

function parseDecimalInput(value: string): Decimal | null {
  const cleaned = value.trim().replace(/\s/g, '');
  if (!cleaned) return null;

  // Brazilian format: "1.234,56" (dot=thousands, comma=decimal)
  // International format: "10000.50" or "8.5"
  // If has both dot and comma: treat dot as thousands, comma as decimal
  // If has dot only: keep as-is (international format)
  // If has comma only: replace comma with dot
  let normalized: string;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    // Mixed: remove dots (thousands), replace comma with dot (decimal)
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    // Brazilian only: replace comma with dot
    normalized = cleaned.replace(',', '.');
  } else {
    // International only (dot): keep as-is
    normalized = cleaned;
  }

  try {
    const parsed = D(normalized);
    return parsed.isFinite() ? parsed : null;
  } catch {
    return null;
  }
}

function projectDrip(params: {
  initial: Decimal;
  monthlyContribution: Decimal;
  annualYieldPct: Decimal;
  annualGrowthPct: Decimal;
  months: number;
}): DripProjection {
  const { initial, monthlyContribution, annualYieldPct, annualGrowthPct, months } = params;

  const annualYieldFactor = ONE.plus(annualYieldPct.div(100));
  const annualGrowthFactor = ONE.plus(annualGrowthPct.div(100));
  const monthlyYield = annualYieldFactor.pow(D(ONE).div(12)).minus(ONE);
  const monthlyGrowth = annualGrowthFactor.pow(D(ONE).div(12)).minus(ONE);

  let price = ONE;
  let dripUnits = initial;
  let noDripUnits = initial;
  let noDripDividendsCash = ZERO;
  let dripDividendsTotal = ZERO;

  const series: ProjectionPoint[] = [
    {
      month: 0,
      dripTotal: initial,
      noDripTotal: initial,
    },
  ];

  for (let month = 1; month <= months; month += 1) {
    price = price.times(ONE.plus(monthlyGrowth));
    const contributionUnits = price.gt(ZERO)
      ? monthlyContribution.div(price)
      : ZERO;
    dripUnits = dripUnits.plus(contributionUnits);
    noDripUnits = noDripUnits.plus(contributionUnits);

    const dripDividend = dripUnits.times(price).times(monthlyYield);
    dripDividendsTotal = dripDividendsTotal.plus(dripDividend);
    if (price.gt(ZERO)) {
      dripUnits = dripUnits.plus(dripDividend.div(price));
    }

    const noDripDividend = noDripUnits.times(price).times(monthlyYield);
    noDripDividendsCash = noDripDividendsCash.plus(noDripDividend);

    series.push({
      month,
      dripTotal: dripUnits.times(price),
      noDripTotal: noDripUnits.times(price).plus(noDripDividendsCash),
    });
  }

  const dripEquity = dripUnits.times(price);
  const noDripEquity = noDripUnits.times(price);
  const totalContributed = initial.plus(monthlyContribution.times(months));
  const finalMonthlyIncome = dripEquity.times(monthlyYield);

  return {
    dripTotal: dripEquity,
    noDripTotal: noDripEquity.plus(noDripDividendsCash),
    dripEquity,
    noDripEquity,
    noDripDividendsCash,
    dripDividendsTotal,
    totalContributed,
    dripAdvantage: dripEquity.minus(noDripEquity.plus(noDripDividendsCash)),
    finalMonthlyIncome,
    series,
  };
}

function moneyStr(value: Decimal): string {
  return toDecimalString(roundDecimal(value, 2), 2);
}

function DripMiniChart({ series }: { series: ProjectionPoint[] }) {
  const width = 560;
  const height = 180;
  const padding = 12;
  if (series.length < 2) return null;

  const maxValue = series.reduce((acc, point) => {
    const a = Number(point.dripTotal.toString());
    const b = Number(point.noDripTotal.toString());
    return Math.max(acc, a, b);
  }, 0);
  const safeMax = maxValue > 0 ? maxValue : 1;

  const toPath = (getter: (p: ProjectionPoint) => Decimal): string =>
    series
      .map((point, index) => {
        const x =
          padding +
          (index / (series.length - 1)) * (width - padding * 2);
        const value = Number(getter(point).toString());
        const y =
          height -
          padding -
          (value / safeMax) * (height - padding * 2);
        return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <svg
      role="img"
      aria-label="Comparação da projeção com e sem reinvestimento de proventos"
      viewBox={`0 0 ${width} ${height}`}
      className="h-44 w-full"
      preserveAspectRatio="none"
    >
      <path
        d={toPath((p) => p.dripTotal)}
        fill="none"
        stroke="var(--chart-1, #22c55e)"
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d={toPath((p) => p.noDripTotal)}
        fill="none"
        stroke="var(--chart-4, #f59e0b)"
        strokeWidth={2}
        strokeDasharray="5 4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

const DEFAULT_INITIAL = '10000';
const DEFAULT_MONTHLY = '500';
const DEFAULT_YIELD = '8';
const DEFAULT_GROWTH = '5';
const DEFAULT_YEARS = '10';

export function DripSimulator({ initialEquity, portfolioTotalEquity, portfolioMonthlyIncome }: DripSimulatorProps) {
  const { isZenMode } = useZenMode();
  const defaultInitial =
    initialEquity && Number(initialEquity) > 0 ? initialEquity : DEFAULT_INITIAL;

  // Zen Mode: never expose real equity values; use hypothetical placeholder
  const zenInitialInput = DEFAULT_INITIAL;

  const [initialInput, setInitialInput] = React.useState(zenInitialInput);
  const [initialEdited, setInitialEdited] = React.useState(false);
  const [monthlyInput, setMonthlyInput] = React.useState(DEFAULT_MONTHLY);
  const [yieldInput, setYieldInput] = React.useState(DEFAULT_YIELD);
  const [growthInput, setGrowthInput] = React.useState(DEFAULT_GROWTH);
  const [yearsInput, setYearsInput] = React.useState(DEFAULT_YEARS);

  // Atalho: preencher premissas com DY/renda real da carteira (CVM-safe, simulação educativa)
  const handleUseRealPortfolioData = React.useCallback(() => {
    if (isZenMode) return;
    if (!portfolioTotalEquity || !portfolioMonthlyIncome) return;
    try {
      const equity = D(portfolioTotalEquity);
      const monthlyIncome = D(portfolioMonthlyIncome);
      if (!equity.gt(ZERO)) return;
      const annualYieldPct = monthlyIncome.times(12).div(equity).times(HUNDRED);
      setInitialInput(portfolioTotalEquity);
      setInitialEdited(true);
      setYieldInput(annualYieldPct.toFixed(2));
    } catch {
      // Ignore malformed portfolio data; user can edit manually.
    }
  }, [isZenMode, portfolioTotalEquity, portfolioMonthlyIncome]);

  const effectiveInitialInput =
    isZenMode ? DEFAULT_INITIAL : initialInput;

  const simulation = React.useMemo(() => {
    const initial = parseDecimalInput(effectiveInitialInput);
    const monthly = parseDecimalInput(monthlyInput);
    const annualYield = parseDecimalInput(yieldInput);
    const annualGrowth = parseDecimalInput(growthInput);
    const years = Number.parseInt(yearsInput, 10);

    if (
      initial === null ||
      monthly === null ||
      annualYield === null ||
      annualGrowth === null ||
      initial.lt(ZERO) ||
      monthly.lt(ZERO) ||
      annualYield.lt(ZERO) ||
      annualGrowth.lt(ZERO) ||
      !Number.isFinite(years) ||
      years < 1 ||
      years > 40
    ) {
      return null;
    }

    return projectDrip({
      initial,
      monthlyContribution: monthly,
      annualYieldPct: annualYield,
      annualGrowthPct: annualGrowth,
      months: years * 12,
    });
  }, [effectiveInitialInput, monthlyInput, yieldInput, growthInput, yearsInput]);

  const resetToDefault = () => {
    setInitialInput(isZenMode ? DEFAULT_INITIAL : defaultInitial);
    setInitialEdited(false);
    setMonthlyInput(DEFAULT_MONTHLY);
    setYieldInput(DEFAULT_YIELD);
    setGrowthInput(DEFAULT_GROWTH);
    setYearsInput(DEFAULT_YEARS);
  };

  return (
    <Card data-testid="drip-simulator">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              Simulador de Reinvestimento (DRIP)
            </CardTitle>
            <CardDescription>
              Compare a projeção matemática com e sem reinvestimento automático
              de proventos, mês a mês, em juros compostos.
            </CardDescription>
          </div>
          <Badge variant="neutral">Simulação neutra</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <div className="space-y-1">
            <Label htmlFor="drip-initial" className="text-xs">
              Valor inicial (R$)
            </Label>
            <Input
              id="drip-initial"
              data-testid="drip-initial"
              inputMode="decimal"
              value={isZenMode ? DEFAULT_INITIAL : effectiveInitialInput}
              onChange={(event) => {
                setInitialEdited(true);
                setInitialInput(event.target.value);
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="drip-monthly" className="text-xs">
              Aporte mensal (R$)
            </Label>
            <Input
              id="drip-monthly"
              data-testid="drip-monthly"
              inputMode="decimal"
              value={isZenMode ? DEFAULT_MONTHLY : monthlyInput}
              onChange={(event) => setMonthlyInput(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="drip-yield" className="text-xs">
              Rendimento anual (%)
            </Label>
            <Input
              id="drip-yield"
              data-testid="drip-yield"
              inputMode="decimal"
              value={isZenMode ? DEFAULT_YIELD : yieldInput}
              onChange={(event) => setYieldInput(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="drip-growth" className="text-xs">
              Valorização anual (%)
            </Label>
            <Input
              id="drip-growth"
              data-testid="drip-growth"
              inputMode="decimal"
              value={isZenMode ? DEFAULT_GROWTH : growthInput}
              onChange={(event) => setGrowthInput(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="drip-years" className="text-xs">
              Horizonte (anos, 1–40)
            </Label>
            <Input
              id="drip-years"
              data-testid="drip-years"
              inputMode="numeric"
              value={yearsInput}
              onChange={(event) => setYearsInput(event.target.value)}
            />
          </div>
        </div>

        {simulation === null ? (
          <p
            role="alert"
            className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-xs text-warning"
          >
            Informe valores numéricos não negativos e horizonte entre 1 e 40
            anos para simular.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">
                  Patrimônio com DRIP
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue value={moneyStr(simulation.dripEquity)} kind="currency" />
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Proventos reinvestidos automaticamente
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">
                  Sem reinvestimento
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue value={moneyStr(simulation.noDripTotal)} kind="currency" />
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Proventos acumulados em caixa:{' '}
                  <MoneyValue
                    value={moneyStr(simulation.noDripDividendsCash)}
                    kind="currency"
                  />
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">
                  Diferença do DRIP
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue
                    value={moneyStr(simulation.dripAdvantage)}
                    kind="currency"
                    showSign
                  />
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Total aportado:{' '}
                  <MoneyValue
                    value={moneyStr(simulation.totalContributed)}
                    kind="currency"
                  />
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">
                  Renda mensal projetada (DRIP)
                </p>
                <p className="mt-1 text-xl font-semibold tabular-nums">
                  <MoneyValue
                    value={moneyStr(simulation.finalMonthlyIncome)}
                    kind="currency"
                  />
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Proventos totais reinvestidos:{' '}
                  <MoneyValue
                    value={moneyStr(simulation.dripDividendsTotal)}
                    kind="currency"
                  />
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-border p-3">
              <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-4 bg-[var(--chart-1,#22c55e)]" />
                  Com DRIP
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[var(--chart-4,#f59e0b)]" />
                  Sem reinvestimento
                </span>
              </div>
              <DripMiniChart series={simulation.series} />
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="max-w-2xl text-[11px] text-muted-foreground">
            Simulação matemática neutra, sem recomendação de compra ou venda.
            Estimativas baseadas em taxas constantes hipotéticas não garantem
            rentabilidade futura. Valores em Modo Zen são mascarados.
          </p>
          {!isZenMode && portfolioTotalEquity && portfolioMonthlyIncome ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleUseRealPortfolioData}
            >
              Usar DY/renda real da carteira
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resetToDefault}
          >
            Restaurar padrão
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
