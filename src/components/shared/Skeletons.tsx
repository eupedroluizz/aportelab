import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface SkeletonBlockProps {
  className?: string;
}

/** Fixed-height KPI grid placeholder (prevents CLS while IndexedDB hydrates). */
export function KpiSkeleton({ count = 4, className }: SkeletonBlockProps & { count?: number }) {
  return (
    <div
      aria-busy="true"
      className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', className)}
    >
      <span className="sr-only">Carregando indicadores</span>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="flex h-24 flex-col justify-between rounded-xl border border-border bg-surface p-4"
        >
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-6 w-28" />
        </div>
      ))}
    </div>
  );
}

/** Matches the macro ticker bar height so the header never jumps. */
export function TickerBarSkeleton({ className }: SkeletonBlockProps) {
  return (
    <div
      aria-busy="true"
      className={cn(
        'flex h-11 items-center gap-3 overflow-hidden border-b border-border bg-surface px-3',
        className,
      )}
    >
      <span className="sr-only">Carregando indicadores de mercado</span>
      {Array.from({ length: 7 }, (_, index) => (
        <div key={index} className="flex shrink-0 items-center gap-2">
          <Skeleton className="h-3 w-10" />
          <Skeleton className="h-4 w-14" />
        </div>
      ))}
    </div>
  );
}

/** Fixed row heights keep dense tables stable on first paint. */
export function TableSkeleton({
  rows = 6,
  columns = 5,
  className,
}: SkeletonBlockProps & { rows?: number; columns?: number }) {
  return (
    <div
      aria-busy="true"
      className={cn(
        'overflow-hidden rounded-xl border border-border bg-surface',
        className,
      )}
    >
      <span className="sr-only">Carregando tabela</span>
      <div className="flex h-10 items-center gap-4 border-b border-border px-4">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, rowIndex) => (
        <div
          key={rowIndex}
          className="flex h-12 items-center gap-4 border-b border-border px-4 last:border-b-0"
        >
          {Array.from({ length: columns }, (_, colIndex) => (
            <Skeleton key={colIndex} className="h-3.5 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Fixed-height chart shell (Recharts is loaded dynamically). */
export function ChartSkeleton({ className }: SkeletonBlockProps) {
  return (
    <div
      aria-busy="true"
      className={cn(
        'flex h-72 flex-col justify-end gap-2 rounded-xl border border-border bg-surface p-4',
        className,
      )}
    >
      <span className="sr-only">Carregando gráfico</span>
      <div className="flex flex-1 items-end gap-2">
        {[40, 65, 52, 78, 60, 88, 72].map((height, index) => (
          <Skeleton
            key={index}
            className="flex-1 rounded-t-md"
            style={{ height: `${height}%` }}
          />
        ))}
      </div>
    </div>
  );
}
