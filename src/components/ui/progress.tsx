'use client';

import * as React from 'react';
import { Progress as ProgressPrimitive } from 'radix-ui';

import { cn } from '@/lib/utils';
import { useZenMode } from '@/hooks/useZenMode';

function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  const { zenMode } = useZenMode();
  const zenValue = zenMode ? 0 : (value ?? 0);

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={zenValue}
      className={cn(
        'relative h-2 w-full overflow-hidden rounded-full bg-muted',
        className,
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="h-full w-full flex-1 rounded-full bg-primary transition-all"
        style={{ transform: `translateX(-${100 - zenValue}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
