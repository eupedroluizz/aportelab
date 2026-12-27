import { AlertTriangle, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';

export interface DemoBannerProps {
  onExit?: () => void;
  isExiting?: boolean;
  onReset?: () => void;
  isResetting?: boolean;
}

/**
 * Fixed identification banner required by RF-09 while the isolated demo
 * database is active. Copy is mandated verbatim.
 */
export function DemoBanner({
  onExit,
  isExiting = false,
  onReset,
  isResetting = false,
}: DemoBannerProps) {
  return (
    <div
      data-testid="demo-banner"
      role="note"
      className="sticky top-14 z-30 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-border-subtle bg-amber-950 dark:bg-amber-950 px-3 py-2 text-center text-xs font-medium text-white"
    >
      <span className="flex items-center gap-1.5">
        <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
        <span>
          Modo Demo — dados fictícios meramente ilustrativos, não constitui
          carteira recomendada
        </span>
      </span>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {onReset ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="demo-reset-btn"
            className="border-amber-200/40 bg-transparent text-white hover:bg-amber-900/60 hover:text-white"
            disabled={isResetting || isExiting}
            onClick={onReset}
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            {isResetting ? 'Resetando...' : 'Resetar demo'}
          </Button>
        ) : null}
        {onExit ? (
          <Button
            type="button"
            size="sm"
            variant="warning"
            disabled={isExiting || isResetting}
            onClick={onExit}
          >
            {isExiting ? 'Saindo...' : 'Sair do modo demo'}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
