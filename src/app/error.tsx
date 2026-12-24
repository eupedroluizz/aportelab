'use client';

import Link from 'next/link';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      data-testid="app-error"
      className="flex min-h-[60vh] flex-col items-center justify-center gap-4 py-12 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-negative-bg text-negative">
        <AlertTriangle aria-hidden="true" className="size-6" />
      </span>
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">
          Algo deu errado por aqui
        </h1>
        <p className="mx-auto max-w-md text-sm text-muted-foreground">
          Não foi possível carregar esta página. Seus dados locais continuam
          salvos no navegador; tente novamente ou volte para a Visão Geral.
        </p>
        {error.digest ? (
          <p className="font-mono text-[11px] text-muted-foreground">
            Código do erro: {error.digest}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" onClick={reset}>
          <RotateCcw aria-hidden="true" />
          Tentar novamente
        </Button>
        <Link href="/" className={buttonVariants({ variant: 'outline' })}>
          <Home aria-hidden="true" />
          Voltar ao início
        </Link>
      </div>
    </div>
  );
}
