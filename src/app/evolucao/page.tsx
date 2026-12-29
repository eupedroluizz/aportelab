'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { EvolutionPage } from '@/components/portfolio/EvolutionPage';

type EvolucaoTab = 'retornos' | 'composicao' | 'projecoes';

function parseEvolucaoTab(value: string | null): EvolucaoTab {
  if (value === 'composicao' || value === 'projecoes') return value;
  return 'retornos';
}

function EvolucaoPageWithParams() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const tab: EvolucaoTab = parseEvolucaoTab(searchParams.get('tab'));

  const handleTabChange = React.useCallback(
    (nextTab: EvolucaoTab) => {
      router.replace(`/evolucao?tab=${nextTab}`, { scroll: false });
    },
    [router],
  );

  return <EvolutionPage tab={tab} onTabChange={handleTabChange} />;
}

export default function EvolucaoRoutePage() {
  return (
    <React.Suspense fallback={null}>
      <EvolucaoPageWithParams />
    </React.Suspense>
  );
}
