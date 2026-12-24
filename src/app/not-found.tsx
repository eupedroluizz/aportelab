import Link from 'next/link';
import { Home, SearchX } from 'lucide-react';

import { buttonVariants } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div
      data-testid="app-not-found"
      className="flex min-h-[60vh] flex-col items-center justify-center gap-4 py-12 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-neutral-bg text-neutral">
        <SearchX aria-hidden="true" className="size-6" />
      </span>
      <div className="space-y-1">
        <p className="text-xs font-semibold tracking-[0.2em] text-muted-foreground">
          ERRO 404
        </p>
        <h1 className="text-xl font-semibold tracking-tight">
          Página não encontrada
        </h1>
        <p className="mx-auto max-w-md text-sm text-muted-foreground">
          O endereço acessado não existe ou foi movido. Volte para a Visão Geral
          para continuar acompanhando sua carteira.
        </p>
      </div>
      <Link href="/" className={buttonVariants({ variant: 'default' })}>
        <Home aria-hidden="true" />
        Voltar ao início
      </Link>
    </div>
  );
}
