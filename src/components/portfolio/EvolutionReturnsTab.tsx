'use client';

import type { Dispatch, SetStateAction } from 'react';
import Decimal from 'decimal.js';
import { AlertCircle, CheckCircle2, LineChart, Loader2 } from 'lucide-react';

import { EvolutionChart } from '@/components/charts/EvolutionChart';
import { LightweightEquityChart, type DailyCurveView } from '@/components/charts/LightweightEquityChart';
import { formatMonthLong } from '@/components/charts/chart-format';
import type { DividendCalendarEntry } from '@/components/calendar/dividend-estimates';
import { EmptyState } from '@/components/shared/EmptyState';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import type { MonthlyEvolutionPoint } from '@/lib/finance/contracts';
import type { DailyEquityCurveResult } from '@/lib/finance/daily-curve';
import { cn } from '@/lib/utils';

export type BenchmarkId = 'cdi' | 'ibov' | 'ipca';
export type PeriodId = '1M' | '6M' | '1A' | '5A' | 'Tudo';
export interface PeriodOption { id: PeriodId; months: number | null; }

interface EvolutionStats {
  totalContributed: number | null; cumulativeDividends: number | null;
  averageMonthly: number; bestMonth: MonthlyEvolutionPoint | null; bestValue: number | null;
}

export interface EvolutionReturnsTabProps {
  dailyCurve: DailyEquityCurveResult | null; stats: EvolutionStats;
  income: { monthly: Decimal; hasEstimate: boolean; entries: DividendCalendarEntry[] };
  period: PeriodId; setPeriod: Dispatch<SetStateAction<PeriodId>>;
  filteredEvolution: MonthlyEvolutionPoint[]; curveView: DailyCurveView;
  setCurveView: Dispatch<SetStateAction<DailyCurveView>>; benchmarkId: BenchmarkId;
  setBenchmarkId: Dispatch<SetStateAction<BenchmarkId>>; realMode: boolean;
  setRealMode: Dispatch<SetStateAction<boolean>>; liveSeriesStatus: 'idle' | 'loading' | 'ready' | 'fallback';
  demoMode: boolean; isEssential: boolean;
  periodOptions: readonly PeriodOption[]; benchmarkOptions: readonly { id: BenchmarkId; label: string }[];
  benchmarkSourceLabels: Record<string, string>;
}

export function EvolutionReturnsTab({ dailyCurve, stats, income, period, setPeriod, filteredEvolution, curveView, setCurveView, benchmarkId, setBenchmarkId, realMode, setRealMode, liveSeriesStatus, demoMode, isEssential, periodOptions, benchmarkOptions, benchmarkSourceLabels }: EvolutionReturnsTabProps) {
  return (
    <>
          <section aria-label="Resumo da evolução">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
              <div
                data-testid="evolution-kpi-total-contribuido"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Total Aportado Líquido
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue value={stats.totalContributed} kind="currency" />
                </p>
              </div>
              <div
                data-testid="evolution-kpi-proventos"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Proventos Acumulados
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue value={stats.cumulativeDividends} kind="currency" />
                </p>
              </div>
              <div
                data-testid="evolution-kpi-media-mensal"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Média Mensal de Proventos
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={stats.averageMonthly}
                    kind="currency"
                  />
                </p>
              </div>
              <div
                data-testid="evolution-kpi-melhor-mes"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="text-xs font-medium text-muted-foreground">
                  Melhor Mês
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  {stats.bestMonth && stats.bestValue !== null && stats.bestValue > 0 ? (
                    <MoneyValue value={stats.bestValue} kind="currency" />
                  ) : (
                    '—'
                  )}
                </p>
                {stats.bestMonth && stats.bestValue !== null && stats.bestValue > 0 ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatMonthLong(stats.bestMonth.month)}
                  </p>
                ) : null}
              </div>
              <div
                data-testid="evolution-kpi-renda-estimada"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="flex flex-wrap items-center gap-1 text-xs font-medium text-muted-foreground">
                  <span>Renda Mensal Estimada</span>
                  <GlossaryHelp termKey="renda_mensal_estimada" />
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={income.hasEstimate ? income.monthly.toFixed(2) : null}
                    placeholder="—"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {income.hasEstimate
                    ? 'Qtd atual × valor típico por cota dos últimos 12 meses. Estimativa matemática com base no histórico recente.'
                    : 'Sem histórico de proventos + posição para estimar.'}
                </p>
              </div>
              {/* Card Max Drawdown */}
              <div
                data-testid="evolution-kpi-max-drawdown"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <span>Max Drawdown (período)</span>
                  <GlossaryHelp termKey="max_drawdown" />
                </p>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                  <MoneyValue
                    value={dailyCurve?.metrics.maxDrawdownPct ?? '0.00'}
                    kind="percent"
                    showSign
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Maior recuo pico-a-fundo da curva Base 100 no período selecionado.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-surface p-4">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Evolução mensal
                </h2>
                <p className="text-xs text-muted-foreground">
                  Selecione o período para ajustar a janela do gráfico.
                </p>
              </div>
              <div
                role="group"
                aria-label="Período de evolução"
                className="flex flex-wrap items-center gap-1.5"
              >
                {periodOptions.map((option) => {
                  const active = option.id === period;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`evolution-period-${option.id}`}
                      onClick={() => setPeriod(option.id)}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {option.id}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredEvolution.length === 0 ? (
              <EmptyState
                title="Sem dados no período"
                description="Escolha outro período para visualizar a evolução."
                icon={LineChart}
              />
            ) : (
              <EvolutionChart data={filteredEvolution} height={340} />
            )}
          </section>

          {dailyCurve ? (
            <>
              <section
                aria-label="Evolução diária da carteira"
                data-testid="evolution-daily-section"
                className="rounded-xl border border-border bg-surface p-4"
              >
                <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-foreground">
                        Curva diária da carteira
                      </h2>
                      {liveSeriesStatus === 'ready' ? (
                        <span
                          data-testid="evolution-live-badge"
                          className="inline-flex items-center gap-1 rounded-full bg-positive/10 px-2 py-0.5 text-[11px] font-medium text-positive"
                        >
                          <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
                          Séries oficiais BCB/Mercado
                        </span>
                      ) : liveSeriesStatus === 'loading' ? (
                        <span
                          data-testid="evolution-live-badge"
                          className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />
                          Carregando séries oficiais…
                        </span>
                      ) : demoMode ? (
                        <span
                          data-testid="evolution-live-badge"
                          className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          <AlertCircle aria-hidden="true" className="h-3 w-3" />
                          Estimativa offline/Demo
                        </span>
                      ) : (
                        <div
                          data-testid="evolution-live-unavailable"
                          className="inline-flex items-center gap-1 rounded-full border border-warning bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning"
                        >
                          <AlertCircle aria-hidden="true" className="h-3 w-3" />
                          Séries de mercado temporariamente indisponíveis
                        </div>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Preços diários com ajustes por desdobramentos e proventos
                      incorporados; posições atualizadas dia a dia. Compare com
                      CDI, IBOV e IPCA em Base 100 ou acompanhe o valor
                      consolidado.
                    </p>
                    {!demoMode &&
                    (liveSeriesStatus === 'fallback' ||
                      dailyCurve.metrics.benchmarkSources[benchmarkId] ===
                        'SYNTHETIC_FALLBACK') ? (
                      <div
                        data-testid="evolution-live-unavailable-warning"
                        className="mt-2 rounded-md border border-warning bg-warning/10 p-3"
                      >
                        <p className="text-xs text-warning leading-relaxed">
                          O benchmark selecionado ({benchmarkId.toUpperCase()})
                          está temporariamente indisponível por falha na API de
                          mercado. Não há curva sintética inventada: a Base 100
                          exibe apenas dados reais. Se o problema persistir,
                          reporte no{' '}
                          <a
                            href="https://github.com/eupedroluizz/aportelab/issues"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-medium"
                          >
                            suporte
                          </a>
                          .
                        </p>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      role="group"
                      aria-label="Visão da curva diária"
                      className="flex items-center gap-1.5"
                    >
                      <button
                        type="button"
                        aria-pressed={curveView === 'equity'}
                        data-testid="evolution-curve-view-equity"
                        onClick={() => setCurveView('equity')}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                          curveView === 'equity'
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                        )}
                      >
                        Valor consolidado
                      </button>
                      <button
                        type="button"
                        aria-pressed={curveView === 'base100'}
                        data-testid="evolution-curve-view-base100"
                        onClick={() => setCurveView('base100')}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                          curveView === 'base100'
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                        )}
                      >
                        Base 100
                      </button>
                    </div>
                    <div
                      role="group"
                      aria-label="Benchmark em Base 100"
                      className="flex items-center gap-1.5"
                    >
                      {benchmarkOptions.map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={benchmarkId === option.id && curveView === 'base100'}
                          data-testid={`evolution-benchmark-${option.id}`}
                          onClick={() => {
                            setBenchmarkId(option.id);
                            setCurveView('base100');
                          }}
                          className={cn(
                            'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                            benchmarkId === option.id && curveView === 'base100'
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <LightweightEquityChart
                  points={dailyCurve.points}
                  view={curveView}
                  benchmarkView={benchmarkId}
                  showBenchmark={
                    demoMode ||
                    dailyCurve.metrics.benchmarkSources[benchmarkId] !==
                      'SYNTHETIC_FALLBACK'
                  }
                  showReal={realMode}
                  height={340}
                />

                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span>
                    Fontes dos benchmarks: CDI{' '}
                    {benchmarkSourceLabels[dailyCurve.metrics.benchmarkSources.cdi]};
                    IBOV{' '}
                    {benchmarkSourceLabels[dailyCurve.metrics.benchmarkSources.ibov]};
                    IPCA{' '}
                    {benchmarkSourceLabels[dailyCurve.metrics.benchmarkSources.ipca]}.
                  </span>
                  <span>
                    {dailyCurve.metrics.ipcaLagNote}
                    {dailyCurve.metrics.officialIpcaUntilLabel
                      ? ` · último mês oficial: ${dailyCurve.metrics.officialIpcaUntilLabel}`
                      : ''}.
                  </span>
                </div>
              </section>

              {!isEssential ? (
              <section
                aria-label="Retornos e comparativos"
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Retornos e comparativos
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      TWR (Time-Weighted Return) isola a performance das decisões de
                      investimento; MWR (XIRR) considera o momento dos aportes.
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-pressed={realMode}
                    data-testid="evolution-real-toggle"
                    onClick={() => setRealMode((current) => !current)}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      realMode
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {realMode ? 'Retorno real (IPCA) ativo' : 'Ativar retorno real (IPCA)'}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div
                    data-testid="evolution-kpi-twr"
                    className="rounded-xl border border-border bg-surface p-4"
                  >
                    <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      <span>TWR acumulado (período)</span>
                      <GlossaryHelp termKey="twr" />
                    </p>
                    <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                      <MoneyValue
                        value={dailyCurve.metrics.twrPct}
                        kind="percent"
                        showSign
                      />
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {dailyCurve.metrics.horizonDays} dias corridos de série diária
                    </p>
                  </div>
                  <div
                    data-testid="evolution-kpi-mwr"
                    className="rounded-xl border border-border bg-surface p-4"
                  >
                    <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      <span>MWR anualizado (XIRR)</span>
                      <GlossaryHelp termKey="mwr_xirr" />
                    </p>
                    <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                      <MoneyValue
                        value={dailyCurve.metrics.mwrAnnualizedPct}
                        kind="percent"
                        showSign
                        placeholder="—"
                      />
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {dailyCurve.metrics.mwrAnnualizedPct !== null
                        ? 'Fluxos externos + patrimônio final; anualizado por XIRR.'
                        : `Horizonte mínimo de ${dailyCurve.metrics.minimumXirrHorizonDays} dias para XIRR confiável.`}
                    </p>
                  </div>
                  <div
                    data-testid="evolution-kpi-retorno-real"
                    className="rounded-xl border border-border bg-surface p-4"
                  >
                    <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      <span>
                        {realMode ? 'Retorno real (Fisher / IPCA)' : 'Retorno nominal (TWR)'}
                      </span>
                      <GlossaryHelp termKey="retorno_real_ipca" />
                    </p>
                    <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums">
                      <MoneyValue
                        value={
                          realMode
                            ? dailyCurve.metrics.realReturnPct
                            : dailyCurve.metrics.twrPct
                        }
                        kind="percent"
                        showSign
                      />
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      IPCA acumulado no período:{' '}
                      <MoneyValue
                        value={dailyCurve.metrics.accumulatedIpcaPct}
                        kind="percent"
                        showSign
                      />
                    </p>
                  </div>
                  <div
                    data-testid="evolution-kpi-benchmarks"
                    className="rounded-xl border border-border bg-surface p-4"
                  >
                    <p className="text-xs font-medium text-muted-foreground">
                      Benchmarks no período
                    </p>
                    <dl className="mt-2 space-y-1 text-sm tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-xs text-muted-foreground">CDI</dt>
                        <dd className="font-medium">
                          <MoneyValue
                            value={dailyCurve.metrics.cdiPeriodPct}
                            kind="percent"
                            showSign
                          />
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-xs text-muted-foreground">IBOV</dt>
                        <dd className="font-medium">
                          <MoneyValue
                            value={dailyCurve.metrics.ibovPeriodPct}
                            kind="percent"
                            showSign
                          />
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-xs text-muted-foreground">IPCA</dt>
                        <dd className="font-medium">
                          <MoneyValue
                            value={dailyCurve.metrics.ipcaPeriodPct}
                            kind="percent"
                            showSign
                          />
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                <div
                  data-testid="evolution-piggybank-breakdown"
                  className="rounded-xl border border-border bg-surface p-4"
                >
                  <h3 className="text-sm font-semibold text-foreground">
                    Cofrinhos e reservas
                  </h3>
                  <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-lg border border-border p-2">
                      <dt className="text-xs text-muted-foreground">
                        Cofrinhos pessoais
                      </dt>
                      <dd className="mt-1 font-semibold tabular-nums">
                        <MoneyValue
                          value={dailyCurve.piggyBankBreakdown.totalPersonalBalance}
                          kind="currency"
                        />
                      </dd>
                    </div>
                    <div className="rounded-lg border border-border p-2">
                      <dt className="text-xs text-muted-foreground">
                        Caixa de investimentos
                      </dt>
                      <dd className="mt-1 font-semibold tabular-nums">
                        <MoneyValue
                          value={
                            dailyCurve.piggyBankBreakdown.totalInvestmentCashBalance
                          }
                          kind="currency"
                        />
                      </dd>
                    </div>
                    <div className="rounded-lg border border-border p-2">
                      <dt className="text-xs text-muted-foreground">
                        Rendimento livre em pools
                      </dt>
                      <dd className="mt-1 font-semibold tabular-nums">
                        <MoneyValue
                          value={
                            dailyCurve.piggyBankBreakdown.totalUnallocatedPoolYield
                          }
                          kind="currency"
                        />
                      </dd>
                    </div>
                    <div className="rounded-lg border border-border p-2">
                      <dt className="text-xs text-muted-foreground">
                        Consolidado global
                      </dt>
                      <dd className="mt-1 font-semibold tabular-nums">
                        <MoneyValue
                          value={
                            dailyCurve.piggyBankBreakdown.globalConsolidatedBalance
                          }
                          kind="currency"
                        />
                      </dd>
                    </div>
                  </dl>
                  {dailyCurve.piggyBankBreakdown.banks.length > 0 ? (
                    <ul className="mt-3 space-y-1.5">
                      {dailyCurve.piggyBankBreakdown.banks.map((bank) => (
                        <li
                          key={bank.piggyBankId}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <span className="truncate text-muted-foreground">
                            {bank.name}
                          </span>
                          <span className="font-medium tabular-nums">
                            <MoneyValue value={bank.balance} kind="currency" />
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </section>
              ) : null}
            </>
          ) : null}
    </>
  );
}
