import * as React from 'react';
import {
  ArrowUp,
  Check,
  CircleDot,
  Equal,
  HelpCircle,
  type LucideIcon,
} from 'lucide-react';

import type { ValuationStatus } from '@/lib/finance/contracts';
import { cn } from '@/lib/utils';

interface StatusConfig {
  label: string;
  icon: LucideIcon;
  className: string;
}

/**
 * Compliance CVM Res. 19/20 copy. Never uses words that suggest a
 * recommendation. Colourblind-safe: colour + distinct icon + text.
 */
export const STATUS_BADGE_CONFIG: Record<ValuationStatus, StatusConfig> = {
  BELOW_CEILING: {
    label: 'Abaixo do seu teto',
    icon: Check,
    className: 'border-positive/30 bg-positive-bg text-positive',
  },
  NEAR_CEILING: {
    label: 'Próximo do seu teto (±5%)',
    icon: Equal,
    className: 'border-warning/30 bg-warning-bg text-warning',
  },
  ABOVE_CEILING: {
    label: 'Acima do seu teto',
    icon: ArrowUp,
    className: 'border-negative/30 bg-negative-bg text-negative',
  },
  DCA_NEUTRAL: {
    label: 'Modo DCA / Sem teto',
    icon: CircleDot,
    className: 'border-neutral/30 bg-neutral-bg text-neutral',
  },
  INSUFFICIENT_DATA: {
    label: 'Dados insuficientes',
    icon: HelpCircle,
    className: 'border-border bg-muted text-muted-foreground',
  },
};

export interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: ValuationStatus;
  showIcon?: boolean;
}

export function StatusBadge({
  status,
  showIcon = true,
  className,
  ...props
}: StatusBadgeProps) {
  const config = STATUS_BADGE_CONFIG[status];
  const Icon = config.icon;

  return (
    <span
      data-testid={`status-badge-${status}`}
      data-status={status}
      className={cn(
        'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums',
        config.className,
        className,
      )}
      {...props}
    >
      {showIcon ? <Icon aria-hidden="true" className="size-3.5 shrink-0" /> : null}
      <span>{config.label}</span>
    </span>
  );
}
