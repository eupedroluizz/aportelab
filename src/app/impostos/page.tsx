'use client';

import * as React from 'react';
import { TaxesPage } from '@/components/tax/TaxesPage';

export default function ImpostosPage() {
  return (
    <React.Suspense
      fallback={
        <div
          data-testid="impostos-loading"
          className="mx-auto flex w-full max-w-6xl flex-col gap-4"
        >
          <div className="h-9 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-40 animate-pulse rounded-xl border border-border-subtle bg-surface" />
        </div>
      }
    >
      <TaxesPage />
    </React.Suspense>
  );
}
