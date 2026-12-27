'use client';

import * as React from 'react';
import Link from 'next/link';
import Decimal from 'decimal.js';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';

import { AssetHistoryChart } from '@/components/charts/AssetHistoryChart';
import { DividendCalendar } from '@/components/calendar/DividendCalendar';
import {
  buildConfirmedEntries,
  buildProjectedEntries,
  dividendPerUnit,
  medianPerUnitLast12m,
  nextProbablePayDate,
} from '@/components/calendar/dividend-estimates';
import {
  clampPct,
  formatCivilDateShort,
  toOptionalChartNumber,
} from '@/components/charts/chart-format';
import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { FreshnessBadge } from '@/components/shared/FreshnessBadge';
import { MoneyValue } from '@/components/shared/MoneyValue';
import {
  ChartSkeleton,
  KpiSkeleton,
  TableSkeleton,
} from '@/components/shared/Skeletons';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { getTodayCivilDateSaoPaulo } from '@/lib/finance/decimal';
import { cn } from '@/lib/utils';
import type { AssetHistorySeries } from '@/lib/market/contracts';

import { AssetEditPanel } from './AssetEditPanel';
import {
  createDemoHistorySeries,
  type AssetHistoryRange,
} from './demo-history';

export interface AssetDetailPageProps {
  /** Uppercased ticker resolved from the route segment. */
  ticker: string;
}

const HISTORY_RANGE_OPTIONS: ReadonlyArray<{
  id: AssetHistoryRange;
  label: string;
}> = [
  { id: '1mo', label: '1M' },
  { id: '3mo', label: '3M' },
  { id: '6mo', label: '6M' },
  { id: '1y', label: '1A' },
  { id: '2y', label: '2A' },
  { id: '5y', label: '5A' },
];

const RULE_LABELS: Record<string, string> = {
  MANUAL_CEILING: 'Teto manual',
  BAZIN: 'Bazin',
  GRAHAM: 'Graham',
  PVP_CAP: 'Cap P/VP',
  PL_CAP: 'Cap P/L',
  DCA_ONLY: 'DCA / sem teto',
};

const ORDER_SIDE_LABELS: Record<string, string> = {
  BUY: 'Compra',
  SELL: 'Venda',
  SUBSCRIPTION: 'Subscrição',
};

const DIVIDEND_TYPE_LABELS: Record<string, string> = {
  DIVIDEND: 'Dividendo',
  JCP: 'JCP',
  FII_YIELD: 'Rendimento FII',
};

function toneFromSigned(value: number | null): string {
  if (value === null || value === 0) return 'text-muted-foreground';
  return value > 0 ? 'text-positive' : 'text-negative';
}

interface AssetKpiCardProps {
  testId: string;
  title: string;
  children: React.ReactNode;
}

function AssetKpiCard({ testId, title, children }: AssetKpiCardProps) {
  return (
    <div
      data-testid={testId}
      className="flex min-h-32 flex-col gap-2 rounded-xl border border-border bg-surface p-4"
    >
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <div className="flex flex-1 flex-col justify-between gap-2">{children}</div>
    </div>
  );
}

export function AssetDetailPage({ ticker }: AssetDetailPageProps) {
  const { portfolio, market, evaluation } = useAppWorkspace();
  const state = portfolio.state;
  const normalizedTicker = ticker.trim().toUpperCase();

  const asset = React.useMemo(() => {
    if (!state) return null;
    return (
      state.assets.find(
        (item) => item.ticker.toUpperCase() === normalizedTicker,
      ) ?? null
    );
  }, [state, normalizedTicker]);

  const snapshot = React.useMemo(() => {
    if (!evaluation) return null;
    const all = [...evaluation.positions, ...evaluation.watchlist];
    return (
      all.find(
        (item) =>
          item.ticker.toUpperCase() === normalizedTicker ||
          (asset ? item.assetId === asset.id : false),
      ) ?? null
    );
  }, [evaluation, normalizedTicker, asset]);

  const quote =
    market.quotes[normalizedTicker] ??
    market.quotes[normalizedTicker.toUpperCase()] ??
    null;

  const hasAsset = Boolean(asset && snapshot);
  const basePrice = snapshot?.currentPrice ?? quote?.price ?? null;

  const [range, setRange] = React.useState<AssetHistoryRange>('1y');
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const requestKey = `${normalizedTicker}:${range}:${reloadNonce}`;
  const [historyState, setHistoryState] = React.useState<{
    key: string;
    series: AssetHistorySeries | null;
    error: string | null;
  }>({ key: '', series: null, error: null });

  const demoSeries = React.useMemo(() => {
    if (!portfolio.isDemoMode || !hasAsset) return null;
    return createDemoHistorySeries(normalizedTicker, basePrice, range);
  }, [portfolio.isDemoMode, hasAsset, normalizedTicker, basePrice, range]);

  React.useEffect(() => {
    if (portfolio.isDemoMode || !hasAsset) return;
    const controller = new AbortController();
    const key = requestKey;

    const load = async () => {
      try {
        const response = await fetch(
          `/api/market/history/${encodeURIComponent(normalizedTicker)}?range=${range}`,
          {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          },
        );
        if (!response.ok) {
          throw new Error(`Falha ao carregar histórico (${response.status}).`);
        }
        const payload = (await response.json()) as Partial<AssetHistorySeries>;
        if (!payload || !Array.isArray(payload.bars)) {
          throw new Error('Resposta de histórico inválida.');
        }
        if (!controller.signal.aborted) {
          setHistoryState({
            key,
            series: payload as AssetHistorySeries,
            error: null,
          });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setHistoryState({
          key,
          series: null,
          error:
            error instanceof Error
              ? error.message
              : 'Não foi possível carregar o histórico.',
        });
      }
    };

    void load();
    return () => controller.abort();
  }, [
    portfolio.isDemoMode,
    hasAsset,
    normalizedTicker,
    range,
    requestKey,
  ]);

  if (portfolio.isLoading) {
    return (
      <div data-testid="asset-detail-loading" className="space-y-4">
        <div className="h-4 w-32 animate-pulse rounded bg-muted" />
        <div className="space-y-1.5">
          <div className="h-8 w-44 animate-pulse rounded bg-muted" />
          <div className="h-4 w-72 animate-pulse rounded bg-muted" />
        </div>
        <KpiSkeleton count={5} className="lg:grid-cols-5" />
        <ChartSkeleton className="h-96" />
        <TableSkeleton rows={4} columns={5} />
      </div>
    );
  }

  if (!state || !evaluation) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-border bg-surface p-6 text-center">
        <p className="text-sm font-semibold text-foreground">
          Não foi possível carregar os dados deste ativo.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-3">
          <Link href="/">Voltar para a visão geral</Link>
        </Button>
      </div>
    );
  }

  if (!asset || !snapshot) {
    return (
      <div
        data-testid="asset-not-found"
        className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-xl border border-border bg-surface p-8 text-center"
      >
        <span className="flex size-11 items-center justify-center rounded-full bg-warning-bg text-warning">
          <AlertTriangle aria-hidden="true" className="size-5" />
        </span>
        <h1 className="text-lg font-semibold tracking-tight text-foreground">
          Ativo não encontrado
        </h1>
        <p className="text-sm text-muted-foreground">
          Não encontramos {normalizedTicker || 'este ticker'} na sua carteira ou
          watchlist.
        </p>
        <Button asChild size="sm">
          <Link href="/">Voltar para a visão geral</Link>
        </Button>
      </div>
    );
  }

  const valuation = snapshot.valuation;
  const changePct = toOptionalChartNumber(quote?.changePct);
  const changeAmount = toOptionalChartNumber(quote?.changeAmount);
  const goalProgress = clampPct(
    toOptionalChartNumber(snapshot.goalProgressPct) ?? 0,
  );
  const magicProgress = clampPct(
    toOptionalChartNumber(valuation.magicNumber.progressPct) ?? 0,
  );
  const currentPrice = snapshot.currentPrice ?? quote?.price ?? null;
  const realHistoryMatches = historyState.key === requestKey;
  const realSeries = realHistoryMatches ? historyState.series : null;
  const realError = realHistoryMatches ? historyState.error : null;
  const series = portfolio.isDemoMode ? demoSeries : realSeries;
  const historyLoading =
    !portfolio.isDemoMode && hasAsset && !realHistoryMatches;
  const historyError = !portfolio.isDemoMode ? realError : null;

  const assetOrders = state.orders
    .filter((order) => order.assetId === asset.id || order.assetId === snapshot.assetId)
    .slice()
    .sort((a, b) => {
      const byDate = b.date.localeCompare(a.date);
      if (byDate !== 0) return byDate;
      return (b.sequence ?? 0) - (a.sequence ?? 0);
    });

  const assetDividends = state.dividends
    .filter(
      (dividend) =>
        dividend.assetId === asset.id || dividend.assetId === snapshot.assetId,
    )
    .slice()
    .sort((a, b) => b.payDate.localeCompare(a.payDate));

  // Renda Clara: "Quanto recebo e quando?" — neutral mathematical estimates.
  const incomeToday = getTodayCivilDateSaoPaulo();
  const lastDividend = assetDividends[0] ?? null;
  const lastPerUnit = lastDividend ? dividendPerUnit(lastDividend) : null;
  const medianPerUnit12m = medianPerUnitLast12m(assetDividends, incomeToday);
  const heldQty = (() => {
    try {
      const qty = new Decimal(snapshot.qty);
      return qty.isFinite() && qty.gt(0) ? qty : null;
    } catch {
      return null;
    }
  })();
  const estimatedMonthlyIncome =
    medianPerUnit12m && heldQty ? heldQty.times(medianPerUnit12m) : null;
  const nextProbablePay = nextProbablePayDate(assetDividends, incomeToday);
  const confirmedCalendarEntries = buildConfirmedEntries(
    assetDividends,
    (assetId) =>
      state.assets.find((item) => item.id === assetId)?.ticker ?? '—',
  );
  const calendarEntries = [
    ...confirmedCalendarEntries,
    ...buildProjectedEntries(
      [
        {
          assetId: asset.id,
          ticker: asset.ticker,
          qty: snapshot.qty,
          dividends: assetDividends,
        },
      ],
      confirmedCalendarEntries,
      incomeToday,
    ),
  ];

  return (
    <div
      data-testid="asset-detail-page"
      data-ticker={normalizedTicker}
      className="space-y-5"
    >
      <div className="space-y-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-sm text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Voltar para a visão geral
        </Link>

        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                {asset.ticker}
              </h1>
              <Badge variant="muted">{asset.assetClass}</Badge>
              <Badge
                variant={asset.status === 'watchlist' ? 'neutral' : 'positive'}
              >
                {asset.status === 'watchlist' ? 'Watchlist' : 'Carteira'}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {asset.name ?? 'Ativo monitorado'}
              {asset.sector ? ` · ${asset.sector}` : ''}
            </p>
          </div>
          {quote ? (
            <FreshnessBadge meta={quote.freshness} className="shrink-0" />
          ) : null}
        </header>
      </div>

      <section aria-label="Indicadores do ativo">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <AssetKpiCard testId="asset-kpi-quote" title={'Cotação & Variação'}>
            <div>
              <p className="text-xl font-semibold tracking-tight tabular-nums">
                <MoneyValue
                  value={currentPrice}
                  kind="currency"
                  sensitive={false}
                />
              </p>
              <p
                className={cn(
                  'mt-0.5 flex flex-wrap items-baseline gap-1.5 text-xs font-medium tabular-nums',
                  toneFromSigned(changePct),
                )}
              >
                <MoneyValue
                  value={changePct}
                  kind="percent"
                  sensitive={false}
                  showSign
                  placeholder="—"
                />
                {changeAmount !== null ? (
                  <MoneyValue
                    value={changeAmount}
                    kind="currency"
                    sensitive={false}
                    showSign
                    className="text-[11px]"
                  />
                ) : null}
              </p>
            </div>
          </AssetKpiCard>

          <AssetKpiCard testId="asset-kpi-position" title={'Preço Médio & Posição'}>
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-muted-foreground">PM</span>
                <MoneyValue
                  value={snapshot.averagePrice}
                  kind="currency"
                  className="font-semibold text-foreground"
                />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-muted-foreground">Qtd</span>
                <MoneyValue
                  value={snapshot.qty}
                  kind="quantity"
                  className="font-semibold text-foreground"
                />
              </div>
            </div>
          </AssetKpiCard>

          <AssetKpiCard testId="asset-kpi-return" title={'Retorno Total & YoC'}>
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-1.5">
                <MoneyValue
                  value={snapshot.totalReturnAmount}
                  kind="currency"
                  showSign
                  className={cn(
                    'font-semibold',
                    toneFromSigned(
                      toOptionalChartNumber(snapshot.totalReturnAmount),
                    ),
                  )}
                />
                <MoneyValue
                  value={snapshot.totalReturnPct}
                  kind="percent"
                  sensitive={false}
                  showSign
                  className={cn(
                    'text-xs',
                    toneFromSigned(
                      toOptionalChartNumber(snapshot.totalReturnPct),
                    ),
                  )}
                />
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-muted-foreground">YoC</span>
                <MoneyValue
                  value={snapshot.yieldOnCostPct}
                  kind="percent"
                  sensitive={false}
                  className="font-medium text-foreground"
                />
              </div>
            </div>
          </AssetKpiCard>

          <AssetKpiCard testId="asset-kpi-criteria" title={'Critério & Teto'}>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={valuation.status} />
                {asset.valuationRule.type ? (
                  <span className="text-[11px] text-muted-foreground">
                    {RULE_LABELS[asset.valuationRule.type] ?? asset.valuationRule.type}
                  </span>
                ) : null}
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Teto vigente</span>
                <MoneyValue
                  value={valuation.activeCeiling}
                  kind="currency"
                  sensitive={false}
                  className="font-semibold text-foreground"
                />
              </div>
              <dl className="grid grid-cols-3 gap-2 border-t border-border-subtle pt-2 text-[11px]">
                <div>
                  <dt className="text-muted-foreground">Bazin</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.bazin.value}
                      kind="currency"
                      sensitive={false}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Graham</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.graham.value}
                      kind="currency"
                      sensitive={false}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">P/VP</dt>
                  <dd className="font-medium text-foreground tabular-nums">
                    <MoneyValue
                      value={valuation.pvp.value}
                      kind="plain"
                      sensitive={false}
                    />
                  </dd>
                </div>
              </dl>
            </div>
          </AssetKpiCard>

          <AssetKpiCard
            testId="asset-kpi-goal"
            title="Progresso p/ Meta / Magic Number"
          >
            <div className="space-y-2">
              <div>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">Meta</span>
                  <MoneyValue
                    value={snapshot.goalProgressPct}
                    kind="percent"
                    sensitive={false}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="font-semibold text-foreground"
                  />
                </div>
                <Progress
                  value={goalProgress}
                  aria-label={`Progresso da meta de ${asset.ticker}`}
                  className="mt-1 h-1.5"
                />
                <div className="mt-1 flex items-baseline justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    Falta{' '}
                    <MoneyValue
                      value={snapshot.remainingToGoalAmount}
                      kind="currency"
                    />
                  </span>
                  <span>
                    Alvo{' '}
                    <MoneyValue
                      value={snapshot.goalTargetAmount}
                      kind="currency"
                    />
                  </span>
                </div>
              </div>
              <div className="border-t border-border-subtle pt-2">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">Magic Number</span>
                  <MoneyValue
                    value={valuation.magicNumber.progressPct}
                    kind="percent"
                    sensitive={false}
                    minimumFractionDigits={1}
                    maximumFractionDigits={1}
                    className="font-semibold text-foreground"
                  />
                </div>
                <Progress
                  value={magicProgress}
                  aria-label={`Progresso do Magic Number de ${asset.ticker}`}
                  className="mt-1 h-1.5"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {valuation.magicNumber.sharesNeeded !== null ? (
                    <>
                      Faltam{' '}
                      <MoneyValue
                        value={valuation.magicNumber.sharesNeeded}
                        kind="quantity"
                        sensitive={false}
                      />{' '}
                      cotas · renda mensal por cota{' '}
                      <MoneyValue
                        value={valuation.magicNumber.monthlyIncomePerShare}
                        kind="currency"
                        sensitive={false}
                      />
                    </>
                  ) : (
                    'Magic Number não aplicável a este perfil.'
                  )}
                </p>
              </div>
            </div>
          </AssetKpiCard>
        </div>
      </section>

      <section
        aria-label={`Quanto recebo e quando — ${asset.ticker}`}
        data-testid="asset-income-when"
        className="rounded-xl border border-primary/40 bg-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Quanto recebo e quando?
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Renda de proventos com base nos seus registros e no histórico
              recente do ativo.
            </p>
          </div>
          <Badge variant="neutral" data-testid="asset-income-estimate-badge">
            Estimativa matemática com base no histórico recente
          </Badge>
        </div>

        {assetDividends.length === 0 ? (
          <p
            data-testid="asset-income-empty"
            className="mt-3 rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground"
          >
            Nenhum provento registrado para este ativo ainda. Registre proventos
            em Lançamentos para estimar a renda mensal e projetar o calendário de
            pagamentos.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
            <div className="space-y-3">
              <div className="rounded-lg border border-border-subtle bg-background p-3">
                <p className="text-xs text-muted-foreground">
                  Último rendimento por cota
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  <MoneyValue
                    value={lastPerUnit ? lastPerUnit.toFixed(4) : null}
                    maximumFractionDigits={4}
                    placeholder="—"
                  />
                </p>
                {lastDividend ? (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Pago em {formatCivilDateShort(lastDividend.payDate)} ·{' '}
                    {DIVIDEND_TYPE_LABELS[lastDividend.type] ?? lastDividend.type}
                  </p>
                ) : null}
              </div>

              <div className="rounded-lg border border-border-subtle bg-background p-3">
                <p className="text-xs text-muted-foreground">
                  Renda mensal estimada (Qtd atual × Mediana 12m)
                </p>
                <p className="mt-1 text-lg font-semibold tabular-nums">
                  <MoneyValue
                    value={estimatedMonthlyIncome?.toFixed(2) ?? null}
                    placeholder="—"
                  />
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                  Qtd atual{' '}
                  <MoneyValue value={snapshot.qty} kind="quantity" />
                  {medianPerUnit12m ? (
                    <>
                      {' '}
                      × mediana 12m de{' '}
                      <MoneyValue
                        value={medianPerUnit12m.toFixed(4)}
                        maximumFractionDigits={4}
                      />
                    </>
                  ) : null}
                </p>
              </div>

              <div className="rounded-lg border border-border-subtle bg-background p-3">
                <p className="text-xs text-muted-foreground">
                  Próxima data provável de pagamento
                </p>
                {nextProbablePay ? (
                  <p className="mt-1 text-sm font-semibold tabular-nums">
                    {formatCivilDateShort(nextProbablePay)}{' '}
                    <Badge variant="outline">Projetado</Badge>
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Sem histórico de datas suficiente para estimar a próxima
                    data de pagamento.
                  </p>
                )}
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Baseada no dia típico dos últimos pagamentos registrados.
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-border-subtle bg-background p-3">
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                Calendário de Proventos (DOM–SÁB)
              </p>
              <DividendCalendar
                entries={calendarEntries}
                data-testid="asset-dividend-calendar"
              />
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Histórico de preços
              </h2>
              <p className="text-xs text-muted-foreground">
                Fechamento ajustado por split com referências de PM e teto
                vigente.
              </p>
            </div>
            <div
              role="group"
              aria-label="Período do histórico"
              className="flex flex-wrap items-center gap-1.5"
            >
              {HISTORY_RANGE_OPTIONS.map((option) => {
                const active = option.id === range;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`history-range-${option.id}`}
                    onClick={() => setRange(option.id)}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {portfolio.isDemoMode ? (
              <Badge variant="neutral" data-testid="history-demo-badge">
                Série sintética offline (Modo Demo)
              </Badge>
            ) : null}
            {series ? <FreshnessBadge meta={series.freshness} /> : null}
            {series?.hasSplitAfterStart ? (
              <Badge variant="warning" data-testid="split-alert">
                Desdobramento (split) no período
              </Badge>
            ) : null}
          </div>
        </div>

        {historyLoading ? (
          <ChartSkeleton className="h-80" />
        ) : historyError ? (
          <div
            data-testid="asset-history-error"
            role="alert"
            className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-surface p-6 text-center"
          >
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                Não foi possível carregar o histórico de {asset.ticker}
              </p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {historyError}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReloadNonce((value) => value + 1)}
            >
              <RefreshCw aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        ) : (
          <AssetHistoryChart
            ticker={asset.ticker}
            bars={series?.bars ?? []}
            averagePrice={snapshot.averagePrice}
            activeCeiling={valuation.activeCeiling}
          />
        )}
      </section>

      <AssetEditPanel
        key={`${asset.id}:${asset.thesisNotes ?? ''}:${asset.manualOverrides?.updatedAt ?? ''}`}
        asset={asset}
      />

      <section
        aria-label={`Operações de ${asset.ticker}`}
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          Histórico de operações
        </h2>
        {assetOrders.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            Nenhuma operação registrada para este ativo.
          </p>
        ) : (
          <div
            data-testid="asset-orders-table"
            className="overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Data</th>
                  <th scope="col" className="px-3 py-2 font-medium">Operação</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Qtd</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Preço unitário
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Taxas</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Estimado
                  </th>
                </tr>
              </thead>
              <tbody>
                {assetOrders.map((order) => (
                  <tr
                    key={order.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {formatCivilDateShort(order.date)}
                    </td>
                    <td className="px-3 py-2">
                      {ORDER_SIDE_LABELS[order.side] ?? order.side}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue value={order.qty} kind="quantity" />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue value={order.unitPrice} kind="currency" />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue value={order.fees} kind="currency" />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {order.isEstimatedPrice ? (
                        <Badge variant="warning">Estimado</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section
        aria-label={`Proventos de ${asset.ticker}`}
        className="rounded-xl border border-border bg-surface p-4"
      >
        <h2 className="mb-3 text-sm font-semibold text-foreground">
          Histórico de proventos
        </h2>
        {assetDividends.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            Nenhum provento registrado para este ativo.
          </p>
        ) : (
          <div
            data-testid="asset-dividends-table"
            className="overflow-x-auto rounded-lg border border-border"
          >
            <table className="w-full min-w-[620px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Pagamento</th>
                  <th scope="col" className="px-3 py-2 font-medium">Tipo</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Valor bruto
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">IR</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Valor líquido
                  </th>
                </tr>
              </thead>
              <tbody>
                {assetDividends.map((dividend) => (
                  <tr
                    key={dividend.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-3 py-2 tabular-nums">
                      {formatCivilDateShort(dividend.payDate)}
                    </td>
                    <td className="px-3 py-2">
                      {DIVIDEND_TYPE_LABELS[dividend.type] ?? dividend.type}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue value={dividend.grossAmount} kind="currency" />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue
                        value={dividend.withholdingTax}
                        kind="currency"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyValue value={dividend.netAmount} kind="currency" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
