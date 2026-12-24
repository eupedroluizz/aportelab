'use client';

import * as React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ChartErrorBoundaryProps {
  children: React.ReactNode;
  /** Short chart/section name used in the fallback heading. */
  label?: string;
  className?: string;
  fallback?: React.ReactNode;
  onReset?: () => void;
}

interface ChartErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Isolates chart failures so a single Recharts/SVG crash never turns the whole
 * page into a white screen. Renders a compact retry card instead.
 */
export class ChartErrorBoundary extends React.Component<
  ChartErrorBoundaryProps,
  ChartErrorBoundaryState
> {
  constructor(props: ChartErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ChartErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ChartErrorBoundary]', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    if (this.props.fallback) return this.props.fallback;

    return (
      <div
        role="alert"
        data-testid="chart-error-boundary"
        className={cn(
          'flex min-h-56 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-surface p-6 text-center',
          this.props.className,
        )}
      >
        <span className="flex size-10 items-center justify-center rounded-full bg-warning-bg text-warning">
          <AlertTriangle aria-hidden="true" className="size-5" />
        </span>
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">
            Não foi possível carregar {this.props.label ?? 'este gráfico'}
          </p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Os demais dados da página continuam disponíveis. Tente novamente.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={this.handleReset}
        >
          <RotateCcw aria-hidden="true" />
          Tentar novamente
        </Button>
      </div>
    );
  }
}
