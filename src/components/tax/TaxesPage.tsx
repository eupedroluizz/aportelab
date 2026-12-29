'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Decimal from 'decimal.js';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calculator,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Globe,
  Landmark,
  Receipt,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { GlossaryHelp } from '@/components/shared/GlossaryHelp';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useZenMode } from '@/hooks/useZenMode';
import { getJcpTaxRate } from '@/lib/domain/constants';
import { asCivilDate, type AssetClass } from '@/lib/domain/types';
import { formatAssetQty } from '@/lib/finance/format';
import { evaluateFullTaxReport } from '@/lib/finance/tax';
import type { TaxBucket } from '@/lib/finance/contracts';

const BUCKET_LABELS: Record<TaxBucket, string> = {
  COMMON_SWING: 'Ações / ETFs / BDRs (15%)',
  DAY_TRADE: 'Day Trade (20%)',
  FII: 'FIIs (20%)',
  CRYPTO_BR: 'Cripto BR (15% · DARF 4600)',
  OFFSHORE_ANNUAL: 'Exterior / Offshore (15% anual)',
  WITHHELD_SOURCE: 'IRRF na Fonte (Renda Fixa / Fundos)',
};

const ASSET_CLASS_PT: Record<AssetClass, string> = {
  STOCK: 'Ação',
  FII: 'FII',
  ETF: 'ETF',
  BDR: 'BDR',
  FIXED_INCOME: 'Renda Fixa',
  FUND: 'Fundo',
  INTERNATIONAL: 'Internacional',
  CRYPTO: 'Cripto',
};

type PageTab = 'b3' | 'domains' | 'dividends' | 'bens';

const VALID_TABS: readonly PageTab[] = ['b3', 'domains', 'dividends', 'bens'];

function formatYearMonthPt(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  return `${parts[1]}/${parts[0]}`;
}

export function TaxesPage() {
  const { portfolio } = useAppWorkspace();
  const { zenMode } = useZenMode();
  const state = portfolio.state;

  const taxYears = React.useMemo(() => {
    const years = new Set<number>([2026, 2025]);
    if (state) {
      for (const d of state.dividends) {
        const y = Number.parseInt(d.payDate.slice(0, 4), 10);
        if (!Number.isNaN(y)) years.add(y);
      }
      for (const o of state.orders) {
        const y = Number.parseInt(o.date.slice(0, 4), 10);
        if (!Number.isNaN(y)) years.add(y);
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [state]);

  const [selectedYear, setSelectedYear] = React.useState<number>(2026);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const router = useRouter();
  const searchParams = useSearchParams();

  const urlTab = searchParams.get('tab');
  const tab: PageTab = VALID_TABS.includes(urlTab as PageTab)
    ? (urlTab as PageTab)
    : 'b3';

  function handleTabChange(value: string) {
    const next: PageTab = VALID_TABS.includes(value as PageTab)
      ? (value as PageTab)
      : 'b3';
    router.replace(`/impostos?tab=${next}`, { scroll: false });
  }

  const report = React.useMemo(() => {
    if (!state) return null;
    const asOfDate = asCivilDate(`${selectedYear}-12-31`);
    return evaluateFullTaxReport(state, selectedYear, asOfDate);
  }, [state, selectedYear]);

  const handleCopyDiscrimination = async (assetId: string, text: string) => {
    if (zenMode) {
      toast.info('Desative o Modo Zen para copiar a discriminação com valores.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(assetId);
      toast.success('Discriminação copiada para a área de transferência.');
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === assetId ? null : prev));
      }, 2000);
    } catch {
      toast.error('Não foi possível copiar automaticamente.');
    }
  };

  if (portfolio.isLoading || !state || !report) {
    return (
      <div data-testid="impostos-page" className="mx-auto max-w-6xl space-y-5">
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-sm text-muted-foreground">Carregando apuração fiscal...</p>
        </div>
      </div>
    );
  }

  const b3Domain = report.domains.find((d) => d.domain === 'B3_DARF_6015');
  const cryptoDomain = report.domains.find((d) => d.domain === 'CRYPTO_BR_4600');
  const offshoreDomain = report.domains.find((d) => d.domain === 'OFFSHORE_ANNUAL_15');
  const withheldDomain = report.domains.find((d) => d.domain === 'WITHHELD_SOURCE');
  const jcpRatePct = getJcpTaxRate(`${selectedYear}-06-01`) === '0.175' ? '17,5%' : '15%';

  const darfDue = new Decimal(b3Domain?.totalDarfPayable ?? '0');
  const hasDarfDue = darfDue.gt(0);
  const proventosTotal = new Decimal(report.dividendsSummary.exemptDividendsTotal)
    .plus(report.dividendsSummary.fiiYieldsTotal)
    .plus(report.dividendsSummary.jcpNetTotal)
    .plus(report.dividendsSummary.foreignDividendsGrossBrl ?? '0.00')
    .toFixed(2);
  const bensCount = report.bensEDireitos.length;

  return (
    <div data-testid="impostos-page" className="mx-auto max-w-6xl min-w-0 space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-foreground">
            <Receipt aria-hidden="true" className="size-5 text-primary" />
            Impostos &amp; Apuração IRPF
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Apuração matemática local segregada por domínio tributário (B3 DARF 6015, Cripto BR DARF 4600,
            Exterior Lei 14.754/2023 e IRRF na fonte).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="tax-year-selector" className="text-xs font-medium text-muted-foreground">
            Ano-Calendário:
          </label>
          <select
            id="tax-year-selector"
            data-testid="tax-year-selector"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number.parseInt(e.target.value, 10))}
            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {taxYears.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
      </header>

      <section
        data-testid="tax-compliance-banner"
        role="note"
        className="rounded-xl border border-warning/40 bg-warning-bg p-4 text-warning"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold">
              Aviso Educativo — Apoio Informativo Local (CVM Res. 19/20 &amp; IRPF)
            </h2>
            <p className="text-xs leading-relaxed opacity-90">
              Os cálculos abaixo são estimativas matemáticas geradas localmente a partir dos seus lançamentos.
              Não constituem recomendação de investimento nem consultoria contábil ou tributária oficial.
              Sempre confira seus informes de rendimentos e utilize o programa oficial da Receita Federal
              ou consulte um contador habilitado.
            </p>
          </div>
        </div>
      </section>

      {/* Resumo Simples da Situação Fiscal */}
      <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            Resumo Simples da sua Situação Fiscal ({selectedYear})
          </h2>
        </div>
        <p className="text-xs text-muted-foreground">
          Snapshot educativo dos valores apurados localmente a partir dos seus
          lançamentos. Não é a declaração oficial do IRPF nem recomendação de
          investimento.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border p-3">
            <p className="text-[11px] text-muted-foreground">DARF 6015 (B3)</p>
            <Badge
              variant={hasDarfDue ? 'destructive' : 'positive'}
            >
              {hasDarfDue ? '⚠ DARF pendente' : '✅ Nada a pagar'}
            </Badge>
            {hasDarfDue && (
              <p className="mt-1 text-sm font-semibold tabular-nums">
                <MoneyValue value={b3Domain?.totalDarfPayable ?? '0'} kind="currency" />
              </p>
            )}
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-[11px] text-muted-foreground">Proventos recebidos</p>
            <p className="mt-1 text-sm font-semibold tabular-nums">
              <MoneyValue value={proventosTotal} kind="currency" />
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              Dividendos isentos + rendimentos de FIIs + JCP líquido + proventos no exterior
              (bruto BRL)
            </p>
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-[11px] text-muted-foreground">
              Ativos em Bens e Direitos
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums">{bensCount}</p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              Posição fiscal em 31/12/{selectedYear}
            </p>
          </div>
          <div className="rounded-lg border p-3 flex flex-col gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => handleTabChange('bens')}
              data-testid="resumo-ver-bens"
            >
              Ver Bens e Direitos
            </Button>
          </div>
        </div>
      </section>

      <Tabs value={tab} onValueChange={handleTabChange} className="w-full space-y-4" data-testid="tax-tabs">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4">
          <TabsTrigger value="b3" data-testid="tab-tax-b3" className="text-xs sm:text-sm">
            DARF 6015 (B3)
          </TabsTrigger>
          <TabsTrigger value="domains" data-testid="tab-tax-domains" className="text-xs sm:text-sm">
            Outros Domínios
          </TabsTrigger>
          <TabsTrigger value="dividends" data-testid="tab-tax-dividends" className="text-xs sm:text-sm">
            Proventos &amp; Alertas
          </TabsTrigger>
          <TabsTrigger value="bens" data-testid="tab-tax-bens" className="text-xs sm:text-sm">
            Bens e Direitos
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: DARF 6015 (B3) */}
        <TabsContent value="b3" data-testid="tab-tax-b3-content" className="space-y-4">
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Calculator aria-hidden="true" className="size-4 text-primary" />
                  Apuração Mensal B3 — DARF 6015 ({selectedYear})
                  <GlossaryHelp termKey="darf_6015" />
                </h2>
                <p className="text-xs text-muted-foreground">
                  Gavetas estritamente isoladas: Swing Trade comum (15%), Day Trade
                  (20%) e FIIs (20%). Mínimo de recolhimento R$ 10,00 acumula sem multa.
                </p>
                <div className="flex flex-wrap gap-2 text-xs mt-1">
                  <span className="font-medium text-muted-foreground">
                    Isenção R$ 20k/mês:
                  </span>{' '}
                  só em Ações (swing trade).<GlossaryHelp termKey="isencao_20k" />
                  <span className="font-medium text-muted-foreground ml-2">
                    Prejuízo compensável:
                  </span>{' '}
                  só dentro da mesma gaveta.<GlossaryHelp termKey="prejuizo_compensavel" />
                </div>
              </div>
            </div>

            {b3Domain ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-[11px] text-muted-foreground">Vendas brutas ({selectedYear})</p>
                  <p className="mt-1 text-base font-semibold text-foreground">
                    <MoneyValue value={b3Domain.totalGrossSales} kind="currency" />
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-[11px] text-muted-foreground">IR apurado no ano</p>
                  <p className="mt-1 text-base font-semibold text-foreground">
                    <MoneyValue value={b3Domain.totalTaxDue} kind="currency" />
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-[11px] text-muted-foreground">DARF 6015 a pagar</p>
                  <p className="mt-1 text-base font-semibold text-foreground">
                    <MoneyValue value={b3Domain.totalDarfPayable} kind="currency" />
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-[11px] text-muted-foreground">
                    Prejuízo a compensar / DARF &lt; R$ 10
                  </p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    <MoneyValue value={b3Domain.carryForwardLossEnd} kind="currency" />
                    <span className="mx-1.5 text-muted-foreground">·</span>
                    <MoneyValue value={b3Domain.darfCarryForwardEnd} kind="currency" />
                  </p>
                </div>
              </div>
            ) : null}

            {report.b3Monthly.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center">
                <p className="text-sm font-medium text-foreground">
                  Nenhuma venda ou amortização tributável em B3 registrada em {selectedYear}.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Quando houver vendas de Ações, FIIs, ETFs ou BDRs, a apuração mensal por gaveta aparecerá aqui.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Mês</th>
                      <th className="py-2 pr-3 font-medium">Gaveta</th>
                      <th className="py-2 pr-3 text-right font-medium">Vendas Brutas</th>
                      <th className="py-2 pr-3 text-right font-medium">Ganho Líquido</th>
                      <th className="py-2 pr-3 text-center font-medium">Isenção 20k</th>
                      <th className="py-2 pr-3 text-right font-medium">Prejuízo Acum.</th>
                      <th className="py-2 pr-3 text-right font-medium">DARF a Pagar</th>
                      <th className="py-2 text-right font-medium">Acum. &lt; R$ 10</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {report.b3Monthly.map((row) => (
                      <tr key={`${row.month}-${row.bucket}`}>
                        <td className="py-2.5 pr-3 font-mono text-foreground">
                          {formatYearMonthPt(row.month)}
                        </td>
                        <td className="py-2.5 pr-3 text-foreground">
                          {BUCKET_LABELS[row.bucket]}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          <MoneyValue value={row.grossSales} kind="currency" />
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          <MoneyValue value={row.netGainBeforeLossOffset} kind="currency" showSign />
                        </td>
                        <td className="py-2.5 pr-3 text-center">
                          {row.isExempt ? (
                            <Badge variant="positive">Isento</Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          <MoneyValue value={row.carryForwardLossEnd} kind="currency" />
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold">
                          <MoneyValue value={row.darfPayableNow} kind="currency" />
                        </td>
                        <td className="py-2.5 text-right">
                          <MoneyValue value={row.darfCarryForwardOut} kind="currency" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </TabsContent>

        {/* Tab 2: Outros Domínios Fiscais */}
        <TabsContent value="domains" data-testid="tab-tax-domains-content" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* Cripto BR (DARF 4600) */}
            <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Coins aria-hidden="true" className="size-4 text-primary" />
                  Cripto BR (DARF 4600)
                </h2>
                <GlossaryHelp termKey="darf_4600" />
              </div>
              <p className="text-xs text-muted-foreground">
                Isenção mensal para vendas até R$ 35.000/mês em corretoras no Brasil ou autocustódia.
                Alíquota de 15% sobre ganho de capital, 100% isolado do DARF 6015.
              </p>
              <dl className="space-y-1.5 border-t border-border pt-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Vendas brutas:</dt>
                  <dd><MoneyValue value={cryptoDomain?.totalGrossSales ?? '0.00'} kind="currency" /></dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Ganho líquido:</dt>
                  <dd><MoneyValue value={cryptoDomain?.totalNetGain ?? '0.00'} kind="currency" showSign /></dd>
                </div>
                <div className="flex justify-between font-semibold">
                  <dt className="text-foreground">DARF 4600 a pagar:</dt>
                  <dd><MoneyValue value={cryptoDomain?.totalDarfPayable ?? '0.00'} kind="currency" /></dd>
                </div>
              </dl>
              <p className="text-[10px] text-muted-foreground mt-1">
                Quando se aplica: vendas de criptoativos acima de R$ 35.000/mês em
                corretoras brasileiras ou autocustódia; apuração mensal isolada da B3.
              </p>
              <Button asChild size="sm">
                <Link href="/lancamentos?novo=1">Registrar operação em Lançamentos</Link>
              </Button>
            </section>

            {/* Exterior / Offshore (Lei 14.754/2023) */}
            <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Globe aria-hidden="true" className="size-4 text-primary" />
                  Exterior &amp; Offshore (15% anual)
                </h2>
                <GlossaryHelp termKey="lei_14754_offshore" />
              </div>
              <p className="text-xs text-muted-foreground">
                Lei nº 14.754/2023: ativos no exterior e cripto em exchanges estrangeiras com apuração
                anual fixa de 15%, sem isenção de R$ 35k e compensação restrita ao domínio offshore.
              </p>
              <dl className="space-y-1.5 border-t border-border pt-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Alienações ({selectedYear}):</dt>
                  <dd><MoneyValue value={offshoreDomain?.totalGrossSales ?? '0.00'} kind="currency" /></dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Resultado líquido:</dt>
                  <dd><MoneyValue value={offshoreDomain?.totalNetGain ?? '0.00'} kind="currency" showSign /></dd>
                </div>
                <div className="flex justify-between font-semibold">
                  <dt className="text-foreground">IR anual estimado (15%):</dt>
                  <dd><MoneyValue value={offshoreDomain?.totalTaxDue ?? '0.00'} kind="currency" /></dd>
                </div>
              </dl>
              <p className="text-[10px] text-muted-foreground mt-1">
                Quando se aplica: ativos no exterior e cripto em exchanges
                estrangeiras; apuração anual fixa de 15% na Declaração de Ajuste
                Anual.
              </p>
              <Button asChild size="sm">
                <Link href="/lancamentos?novo=1">Registrar operação em Lançamentos</Link>
              </Button>
            </section>

            {/* Renda Fixa & Fundos (IRRF na Fonte) */}
            <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Landmark aria-hidden="true" className="size-4 text-primary" />
                  Renda Fixa &amp; Fundos
                </h2>
                <GlossaryHelp termKey="irrf_fonte" />
              </div>
              <p className="text-xs text-muted-foreground">
                Tributação retida na fonte pela instituição financeira (tabela regressiva / come-cotas).
                Nunca entra no DARF 6015 nem gera prejuízo compensável com Ações ou FIIs.
              </p>
              <dl className="space-y-1.5 border-t border-border pt-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Resgates registrados:</dt>
                  <dd><MoneyValue value={withheldDomain?.totalGrossSales ?? '0.00'} kind="currency" /></dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Regime:</dt>
                  <dd className="text-foreground">Retido na fonte</dd>
                </div>
                <div className="flex justify-between font-semibold">
                  <dt className="text-foreground">DARF avulso:</dt>
                  <dd className="text-muted-foreground">Não aplicável</dd>
                </div>
              </dl>
              <p className="text-[10px] text-muted-foreground mt-1">
                Quando se aplica: resgates, vencimentos e come-cotas de renda fixa
                e fundos com IRRF retido na fonte; nunca entra no DARF 6015.
              </p>
              <Button asChild size="sm">
                <Link href="/lancamentos?novo=1">Registrar operação em Lançamentos</Link>
              </Button>
            </section>
          </div>
        </TabsContent>

        {/* Tab 3: Proventos & Alertas */}
        <TabsContent value="dividends" data-testid="tab-tax-dividends-content" className="space-y-4">
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Proventos &amp; Alertas Fiscais ({selectedYear})
                </h2>
                <p className="text-xs text-muted-foreground">
                  JCP com IRRF de {jcpRatePct} (LC nº 224/2025: 17,5% a partir de 2026)
                  e monitoramento de dividendos acima de R$ 50.000/mês{' '}
                  <GlossaryHelp termKey="dividendo_50k_alerta" /> por empresa pagadora
                  (Lei nº 15.270/2025).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-[11px] text-muted-foreground">Dividendos isentos</p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  <MoneyValue value={report.dividendsSummary.exemptDividendsTotal} kind="currency" />
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-[11px] text-muted-foreground">Rendimentos de FIIs</p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  <MoneyValue value={report.dividendsSummary.fiiYieldsTotal} kind="currency" />
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-[11px] text-muted-foreground">JCP líquido (IRRF {jcpRatePct})</p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  <MoneyValue value={report.dividendsSummary.jcpNetTotal} kind="currency" />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Retido: <MoneyValue value={report.dividendsSummary.jcpWithholdingTotal} kind="currency" />
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-[11px] text-muted-foreground">IR retido no exterior</p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  <MoneyValue value={report.dividendsSummary.foreignWithholdingTotal} kind="currency" />
                </p>
              </div>
              <div
                className="rounded-lg border border-border bg-muted/20 p-3"
                data-testid="foreign-dividends-gross-brl"
              >
                <p className="text-[11px] text-muted-foreground">
                  Proventos no exterior (bruto BRL)
                </p>
                <p className="mt-1 text-base font-semibold text-foreground">
                  <MoneyValue
                    value={report.dividendsSummary.foreignDividendsGrossBrl ?? '0.00'}
                    kind="currency"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Valor bruto convertido, distinto dos dividendos isentos.
                </p>
              </div>
            </div>

            {report.dividendsSummary.alerts.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-positive/30 bg-positive-bg px-3 py-2.5 text-xs text-positive">
                <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
                <span>
                  Nenhum alerta de retenção adicional de proventos detectado em {selectedYear}.
                </span>
              </div>
            ) : (
              <ul className="space-y-2">
                {report.dividendsSummary.alerts.map((alert, idx) => (
                  <li
                    key={`${alert.month}-${alert.assetId}-${alert.kind}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning-bg px-3 py-2.5 text-xs text-warning"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                      <div>
                        <p className="font-semibold">
                          {alert.ticker} · {formatYearMonthPt(alert.month)} (
                          {alert.kind === 'DIVIDEND_50K_THRESHOLD'
                            ? 'Dividendos > R$ 50k/mês'
                            : 'JCP IRRF 17,5% (2026+)'}
                          )
                        </p>
                        <p className="opacity-90">
                          Bruto: <MoneyValue value={alert.grossAmount} kind="currency" /> · Retenção
                          estimada: <MoneyValue value={alert.withholdingTax} kind="currency" /> · Líquido:{' '}
                          <MoneyValue value={alert.netAmount} kind="currency" />
                        </p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TabsContent>

        {/* Tab 4: Bens e Direitos (31/12/YYYY) */}
        <TabsContent value="bens" data-testid="tab-tax-bens-content" className="space-y-4">
          <section className="rounded-xl border border-border bg-surface p-4 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Building2 aria-hidden="true" className="size-4 text-primary" />
                  Bens e Direitos — Posição Fiscal em 31/12/{selectedYear}
                  <GlossaryHelp termKey="bens_e_direitos" />
                </h2>
                <p className="text-xs text-muted-foreground">
                  Custo fiscal de aquisição em BRL na data-base 31/12/{selectedYear}.
                  {zenMode
                    ? ' Modo Zen ativo: valores e cópia da discriminação estão ocultos para proteger sua privacidade.'
                    : ' Use o botão copiar para colar a discriminação no programa da Receita Federal.'}
                </p>
              </div>
            </div>

            {report.bensEDireitos.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center">
                <p className="text-sm font-medium text-foreground">
                  Nenhuma posição em custódia em 31/12/{selectedYear}.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[660px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Ativo</th>
                      <th className="py-2 pr-3 font-medium">Classe</th>
                      <th className="py-2 pr-3 text-right font-medium">Quantidade</th>
                      <th className="py-2 pr-3 text-right font-medium">Preço Médio</th>
                      <th className="py-2 pr-3 text-right font-medium">Custo Fiscal (BRL)</th>
                      <th className="py-2 text-right font-medium">Discriminação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {report.bensEDireitos.map((item) => (
                      <tr key={item.assetId} data-testid={`bens-row-${item.ticker}`}>
                        <td className="py-2.5 pr-3">
                          <span className="font-semibold text-foreground">{item.ticker}</span>
                          {item.name ? (
                            <span className="block text-[11px] text-muted-foreground">
                              {item.name}
                            </span>
                          ) : null}
                          {item.cnpj ? (
                            <span className="block font-mono text-[10px] text-muted-foreground">
                              CNPJ: {item.cnpj}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2.5 pr-3 text-foreground">
                          {ASSET_CLASS_PT[item.assetClass]}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          {zenMode ? (
                            <MoneyValue value={item.qty} kind="quantity" />
                          ) : (
                            formatAssetQty(item.qty, item.assetClass)
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          <MoneyValue value={item.averagePrice} kind="currency" />
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold">
                          <MoneyValue value={item.fiscalCostBasisBrl} kind="currency" />
                        </td>
                        <td className="py-2.5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={zenMode}
                            data-testid={`copy-bens-${item.ticker}`}
                            onClick={() => {
                              void handleCopyDiscrimination(item.assetId, item.discriminationText);
                            }}
                          >
                            {copiedId === item.assetId ? (
                              <>
                                <Check aria-hidden="true" className="size-3.5" />
                                Copiado
                              </>
                            ) : (
                              <>
                                <Copy aria-hidden="true" className="size-3.5" />
                                {zenMode ? 'Oculto (Zen)' : 'Copiar'}
                              </>
                            )}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}
