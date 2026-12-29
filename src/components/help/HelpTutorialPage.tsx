'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  BookOpen,
  ChevronRight,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  GLOSSARY_CATEGORY_LABELS,
  GLOSSARY_LIST,
  type GlossaryCategory,
} from '@/lib/domain/glossary';
import { cn } from '@/lib/utils';

export function HelpTutorialPage() {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedCategory, setSelectedCategory] = React.useState<
    GlossaryCategory | 'todas'
  >('todas');

  const filteredGlossary = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    // Normalize accent/diacritics removal for robust search
    const normalize = (str: string) =>
      str
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();

    const normalizedQ = normalize(q);

    return GLOSSARY_LIST.filter((entry) => {
      const matchesCategory =
        selectedCategory === 'todas' || entry.category === selectedCategory;

      if (!matchesCategory) return false;

      if (!normalizedQ) return true;

      const termNorm = normalize(entry.term);
      const shortNorm = normalize(entry.shortDescription);
      const detailedNorm = normalize(entry.detailedDescription);
      const exampleNorm = entry.example ? normalize(entry.example) : '';
      const keywordsNorm = entry.keywords.map((k) => normalize(k));

      return (
        termNorm.includes(normalizedQ) ||
        shortNorm.includes(normalizedQ) ||
        detailedNorm.includes(normalizedQ) ||
        exampleNorm.includes(normalizedQ) ||
        keywordsNorm.some((kw) => kw.includes(normalizedQ))
      );
    });
  }, [searchQuery, selectedCategory]);

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedCategory('todas');
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 pb-16" data-testid="help-tutorial-page">
      {/* Header */}
      <header className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <BookOpen aria-hidden="true" className="size-5" />
          </span>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Guia Passo a Passo &amp; Glossário
          </h1>
        </div>
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Aprenda a operar o AporteLab com total privacidade Local-First, configure
          suas metas e acompanhe investimentos de forma neutra, educativa e
          matemática.
        </p>
      </header>

      {/* Visual Guide Steps */}
      <section aria-labelledby="guia-passo-a-passo-heading" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2
            id="guia-passo-a-passo-heading"
            className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
          >
            1. Guia Prático de Utilização
          </h2>
          <Badge variant="outline" className="text-xs">
            Orientações v1.1
          </Badge>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {/* Step 1 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  1
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Privacidade &amp; Demo
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Primeiros Passos &amp; Local-First
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Seus dados ficam exclusivamente no seu navegador via IndexedDB
                (Dexie). Nenhum dado financeiro sai para servidores externos. Você
                pode testar instantaneamente ativando o{' '}
                <Link
                  href="/?demo=1"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  Modo Demonstração
                </Link>{' '}
                com ativos fictícios (FIIP11, BANK4, etc.), ou alternar o{' '}
                <strong>Modo Zen</strong> no topo para ocultar valores em reais e
                quantidades na tela de forma segura.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Visão Geral <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Step 2 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  2
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Catálogo &amp; Metas
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Como Cadastrar Ativos &amp; Metas
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Cadastre ações, FIIs ou ETFs utilizando a busca integrada na B3 ou
                insira manualmente. Defina se o ativo participa da sua carteira-alvo
                (via <strong>Percentual %</strong> ou <strong>Ciclo Fixo em R$</strong>)
                ou se fica apenas no Radar/Favoritos. O motor calcula tetos e desvios
                com base em critérios matemáticos (Bazin, Graham, P/VP).
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/metas"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Metas <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Step 3 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  3
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Caixa &amp; Proventos
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Lançamentos, Caixinha &amp; JCP com IRRF
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Gerencie sua <strong>Caixinha</strong> (depósitos e saques de caixa).
                Ao registrar compras, subscrições ou proventos, o AporteLab atualiza
                o preço médio fiscal e calcula automaticamente o imposto retido na
                fonte (IRRF) de JCP: <strong>15%</strong> até 31/12/2025 e{' '}
                <strong>17,5%</strong> a partir de 01/01/2026 (conforme LC 224/2025).
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/lancamentos"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Lançamentos <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Step 4 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  4
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Segurança &amp; IA
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Backup SHA-256 &amp; Assistente de IA
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Exporte o envelope de backup verificado em SHA-256 regularmente para
                evitar o selo de aviso <em>&quot;Sem backup&quot;</em>. Na{' '}
                <Link
                  href="/ia"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  Central de IA
                </Link>
                , gere pacotes de contexto e aplique propostas estruturadas via
                Action Patch com prévia de diff e opção de Desfazer.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/ia"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Central de IA <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Step 5 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  5
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Reservas &amp; Pools
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Cofrinhos &amp; Pools
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Separe reservas pessoais do caixa de investimentos sem distorcer a
                rentabilidade da carteira. Agrupe cofrinhos em um{' '}
                <strong>Pool de Custódia</strong> quando dividirem o mesmo saldo
                real em uma instituição e concilie o rendimento livre com
                transferências pareadas.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/cofrinhos"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Cofrinhos <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Step 6 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  6
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Métricas &amp; Projeção
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Evolução (TWR/MWR/DRIP)
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Compare a curva diária da carteira em Base 100 contra CDI, IBOV e
                IPCA. Acompanhe o retorno <strong>TWR</strong> (ponderado no tempo),{' '}
                <strong>MWR (XIRR)</strong> (considerando o momento dos aportes),
                o retorno real acima da inflação e simule o efeito do{' '}
                <strong>DRIP</strong> (reinvestimento de proventos).
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/evolucao"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Evolução <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Step 7 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  7
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Importação B3
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Importar Planilhas B3 (.xlsx)
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Na <strong>Área do Investidor da B3</strong>, exporte as planilhas de{' '}
                <strong>Negociação</strong> e de <strong>Movimentação</strong> em{' '}
                <strong>.xlsx</strong>. Abra o AporteLab e importe o arquivo na aba{' '}
                <strong>Importação</strong> em{' '}
                <Link
                  href="/lancamentos?tab=import"
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  /lancamentos?tab=import
                </Link>{' '}
                — a leitura acontece <strong>100% local</strong> no seu navegador;
                nenhum arquivo sai do seu dispositivo.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/lancamentos?tab=import"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Importação <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Step 8 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  8
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  Cripto &amp; Exterior v1.2c
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Criptoativos &amp; Exterior (EUA)
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Criptoativos admitem frações com até <strong>8 casas decimais</strong>{' '}
                (ex.: <strong>0,0025</strong>) e três formas de custódia: corretora no
                Brasil, corretora no exterior ou <strong>autocustódia</strong>. No
                Brasil, alienações seguem o <strong>DARF 4600</strong> (isenção de
                R$ 35 mil/mês); em corretora estrangeira, o domínio é o da{' '}
                <strong>Lei 14.754/2023</strong> (apuração anual de 15%). Ativos nos
                EUA são lançados em <strong>USD</strong>, com conversão{' '}
                <strong>USD/BRL (PTAX)</strong> registrada na cotação e retenção de{' '}
                <strong>30%</strong> sobre dividendos na fonte.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/impostos"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Impostos <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* Step 9 */}
          <div className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  9
                </span>
                <Badge variant="secondary" className="text-[11px]">
                  MCP Local v1.2c
                </Badge>
              </div>
              <h3 className="text-base font-semibold text-foreground">
                Ecossistema MCP Local
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                O servidor <strong>aportelab-mcp</strong> lê seu backup e um snapshot
                offline de mercado localmente:{' '}
                <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">
                  aportelab-mcp --file carteira.json --market snapshot.json --zen
                </code>{' '}
                — com <strong>--zen</strong>, nenhum valor em R$ ou US$ sai do
                dispositivo. O snapshot pode ser montado a partir de MCPs abertos
                como <strong>Dados B3 MCP</strong>, <strong>CoinGecko MCP</strong> e{' '}
                <strong>Yahoo Finance MCP</strong>, compondo o ecossistema sem
                chamadas de rede a partir do AporteLab.
              </p>
            </div>
            <div className="mt-5 flex items-center justify-between pt-3 border-t border-border-subtle/60 text-xs">
              <span className="text-muted-foreground">Área relacionada</span>
              <Link
                href="/ia"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                Ir para Central de IA <ChevronRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Glossary Section */}
      <section aria-labelledby="glossario-heading" className="space-y-6 pt-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="glossario-heading"
              className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
            >
              2. Glossário &amp; Termos Técnicos
            </h2>
            <p className="text-sm text-muted-foreground">
              Explicações neutras e matemáticas de todos os conceitos do AporteLab (
              {GLOSSARY_LIST.length} termos).
            </p>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-72">
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              data-testid="glossary-search"
              aria-label="Buscar termos no glossário"
              placeholder="Buscar termo, sigla ou palavra-chave..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface-muted/50 py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>
        </div>

        {/* Category Filter Buttons */}
        <div
          role="region"
          aria-label="Filtros de categoria do glossário"
          className="flex flex-wrap gap-2"
        >
          <button
            type="button"
            onClick={() => setSelectedCategory('todas')}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              selectedCategory === 'todas'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'border border-border bg-surface text-muted-foreground hover:bg-surface-muted hover:text-foreground',
            )}
          >
            Todas ({GLOSSARY_LIST.length})
          </button>
          {Object.entries(GLOSSARY_CATEGORY_LABELS).map(([catKey, label]) => {
            const category = catKey as GlossaryCategory;
            const count = GLOSSARY_LIST.filter(
              (item) => item.category === category,
            ).length;
            const active = selectedCategory === category;

            return (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'border border-border bg-surface text-muted-foreground hover:bg-surface-muted hover:text-foreground',
                )}
              >
                {label} ({count})
              </button>
            );
          })}
        </div>

        {/* Glossary Grid or Empty State */}
        {filteredGlossary.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredGlossary.map((entry) => {
              const categoryLabel =
                GLOSSARY_CATEGORY_LABELS[entry.category] ?? entry.category;

              return (
                <div
                  key={entry.key}
                  id={`glossario-${entry.key}`}
                  data-testid={`glossary-item-${entry.key}`}
                  className="flex flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 shadow-sm transition-all hover:border-primary/40 scroll-mt-20"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-foreground">
                        {entry.term}
                      </h3>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        {categoryLabel}
                      </Badge>
                    </div>
                    <p className="text-sm font-medium leading-snug text-foreground/90">
                      {entry.shortDescription}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {entry.detailedDescription}
                    </p>
                    {entry.example ? (
                      <div className="rounded-lg bg-surface-muted/60 p-2.5 text-xs leading-relaxed text-muted-foreground">
                        <strong className="font-medium text-foreground">Exemplo:</strong>{' '}
                        {entry.example}
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-4 pt-3 border-t border-border-subtle/60 flex flex-wrap gap-1">
                    {entry.keywords.map((kw) => (
                      <span
                        key={kw}
                        className="rounded-md bg-muted px-2 py-0.5 text-[10px] text-muted-foreground"
                      >
                        #{kw}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            role="alert"
            className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border p-12 text-center"
          >
            <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Search aria-hidden="true" className="size-6" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-foreground">
              Nenhum termo encontrado
            </h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Não encontramos resultados para &quot;{searchQuery}&quot; na categoria
              selecionada. Tente buscar outro termo ou limpar os filtros.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4 gap-2"
              onClick={handleClearFilters}
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Limpar busca e filtros
            </Button>
          </div>
        )}
      </section>

      {/* CVM Compliance Notice Footer */}
      <footer className="rounded-xl border border-border-subtle bg-surface-muted/40 p-4 text-xs leading-relaxed text-muted-foreground">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <ShieldCheck aria-hidden="true" className="size-4 text-positive" />
          <span>Conformidade CVM Resolução 19/20</span>
        </div>
        <p className="mt-1">
          O AporteLab é uma ferramenta de controle patrimonial e comparação de
          critérios matemáticos de valuation. Nenhuma informação contida neste guia
          ou glossário constitui recomendação de compra, venda ou garantia de retorno
          financeiro.
        </p>
      </footer>
    </div>
  );
}
