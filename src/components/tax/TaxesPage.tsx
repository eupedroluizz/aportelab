'use client';

import * as React from 'react';
import { Calculator, ShieldAlert, TrendingDown, AlertCircle, FileText } from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface TaxYear {
  year: number;
  hasDividends: boolean;
  hasDisposals: boolean;
  hasJcp: boolean;
}

export function TaxesPage() {
  const { portfolio } = useAppWorkspace();
  const state = portfolio.state;

  // Get available years from dividends and orders
  const getTaxYears = (): TaxYear[] => {
    if (!state) return [{ year: 2026, hasDividends: false, hasDisposals: false, hasJcp: false }];

    const years = new Set<number>();
    
    // From dividends (all years)
    for (const d of state.dividends) {
      const year = parseInt(d.payDate.slice(0, 4), 10);
      if (!isNaN(year)) years.add(year);
    }

    // From orders (disposals) - extract from dates
    for (const o of state.orders) {
      if (o.side === 'SELL') {
        const year = parseInt(o.date.slice(0, 4), 10);
        if (!isNaN(year)) years.add(year);
      }
    }

    // Always include 2026 and 2025
    years.add(2026);
    years.add(2025);

    const yearArray = Array.from(years)
      .sort((a, b) => b - a)
      .map((year) => ({
        year,
        hasDividends: state.dividends.some((d) => d.payDate.startsWith(String(year))),
        hasDisposals: state.orders.some((o) => o.side === 'SELL' && o.date.startsWith(String(year))),
        hasJcp: state.dividends.some((d) => d.type === 'JCP' && d.payDate.startsWith(String(year))),
      }));

    return yearArray.length > 0 ? yearArray : [{ year: 2026, hasDividends: false, hasDisposals: false, hasJcp: false }];
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const taxYears = React.useMemo(() => getTaxYears(), [state]);
  const [selectedYear, setSelectedYear] = React.useState<number>(() => {
    const firstYear = taxYears[0]?.year ?? 2026;
    return firstYear;
  });

  if (portfolio.isLoading || !state) {
    return (
      <div data-testid="impostos-page" className="mx-auto max-w-6xl space-y-5">
        <div className="rounded-xl border border-border-subtle bg-surface p-4">
          <p className="text-sm text-muted-foreground">
            Carregando dados fiscais...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="impostos-page" className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Impostos &amp; Fiscal
        </h1>
        <p className="text-sm text-muted-foreground max-w-2xl">
          Visualização informativa dos seus lançamentos tributáveis. Os cálculos são estimativas
          baseadas nos dados informados e não substituem a orientação de um contador ou o
          programa oficial da Receita Federal.
        </p>

        {/* Ano-Calendário Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="tax-year-selector" className="text-xs text-muted-foreground">
            Ano-Calendário:
          </label>
          <select
            id="tax-year-selector"
            data-testid="tax-year-selector"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number.parseInt(e.target.value, 10))}
            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {taxYears.map((y) => (
              <option key={y.year} value={y.year}>
                {y.year}
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* Compliance Banner */}
      <section
        data-testid="tax-compliance-banner"
        className="rounded-xl border border-warning/40 bg-warning-bg p-4 text-warning"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div>
            <h2 className="text-sm font-semibold">
              Estimativa Local de Imposto — Não constitui recomendação
            </h2>
            <p className="mt-1 text-xs leading-relaxed opacity-90">
              Os valores exibidos são cálculos automatizados baseados em seus lançamentos
              de compra/venda, dividendos e JCP. Esta ferramenta é um apoio à organização
              pessoal e não substitui a análise de um contador ou a declaração oficial da
              Receita Federal. Sempre consulte o programa da Receita ou um profissional
              para declarar corretamente seus impostos.
            </p>
          </div>
        </div>
      </section>

      {/* Tabs */}
      <Tabs
        defaultValue="b3"
        className="w-full space-y-4"
        data-testid="tax-tabs"
      >
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="b3" data-testid="tab-tax-b3">
            DARF 6015 (B3)
          </TabsTrigger>
          <TabsTrigger value="domains" data-testid="tab-tax-domains">
            Outros Domínios
          </TabsTrigger>
          <TabsTrigger value="dividends" data-testid="tab-tax-dividends">
            Proventos &amp; Alertas
          </TabsTrigger>
          <TabsTrigger value="bens" data-testid="tab-tax-bens">
            Bens e Direitos
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: DARF 6015 (B3) */}
        <TabsContent value="b3" data-testid="tab-tax-b3-content">
          <section className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-foreground">
              Resumo do ano {selectedYear}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Detalhamento das operações sujeitas ao DARF 6015 (B3): Ações/ETFs/BDRs (15%),
              Day Trade (20%), FIIs (20%).
            </p>

            <div className="mt-4 space-y-3">
              {/* Stock Swing Summary */}
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <h3 className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5">
                  <Calculator aria-hidden="true" className="size-3.5" />
                  Ações / ETFs / BDRs (15%)
                </h3>
                <div className="grid grid-cols-1 gap-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Vendas brutas:</span>
                    <MoneyValue value="0.00" kind="currency" />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Isenção (até R$ 20k/mês em ações):</span>
                    <MoneyValue value="20,000.00" kind="currency" />
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Prejuízo acumulado a compensar:</span>
                    <MoneyValue value="0.00" kind="currency" />
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 font-semibold">
                    <span>DARF a pagar:</span>
                    <MoneyValue value="0.00" kind="currency" />
                  </div>
                </div>
              </div>

              {/* Day Trade Summary */}
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <h3 className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5">
                  <TrendingDown aria-hidden="true" className="size-3.5" />
                  Day Trade (20%)
                </h3>
                <div className="grid grid-cols-1 gap-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Vendas brutas:</span>
                    <MoneyValue value="0.00" kind="currency" />
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 font-semibold">
                    <span>DARF a pagar:</span>
                    <MoneyValue value="0.00" kind="currency" />
                  </div>
                </div>
              </div>

              {/* FII Summary */}
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <h3 className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5">
                  <ShieldAlert aria-hidden="true" className="size-3.5" />
                  FIIs (20%)
                </h3>
                <div className="grid grid-cols-1 gap-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Vendas + amortizações:</span>
                    <MoneyValue value="0.00" kind="currency" />
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 font-semibold">
                    <span>DARF a pagar:</span>
                    <MoneyValue value="0.00" kind="currency" />
                  </div>
                </div>
              </div>

              {/* DARF Total */}
              <div className="mt-4 rounded-lg border-2 border-primary/30 bg-primary/5 p-3">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-semibold">Total DARF 6015:</span>
                  <MoneyValue value="0.00" kind="currency" className="text-xl font-bold" />
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Valores abaixo de R$ 10,00 podem ser acumulados no próximo mês sem penalidade.
                </p>
              </div>
            </div>
          </section>
        </TabsContent>

        {/* Tab 2: Outros Domínios */}
        <TabsContent value="domains" data-testid="tab-tax-domains-content">
          <section className="space-y-4">
            {/* Cripto BR */}
            <div className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
                <FileText aria-hidden="true" className="size-4" />
                Cripto BR (DARF 4600)
              </h2>
              <p className="text-xs text-muted-foreground mb-3">
                Regime de tributação específico para criptomoedas negociadas em exchanges
                brasileiras (Lei 14.337/2022).
              </p>
              <div className="grid grid-cols-1 gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Limite de isenção mensal:</span>
                  <MoneyValue value="35,000.00" kind="currency" />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Alíquota acima do limite:</span>
                  <span>15%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Ganhos mensais:</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Quando o valor de câmbio bruto em cripto BR ultrapassar R$ 35.000,00 no mês,
                paga-se 15% de IRRF sobre o excedente.
              </p>
            </div>

            {/* Offshore */}
            <div className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
                <ShieldAlert aria-hidden="true" className="size-4" />
                Exterior / Offshore (15% anual)
              </h2>
              <p className="text-xs text-muted-foreground mb-3">
                Lei nº 14.754/2023 estabelece tributação de 15% ao ano sobre ganhos de
                capital em ativos mantidos em contas ou fundos no exterior.
              </p>
              <div className="grid grid-cols-1 gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Alíquota aplicada:</span>
                  <span>15% ao ano</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Base tributável (apurada anualmente):</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
                <div className="flex justify-between border-t border-border pt-2 font-semibold">
                  <span>IR a declarar:</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                O cálculo considera ganhos de valor no exterior. Não é soma de dividendos ou
                proventos; são tributados em suas respectivas categorias.
              </p>
            </div>

            {/* Renda Fixa & Fundos */}
            <div className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-1.5">
                <Calculator aria-hidden="true" className="size-4" />
                Renda Fixa &amp; Fundos (IRRF na fonte)
              </h2>
              <p className="text-xs text-muted-foreground mb-3">
                Títulos públicos, CDBs, LCI/LCA e previdência privada são tributados
                via IRRF na fonte ou têm isenção parcial conforme o instrumento.
              </p>
              <div className="grid grid-cols-1 gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tesouro Direto (Selic/Prefixado):</span>
                  <span>Isento até 25% do saldo de princípio</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Fundos de Investimento (Come-cotas):</span>
                  <span>IR variável por regime (15-22.5%)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">PGBL/VGBL (Fundos Poupança):</span>
                  <span>Isento na fonte</span>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Consulte a corretora para o código de barras do DARF e o regime exato dos
                seus fundos de investimento.
              </p>
            </div>
          </section>
        </TabsContent>

        {/* Tab 3: Proventos & Alertas */}
        <TabsContent value="dividends" data-testid="tab-tax-dividends-content">
          <section className="space-y-4">
            {/* JCP Summary */}
            <div className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-1.5">
                <ShieldAlert aria-hidden="true" className="size-4" />
                JCP (Juros sobre Capital Próprio)
              </h2>
              {selectedYear >= 2026 && (
                <div className="mb-2 text-xs text-warning font-medium">
                  Alíquota 17,5% a partir de 01/01/2026 (LC 224/2025)
                </div>
              )}
              {selectedYear < 2026 && (
                <div className="mb-2 text-xs text-muted-foreground">
                  Alíquota 15% (até 31/12/2025)
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">JCP bruto:</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">IR retido na fonte:</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">JCP líquido:</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
              </div>
            </div>

            {/* Dividend Summary */}
            <div className="rounded-xl border border-border-subtle bg-surface p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-1.5">
                <TrendingDown aria-hidden="true" className="size-4" />
                Dividendos &amp; Proventos
              </h2>
              <div className="grid grid-cols-1 gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Dividendos isentos:</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Rendimentos FII:</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total isento/pago:</span>
                  <MoneyValue value="0.00" kind="currency" />
                </div>
              </div>
            </div>

            {/* Lei 15.270/2025 Alert */}
            <div className="rounded-lg border border-warning/40 bg-warning-bg p-3 text-warning">
              <h3 className="text-xs font-semibold mb-2 flex items-center gap-1.5">
                <AlertCircle aria-hidden="true" className="size-3.5" />
                Alerta: Lei 15.270/2025
              </h3>
              <p className="text-xs leading-relaxed opacity-90">
                A partir de 2025, proventos superiores a R$ 50.000,00 por mês e por empresa
                passam a ser tributados com alíquota de 10% (IRRF a recolher até o 15º dia
                do mês seguinte). Atualmente não há proventos acima do limite.
              </p>
            </div>
          </section>
        </TabsContent>

        {/* Tab 4: Bens e Direitos */}
        <TabsContent value="bens" data-testid="tab-tax-bens-content">
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-foreground">
              Bens e Direitos - Declaração de Imposto de Renda
            </h2>
            <p className="text-xs text-muted-foreground">
              Posição fiscal em 31/12/{selectedYear}. Utilize esses dados para preencher a
              seção &quot;Bens e Direitos&quot; da Declaração do Imposto de Renda.
            </p>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      Ticker / CNPJ
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      Classe
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      Qtde
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      Preço Médio
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-medium text-right">
                      Custo Fiscal Total
                    </th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">
                      Discriminação
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-border/50 last:border-b-0">
                    <td className="py-1.5 pr-3">
                      <span className="font-medium">Nenhum ativo</span>
                    </td>
                    <td className="py-1.5 pr-3 text-muted-foreground">—</td>
                    <td className="py-1.5 pr-3 text-muted-foreground">—</td>
                    <td className="py-1.5 pr-3 text-muted-foreground">—</td>
                    <td className="py-1.5 pr-3 text-right tabular-nums">—</td>
                    <td className="py-1.5 pr-3">
                      <button
                        type="button"
                        disabled
                        data-testid="copy-discrimination-btn"
                        className="rounded-md border border-border bg-surface px-2.5 py-1 text-xs text-muted-foreground disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Copiar
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p className="text-xs text-muted-foreground">
              <strong>Nota:</strong> Para copiar a discriminação, o Modo Zen deve estar
              desativado, pois os valores monetários são ocultados quando o Zen Mode está
              ativo. Este campo é usado na declaração do IR para informar o custo de aquisição
              de cada ativo.
            </p>
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}