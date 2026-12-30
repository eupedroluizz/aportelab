import { DividendCalendar } from '@/components/calendar/DividendCalendar';
import type { DividendCalendarEntry } from '@/components/calendar/dividend-estimates';
import { DripSimulator } from '@/components/charts/DripSimulator';
import { formatCivilDateShort } from '@/components/charts/chart-format';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import type { DecimalString } from '@/lib/domain/types';

export interface RfVencimentoRow {
  ticker: string;
  name?: string;
  maturityDate: string;
  daysRemaining: number;
  marketValue: DecimalString;
}

interface EvolutionProjectionsTabProps {
  entries: DividendCalendarEntry[];
  rfVencimentos: RfVencimentoRow[];
  totalEquity?: DecimalString;
  monthlyPassiveIncomeRunRate?: DecimalString;
}

export function EvolutionProjectionsTab({
  entries,
  rfVencimentos,
  totalEquity,
  monthlyPassiveIncomeRunRate,
}: EvolutionProjectionsTabProps) {
  return (
    <>
          <section
            aria-label="Calendário de proventos (projeção)"
            data-testid="portfolio-dividend-calendar-section"
            className="rounded-xl border border-border bg-surface p-4"
          >
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-foreground">
                Calendário de Proventos (DOM–SÁB)
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                <strong className="font-medium">Projeção matemática baseada nos últimos 12 meses (janela móvel de 12 meses).</strong>{' '}
                Confirmado = registrado em Lançamentos; Projetado = estimativa
                matemática com base no histórico recente (valor típico por cota
                dos últimos 12 meses × quantidade atual, no dia típico de
                pagamento). Não é garantia de pagamento futuro.
              </p>
            </div>
            <DividendCalendar
              entries={entries}
              data-testid="portfolio-dividend-calendar"
            />
          </section>

          <section
            aria-label="Agenda de vencimentos de renda fixa"
            className="rounded-xl border border-border bg-surface p-4 mt-4"
          >
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-foreground">
                Agenda de Vencimentos de Renda Fixa
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Linha do tempo factual dos títulos de Renda Fixa com
                vencimento, mostrando dias restantes até o vencimento e valor
                atual de mercado.
              </p>
            </div>
            {rfVencimentos.length === 0 ? (
              <div className="mt-3 rounded-lg border border-border bg-surface p-4">
                <p className="text-xs text-muted-foreground">
                  Não há títulos de renda fixa com data de vencimento cadastrada
                  na carteira. Os vencimentos aparecem aqui quando houver um
                  título de Renda Fixa com data de vencimento informada.
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                {rfVencimentos.map((row) => (
                  <div
                    key={`${row.ticker}-${row.maturityDate}`}
                    className="flex items-center justify-between gap-3 text-sm border-b border-border/50 pb-2 last:border-0"
                  >
                    <div>
                      <span className="font-medium truncate">
                        {row.ticker}
                        {row.name ? ` · ${row.name}` : ''}
                      </span>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Vencimento:{' '}
                        {formatCivilDateShort(row.maturityDate)} ·{' '}
                        {row.daysRemaining < 0
                          ? `Vencido há ${Math.abs(row.daysRemaining)} dia(s)`
                          : row.daysRemaining === 0
                            ? 'Vence hoje'
                            : `${row.daysRemaining} dia(s) restante(s)`}
                      </p>
                    </div>
                    <span className="font-medium tabular-nums">
                      <MoneyValue value={row.marketValue} kind="currency" />
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="space-y-2 mt-4">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>Simulador de Reinvestimento (DRIP)</span>
              <GlossaryHelp termKey="drip" />
            </div>
            <DripSimulator
              initialEquity={totalEquity}
              portfolioTotalEquity={totalEquity ?? null}
              portfolioMonthlyIncome={
                monthlyPassiveIncomeRunRate ?? null
              }
            />
          </div>

    </>
  );
}
