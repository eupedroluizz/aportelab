'use client';

import * as React from 'react';
import { CircleHelp } from 'lucide-react';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface EducationalTooltipProps {
  /** Indicator name, e.g. "P/VP" or "Bazin". */
  term: string;
  /** One-sentence, neutral explanation. */
  description: string;
  /** Optional visible trigger content; defaults to an info icon. */
  children?: React.ReactNode;
  side?: React.ComponentProps<typeof PopoverContent>['side'];
  align?: React.ComponentProps<typeof PopoverContent>['align'];
  className?: string;
  contentClassName?: string;
}

/**
 * Accessible educational explanation.
 *
 * Opens on hover for pointer devices and on tap/click for touch devices, so it
 * works the same on desktop and mobile. The trigger is a real button with an
 * explicit accessible name.
 */
export function EducationalTooltip({
  term,
  description,
  children,
  side = 'top',
  align = 'center',
  className,
  contentClassName,
}: EducationalTooltipProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Saiba mais: ${term}`}
          className={cn(
            'inline-flex items-center gap-1 rounded-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
            className,
          )}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setOpen(true);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') setOpen(false);
          }}
        >
          {children ?? (
            <CircleHelp aria-hidden="true" className="size-3.5 shrink-0" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={align}
        className={cn('w-72', contentClassName)}
      >
        <p className="text-sm font-semibold text-foreground">{term}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      </PopoverContent>
    </Popover>
  );
}
