'use client';

import * as React from 'react';

import { Input } from '@/components/ui/input';
import { useZenMode } from '@/hooks/useZenMode';

export interface ZenInputProps extends React.ComponentProps<typeof Input> {
  /**
   * When `true` (default) and Zen Mode is active, the input forces `value=""`,
   * `placeholder="•••••"` and `disabled={true}` so sensitive figures never leak
   * into the DOM or form state.
   */
  sensitive?: boolean;
}

export function ZenInput({
  sensitive = true,
  value,
  placeholder,
  disabled,
  ...props
}: ZenInputProps) {
  const { zenMode } = useZenMode();
  const masked = sensitive && zenMode;

  return (
    <Input
      {...props}
      data-zen-masked={masked ? 'true' : 'false'}
      value={masked ? '' : value}
      placeholder={masked ? '•••••' : placeholder}
      disabled={masked || disabled}
    />
  );
}
