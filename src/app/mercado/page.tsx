'use client';

import * as React from 'react';
import { LineChart } from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { MacroPanel } from '@/components/market/MacroPanel';
import { RebalanceSimulator } from '@/components/market/RebalanceSimulator';
import { ValuationCriteriaTable } from '@/components/market/ValuationCriteriaTable';
import { EmptyState } from '@/components/shared/EmptyState';
import { TableSkeleton } from '@/components/shared/Skeletons';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Tela 2 — Mercado & Critérios ("O que posso ter").
 *
 * Painel Macro + Status vs. Seu Critério + Simulador de Rebalanceamento.
 */
export default function MercadoPage() {
  const { portfolio, market } = useAppWorkspace();

  return (
    <main
      data-testid="mercado-page"
      className="mx-auto w-full max-w-7xl space-y-7 px-4 py-6 md:px-6 lg:px-8"
    >
      <header className="space-y-1">
        <p className="text-xs font-medium tracking-wide text-primary uppercase">
          Tela 2 · O que posso ter
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
          Mercado, Critérios &amp; Simulador
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Acompanhe os indicadores macro, compare a cotação de cada ativo com os
          seus próprios critérios matemáticos e simule a distribuição do próximo
          aporte. Todas as métricas são comparações neutras contra parâmetros
          definidos por você.
        </p>
      </header>

      {portfolio.isLoading ? (
        <div className="space-y-6" data-testid="mercado-loading">
          <Skeleton className="h-[220px] w-full rounded-xl" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-48" />
            <TableSkeleton rows={6} />
          </div>
          <Skeleton className="h-[280px] w-full rounded-xl" />
        </div>
      ) : !portfolio.state ? (
        <EmptyState
          data-testid="mercado-empty"
          title="Carteira indisponível"
          description="Não foi possível carregar os dados locais da carteira. Verifique o armazenamento do navegador ou ative o Modo Demo."
          icon={LineChart}
        />
      ) : (
        <>
          <MacroPanel
            macro={market.macro}
            context={market.context}
            freshness={market.freshness}
            isLoading={market.isLoading}
            error={market.error}
            onRefresh={market.refresh}
          />
          <ValuationCriteriaTable />
          <RebalanceSimulator />
        </>
      )}
    </main>
  );
}
