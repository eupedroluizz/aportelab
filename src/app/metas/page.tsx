'use client';

import * as React from 'react';
import { Target } from 'lucide-react';

import { useAppWorkspace } from '@/components/layout/AppWorkspaceProvider';
import { ChallengeGrid } from '@/components/goals/ChallengeGrid';
import { GoalsManager } from '@/components/goals/GoalsManager';
import { EmptyState } from '@/components/shared/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Tela 4 — Metas & Desafio ("O que quero ter").
 *
 * Gestão de metas (% / Ciclo Fixo), fases opcionais, Magic Number e grade
 * responsiva do Desafio de Aportes.
 */
export default function MetasPage() {
  const { portfolio } = useAppWorkspace();

  return (
    <main
      data-testid="metas-page"
      className="mx-auto w-full max-w-7xl space-y-7 px-4 py-6 md:px-6 lg:px-8"
    >
      <header className="space-y-1">
        <p className="text-xs font-medium tracking-wide text-primary uppercase">
          Tela 4 · O que quero ter
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground md:text-3xl">
          Metas, Fases, Magic Number &amp; Desafio
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Defina o modo de meta da carteira, ajuste pesos e prioridades por
          ativo, organize fases opcionais e acompanhe o Magic Number e a grade
          do Desafio de Aportes. Tudo é calculado contra os seus próprios
          parâmetros.
        </p>
      </header>

      {portfolio.isLoading ? (
        <div className="space-y-6" data-testid="metas-loading">
          <Skeleton className="h-[220px] w-full rounded-xl" />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-[360px] w-full rounded-xl" />
            <Skeleton className="h-[360px] w-full rounded-xl" />
          </div>
          <Skeleton className="h-[320px] w-full rounded-xl" />
        </div>
      ) : !portfolio.state ? (
        <EmptyState
          data-testid="metas-empty"
          title="Carteira indisponível"
          description="Não foi possível carregar os dados locais da carteira. Verifique o armazenamento do navegador ou ative o Modo Demo."
          icon={Target}
        />
      ) : (
        <>
          <GoalsManager />
          <ChallengeGrid />
        </>
      )}
    </main>
  );
}
