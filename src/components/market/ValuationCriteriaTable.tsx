'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Crosshair,
  ExternalLink,
  Info,
  Pencil,
  Radar,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { EducationalTooltip } from '@/components/shared/EducationalTooltip';
import { EmptyState } from '@/components/shared/EmptyState';
import { MoneyValue } from '@/components/shared/MoneyValue';
import { StatusBadge } from '@/components/shared/StatusBadge';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { PositionSnapshot, ValuationStatus } from '@/lib/finance/contracts';
import type { AssetClass, AssetConfig } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import { AddAssetDialog } from './AddAssetDialog';
import { CriteriaEditorDialog } from './CriteriaEditorDialog';
import {
  ASSET_CLASS_LABELS,
  formatCivilDateBR,
  getAssetById,
} from './market-utils';
import { useIsMobile } from './useMediaQuery';

type CriteriaTab = 'portfolio' | 'watchlist' | 'all';
type MarketClassFilter = 'ALL' | 'STOCK' | 'FII' | 'ETF' | 'BDR' | 'OTHER';
type MarketStatusFilter =
  | 'ALL'
  | Extract<
      ValuationStatus,
      'BELOW_CEILING' | 'NEAR_CEILING' | 'ABOVE_CEILING' | 'DCA_NEUTRAL'
    >;

const OTHER_ASSET_CLASSES: readonly AssetClass[] = [
  'FIXED_INCOME',
  'INTERNATIONAL',
  'CRYPTO',
];

const filterSelectClass =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:w-auto';

function StockRange({
  low,
  high,
}: {
  low: string | null | undefined;
  high: string | null | undefined;
}) {
  if (low === undefined && high === undefined) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs tabular-nums">
      <MoneyValue value={low} kind="currency" sensitive={false} />
      <span className="text-muted-foreground">–</span>
      <MoneyValue value={high} kind="currency" sensitive={false} />
    </span>
  );
}

function MarginValue({ value }: { value: string | null }) {
  return (
    <MoneyValue
      value={value}
      kind="percent"
      sensitive={false}
      showSign
      placeholder="—"
      className={cn(
        'font-medium tabular-nums',
        value !== null && Number(value) < 0
          ? 'text-negative'
          : value !== null && Number(value) >= 0
            ? 'text-positive'
            : 'text-muted-foreground',
      )}
    />
  );
}

function BazinCell({
  position,
  hasJcp,
}: {
  position: PositionSnapshot;
  hasJcp: boolean;
}) {
  const { bazin } = position.valuation;
  return (
    <div className="flex flex-col gap-1">
      <MoneyValue
        value={bazin.value}
        kind="currency"
        sensitive={false}
        placeholder={bazin.status === 'OK' ? '—' : 'N/A'}
        className="font-medium tabular-nums"
      />
      {bazin.extraordinaryDividendWarning ? (
        <Badge
          variant="outline"
          data-testid="bazin-extraordinary-warning"
          className="w-fit border-warning/40 bg-warning-bg text-[10px] text-warning"
        >
          Dividendo extraordinário
        </Badge>
      ) : null}
      {bazin.isGrossEstimate ? (
        <span className="text-[10px] text-muted-foreground">Valor bruto</span>
      ) : null}
      {hasJcp ? (
        <Badge
          variant="outline"
          data-testid="jcp-tax-alert"
          className="w-fit border-border bg-muted text-[10px] text-muted-foreground"
        >
          JCP: IRRF 17,5%
        </Badge>
      ) : null}
    </div>
  );
}

function GrahamCell({ position }: { position: PositionSnapshot }) {
  const { graham } = position.valuation;
  return (
    <div className="flex flex-col gap-1">
      <MoneyValue
        value={graham.value}
        kind="currency"
        sensitive={false}
        placeholder={graham.reason === 'OK' ? '—' : 'N/A'}
        className="font-medium tabular-nums"
      />
      {graham.splitDistortionWarning ? (
        <Badge
          variant="outline"
          className="w-fit border-warning/40 bg-warning-bg text-[10px] text-warning"
        >
          Split/agrupamento
        </Badge>
      ) : null}
      {graham.bankHoldingCaveat ? (
        <Badge
          variant="outline"
          className="w-fit border-border bg-muted text-[10px] text-muted-foreground"
        >
          Caveat bancos/seguros
        </Badge>
      ) : null}
    </div>
  );
}

function PvpCell({ position }: { position: PositionSnapshot }) {
  const { pvp } = position.valuation;
  return (
    <div className="flex flex-col gap-0.5">
      <MoneyValue
        value={pvp.value}
        kind="plain"
        sensitive={false}
        placeholder={pvp.reason === 'OK' ? '—' : 'N/A'}
        className="font-medium tabular-nums"
      />
      {pvp.dataBaseVP ? (
        <span className="text-[10px] text-muted-foreground">
          Base CVM: {formatCivilDateBR(pvp.dataBaseVP)}
        </span>
      ) : pvp.vpReference ? (
        <span className="text-[10px] text-muted-foreground">VP informado</span>
      ) : null}
    </div>
  );
}

function TickerLink({ ticker }: { ticker: string }) {
  return (
    <Link
      href={`/ativos/${ticker}`}
      className="inline-flex items-center gap-1 rounded-sm font-mono text-sm font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {ticker}
      <ExternalLink aria-hidden="true" className="size-3 text-muted-foreground" />
    </Link>
  );
}

/**
 * Tela 2 — Criteria table with portfolio/watchlist tabs, quick add, manual
 * overrides editor, and mobile accordion cards (< 768px).
 */
export function ValuationCriteriaTable() {
  const { portfolio, market, evaluation } = useAppWorkspace();
  const isMobile = useIsMobile();
  const [tab, setTab] = React.useState<CriteriaTab>('portfolio');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [classFilter, setClassFilter] = React.useState<MarketClassFilter>('ALL');
  const [statusFilter, setStatusFilter] =
    React.useState<MarketStatusFilter>('ALL');
  const state = portfolio.state;

  const tabRows = React.useMemo<PositionSnapshot[]>(() => {
    if (!evaluation) return [];
    if (tab === 'portfolio') return evaluation.positions;
    if (tab === 'watchlist') return evaluation.watchlist;
    return [...evaluation.positions, ...evaluation.watchlist];
  }, [evaluation, tab]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    classFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const rows = React.useMemo<PositionSnapshot[]>(() => {
    const query = searchQuery.trim().toLowerCase();
    return tabRows.filter((position) => {
      if (classFilter !== 'ALL') {
        if (classFilter === 'OTHER') {
          if (!OTHER_ASSET_CLASSES.includes(position.assetClass)) return false;
        } else if (position.assetClass !== classFilter) {
          return false;
        }
      }

      if (statusFilter !== 'ALL' && position.valuation.status !== statusFilter) {
        return false;
      }

      if (query.length > 0) {
        const asset = state ? getAssetById(state, position.assetId) : undefined;
        const tickerMatch = position.ticker.toLowerCase().includes(query);
        const nameMatch = asset?.name?.toLowerCase().includes(query) ?? false;
        const sectorMatch =
          asset?.sector?.toLowerCase().includes(query) ?? false;
        if (!tickerMatch && !nameMatch && !sectorMatch) {
          return false;
        }
      }

      return true;
    });
  }, [tabRows, classFilter, statusFilter, searchQuery, state]);

  const clearFilters = React.useCallback(() => {
    setSearchQuery('');
    setClassFilter('ALL');
    setStatusFilter('ALL');
  }, []);

  const jcpAssetIds = React.useMemo(() => {
    const ids = new Set<string>();
    if (!state) return ids;
    for (const dividend of state.dividends) {
      if (dividend.type === 'JCP') ids.add(dividend.assetId);
    }
    return ids;
  }, [state]);

  const handlePromote = async (asset: AssetConfig) => {
    const saved = await portfolio.updatePortfolio((current) => ({
      ...current,
      assets: current.assets.map((item) =>
        item.id === asset.id ? { ...item, status: 'portfolio' } : item,
      ),
    }));
    if (!saved) {
      toast.error('Não foi possível promover o ativo.');
      return;
    }
    toast.success(`${asset.ticker} promovido para a Carteira-Alvo.`);
  };

  const handleDemote = async (
    asset: AssetConfig,
    position: PositionSnapshot,
  ) => {
    if (Number(position.qty) > 0) {
      toast.error(
        `${asset.ticker} possui posição aberta. Zere a posição antes de mover para o Radar.`,
      );
      return;
    }
    const saved = await portfolio.updatePortfolio((current) => ({
      ...current,
      assets: current.assets.map((item) =>
        item.id === asset.id
          ? { ...item, status: 'watchlist', targetWeightPct: item.targetWeightPct }
          : item,
      ),
    }));
    if (!saved) {
      toast.error('Não foi possível mover o ativo para o Radar.');
      return;
    }
    toast.success(`${asset.ticker} movido para o Radar (Watchlist).`);
  };

  const emptyTitle =
    tab === 'watchlist'
      ? 'Nenhum ativo no Radar'
      : tab === 'all'
        ? 'Nenhum ativo cadastrado'
        : 'Nenhum ativo na Carteira-Alvo';
  const emptyDescription =
    'Adicione um ativo informando ticker, classe, perfil de valuation e critério matemático.';

  return (
    <section
      data-testid="valuation-section"
      aria-labelledby="valuation-section-title"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Table2 aria-hidden="true" className="size-4 text-primary" />
          <h2
            id="valuation-section-title"
            className="text-sm font-semibold tracking-tight text-foreground"
          >
            Status vs. Seu Critério
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as CriteriaTab)}
          >
            <TabsList aria-label="Filtrar ativos">
              <TabsTrigger value="portfolio" data-testid="tab-portfolio">
                Carteira
              </TabsTrigger>
              <TabsTrigger value="watchlist" data-testid="tab-watchlist">
                Radar (Watchlist)
              </TabsTrigger>
              <TabsTrigger value="all" data-testid="tab-all">
                Todos
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <AddAssetDialog
            key={tab === 'watchlist' ? 'watchlist' : 'portfolio'}
            defaultStatus={tab === 'watchlist' ? 'watchlist' : 'portfolio'}
          />
        </div>
      </div>

      <Card>
        <CardHeader className="sr-only">
          <h3>Tabela comparativa de critérios</h3>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div
            role="search"
            aria-label="Filtrar ativos da tabela de critérios"
            className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
          >
            <div className="relative min-w-0 flex-1 sm:min-w-[200px]">
              <label htmlFor="market-search-input" className="sr-only">
                Buscar por ticker, nome ou setor
              </label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="market-search-input"
                data-testid="market-search-input"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Buscar ticker, nome ou setor…"
                className="pl-8"
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center">
              <div>
                <label htmlFor="market-class-filter" className="sr-only">
                  Filtrar por classe
                </label>
                <select
                  id="market-class-filter"
                  data-testid="market-class-filter"
                  aria-label="Filtrar por classe"
                  value={classFilter}
                  onChange={(event) =>
                    setClassFilter(event.target.value as MarketClassFilter)
                  }
                  className={filterSelectClass}
                >
                  <option value="ALL">Todas as classes</option>
                  <option value="STOCK">Ações</option>
                  <option value="FII">FIIs</option>
                  <option value="ETF">ETFs</option>
                  <option value="BDR">BDRs</option>
                  <option value="OTHER">Outras</option>
                </select>
              </div>

              <div>
                <label htmlFor="market-status-filter" className="sr-only">
                  Filtrar por status vs. teto
                </label>
                <select
                  id="market-status-filter"
                  data-testid="market-status-filter"
                  aria-label="Filtrar por status vs. teto"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(event.target.value as MarketStatusFilter)
                  }
                  className={filterSelectClass}
                >
                  <option value="ALL">Todos os status</option>
                  <option value="BELOW_CEILING">Abaixo do Teto</option>
                  <option value="NEAR_CEILING">Próximo</option>
                  <option value="ABOVE_CEILING">Acima</option>
                  <option value="DCA_NEUTRAL">Sem Teto / DCA</option>
                </select>
              </div>

              {hasActiveFilters && rows.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid="market-clear-filters-btn"
                  onClick={clearFilters}
                  className="justify-center sm:justify-start"
                >
                  <X aria-hidden="true" className="size-3.5" />
                  Limpar filtros
                </Button>
              ) : null}
            </div>
          </div>

          {rows.length === 0 ? (
            hasActiveFilters && tabRows.length > 0 ? (
              <EmptyState
                data-testid="valuation-filter-empty"
                title="Nenhum ativo corresponde aos filtros"
                description="Ajuste a busca ou os filtros de classe e status para voltar a ver os ativos."
                icon={Search}
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="market-clear-filters-btn"
                    onClick={clearFilters}
                  >
                    Limpar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                data-testid="valuation-empty"
                title={emptyTitle}
                description={emptyDescription}
                icon={Radar}
              />
            )
          ) : isMobile ? (
            <Accordion type="multiple" className="w-full">
              {rows.map((position) => {
                const asset = state
                  ? getAssetById(state, position.assetId)
                  : undefined;
                if (!asset) return null;
                const quote =
                  market.quotes[position.ticker] ??
                  market.context.quotes[position.ticker];
                return (
                  <AccordionItem
                    key={position.assetId}
                    value={position.assetId}
                    data-testid={`asset-row-${position.ticker}`}
                    className="rounded-lg border-b-0"
                  >
                    <AccordionTrigger className="min-h-[44px] items-center gap-2 py-3 hover:no-underline">
                      <span className="flex flex-1 flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold">
                          {position.ticker}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {ASSET_CLASS_LABELS[asset.assetClass]}
                        </span>
                        <StatusBadge status={position.valuation.status} />
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="space-y-2 pb-3">
                      {asset.name || asset.sector ? (
                        <p className="text-xs text-muted-foreground">
                          {[asset.name, asset.sector].filter(Boolean).join(' · ')}
                        </p>
                      ) : null}
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                        <div>
                          <dt className="text-muted-foreground">Cotação</dt>
                          <dd>
                            <MoneyValue
                              value={position.valuation.currentPrice}
                              kind="currency"
                              sensitive={false}
                              currency={asset?.currency ?? "BRL"} 
                              className="font-medium"
                            />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            Faixa 52 semanas
                          </dt>
                          <dd>
                            <StockRange
                              low={quote?.low52w}
                              high={quote?.high52w}
                            />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Teto Ativo</dt>
                          <dd>
                            <MoneyValue
                              value={position.valuation.activeCeiling}
                              kind="currency"
                              sensitive={false}
                              currency={asset?.currency ?? "BRL"} 
                              className="font-medium"
                            />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            Margem vs. Teto
                          </dt>
                          <dd>
                            <MarginValue
                              value={position.valuation.marginToCeilingPct}
                            />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Bazin</dt>
                          <dd>
                            <BazinCell
                              position={position}
                              hasJcp={jcpAssetIds.has(position.assetId)}
                            />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            Ref. Matemática Graham
                          </dt>
                          <dd>
                            <GrahamCell position={position} />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">P/VP</dt>
                          <dd>
                            <PvpCell position={position} />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">
                            Falta p/ Meta
                          </dt>
                          <dd>
                            <MoneyValue
                              value={position.remainingToGoalAmount}
                              currency={asset?.currency ?? "BRL"} 
                              className="font-medium"
                            />
                          </dd>
                        </div>
                      </dl>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/ativos/${position.ticker}`}>
                            <ExternalLink aria-hidden="true" className="size-3.5" />
                            Ver ativo
                          </Link>
                        </Button>
                        <CriteriaEditorDialog
                          asset={asset}
                          trigger={
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              data-testid={`edit-criteria-${position.ticker}`}
                            >
                              <Pencil aria-hidden="true" className="size-3.5" />
                              Editar Critério / Override
                            </Button>
                          }
                        />
                        {asset.status === 'watchlist' ? (
                          <Button
                            type="button"
                            size="sm"
                            data-testid={`promote-asset-${position.ticker}`}
                            onClick={() => void handlePromote(asset)}
                          >
                            <ArrowUpRight aria-hidden="true" className="size-3.5" />
                            Promover para Carteira-Alvo
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid={`demote-asset-${position.ticker}`}
                            onClick={() => void handleDemote(asset, position)}
                          >
                            <Radar aria-hidden="true" className="size-3.5" />
                            Mover para Radar
                          </Button>
                        )}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          ) : (
            <div className="overflow-x-auto">
              <table
                data-testid="valuation-table"
                className="w-full min-w-[1120px] border-collapse text-left text-sm"
              >
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Ticker
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Classe
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Cotação
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Faixa 52s
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Teto Ativo
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      <span className="inline-flex items-center gap-1">
                        Margem vs. Teto %
                        <EducationalTooltip
                          term="Margem vs. Teto"
                          description="Diferença percentual entre a cotação atual e o seu preço-teto ativo. Valores negativos indicam cotação abaixo do teto."
                        />
                      </span>
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      <span className="inline-flex items-center gap-1">
                        Bazin
                        <EducationalTooltip
                          term="Bazin"
                          description="Referência matemática calculada com DPA base ÷ DY alvo definido por você. Proventos de JCP têm retenção de 17,5% em 2026."
                        />
                      </span>
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      <span className="inline-flex items-center gap-1">
                        Ref. Matemática Graham
                        <EducationalTooltip
                          term="Referência Matemática (Fórmula de Graham)"
                          description="Raiz quadrada de (22,5 × LPA × VPA). É apenas uma referência matemática definida pelo usuário, não uma recomendação."
                        />
                      </span>
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      <span className="inline-flex items-center gap-1">
                        P/VP
                        <EducationalTooltip
                          term="P/VP"
                          description="Preço dividido pelo Valor Patrimonial. Para FIIs, o VP por cota vem da base CVM com data-base explícita."
                        />
                      </span>
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Falta p/ Meta
                    </th>
                    <th scope="col" className="py-2 pr-3 font-medium">
                      Status
                    </th>
                    <th scope="col" className="py-2 font-medium">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((position) => {
                    const asset = state
                      ? getAssetById(state, position.assetId)
                      : undefined;
                    if (!asset) return null;
                    const quote =
                      market.quotes[position.ticker] ??
                      market.context.quotes[position.ticker];
                    return (
                      <tr
                        key={position.assetId}
                        data-testid={`asset-row-${position.ticker}`}
                        className="border-b border-border/60 align-top last:border-b-0"
                      >
                        <td className="py-3 pr-3">
                          <TickerLink ticker={position.ticker} />
                          <p className="mt-0.5 max-w-[160px] truncate text-[11px] text-muted-foreground">
                            {asset.name ?? position.ticker}
                          </p>
                          {asset.sector ? (
                            <p className="max-w-[160px] truncate text-[10px] text-muted-foreground/80">
                              {asset.sector}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-3 pr-3 text-xs text-muted-foreground">
                          {ASSET_CLASS_LABELS[asset.assetClass]}
                        </td>
                        <td className="py-3 pr-3 tabular-nums">
                          <MoneyValue
                            value={position.valuation.currentPrice}
                            kind="currency"
                            sensitive={false}
                            currency={asset?.currency ?? "BRL"}
                            className="font-medium"
                          />
                        </td>
                        <td className="py-3 pr-3">
                          <StockRange
                            low={quote?.low52w}
                            high={quote?.high52w}
                          />
                        </td>
                        <td className="py-3 pr-3 tabular-nums">
                          <MoneyValue
                            value={position.valuation.activeCeiling}
                            kind="currency"
                            sensitive={false}
                            currency={asset?.currency ?? "BRL"}
                            className="font-medium"
                          />
                        </td>
                        <td className="py-3 pr-3">
                          <MarginValue
                            value={position.valuation.marginToCeilingPct}
                          />
                        </td>
                        <td className="py-3 pr-3">
                          <BazinCell
                            position={position}
                            hasJcp={jcpAssetIds.has(position.assetId)}
                          />
                        </td>
                        <td className="py-3 pr-3">
                          <GrahamCell position={position} />
                        </td>
                        <td className="py-3 pr-3">
                          <PvpCell position={position} />
                        </td>
                        <td className="py-3 pr-3 tabular-nums">
                          <MoneyValue
                            value={position.remainingToGoalAmount}
                            currency={asset?.currency ?? "BRL"} 
                              className="font-medium"
                          />
                        </td>
                        <td className="py-3 pr-3">
                          <StatusBadge status={position.valuation.status} />
                        </td>
                        <td className="py-3">
                          <div className="flex items-center gap-1">
                            <CriteriaEditorDialog
                              asset={asset}
                              trigger={
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  data-testid={`edit-criteria-${position.ticker}`}
                                  aria-label={`Editar Critério / Override de ${position.ticker}`}
                                  title="Editar Critério / Override"
                                >
                                  <Pencil aria-hidden="true" className="size-3.5" />
                                </Button>
                              }
                            />
                            {asset.status === 'watchlist' ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                data-testid={`promote-asset-${position.ticker}`}
                                aria-label={`Promover ${position.ticker} para Carteira-Alvo`}
                                title="Promover para Carteira-Alvo"
                                onClick={() => void handlePromote(asset)}
                              >
                                <Crosshair aria-hidden="true" className="size-3.5" />
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                data-testid={`demote-asset-${position.ticker}`}
                                aria-label={`Mover ${position.ticker} para Radar`}
                                title="Mover para Radar"
                                onClick={() => void handleDemote(asset, position)}
                              >
                                <Radar aria-hidden="true" className="size-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
            <Info aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
            Status calculado exclusivamente pela comparação matemática entre a
            cotação e os critérios definidos por você. Nenhuma sugestão de
            operação é emitida.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}

export default ValuationCriteriaTable;
