'use client';

import * as React from 'react';
import Link from 'next/link';
import { CircleHelp } from 'lucide-react';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  getGlossaryEntry,
  type GlossaryTermKey,
} from '@/lib/domain/glossary';
import { cn } from '@/lib/utils';

export interface GlossaryHelpProps {
  /** Key from `src/lib/domain/glossary.ts`. */
  termKey: GlossaryTermKey;
  /** Optional custom accessible label; defaults to `Ajuda sobre <term>`. */
  ariaLabel?: string;
  /** Optional custom popover placement. */
  side?: React.ComponentProps<typeof PopoverContent>['side'];
  align?: React.ComponentProps<typeof PopoverContent>['align'];
  /** Optional link to the `/ajuda` glossary page (default true). */
  showGuideLink?: boolean;
  className?: string;
  contentClassName?: string;
}

/**
 * Accessible circular `?` help trigger that works reliably via click/tap
 * on both desktop and mobile (and keyboard Enter/Space/Escape via Radix Popover).
 */
export function GlossaryHelp({
  termKey,
  ariaLabel,
  side = 'top',
  align = 'center',
  showGuideLink = true,
  className,
  contentClassName,
}: GlossaryHelpProps) {
  const entry = getGlossaryEntry(termKey);
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={`glossary-help-${termKey}`}
          aria-label={ariaLabel ?? `Explicação sobre ${entry.term}`}
          onClick={(event) => {
            // Avoid accidentally triggering parent clickable rows or labels
            event.stopPropagation();
          }}
          className={cn(
            'inline-flex size-5 shrink-0 align-middle items-center justify-center rounded-full border border-border/70 bg-surface-muted/60 text-muted-foreground transition-colors outline-none hover:border-primary/50 hover:bg-primary/10 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
            className,
          )}
        >
          <CircleHelp aria-hidden="true" className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={align}
        className={cn('w-80 max-w-[calc(100vw-2rem)] space-y-2', contentClassName)}
        onClick={(event) => event.stopPropagation()}
        onEscapeKeyDown={() => setOpen(false)}
      >
        <p className="text-sm font-semibold text-foreground">{entry.term}</p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {entry.shortDescription}
        </p>
        {entry.example ? (
          <p className="rounded-md bg-surface-muted/60 px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
            {entry.example}
          </p>
        ) : null}
        {showGuideLink ? (
          <div className="pt-1">
            <Link
              href={`/ajuda#glossario-${termKey}`}
              className="text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              Ver no Tutorial e Glossário →
            </Link>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
