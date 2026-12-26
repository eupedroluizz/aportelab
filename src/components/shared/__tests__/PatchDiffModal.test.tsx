import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { PatchDiffModal } from '@/components/shared/PatchDiffModal';
import { ZenModeProvider } from '@/hooks/useZenMode';
import type { PatchDiffReport } from '@/lib/ai/patch-schema';
import { LOCAL_STORAGE_KEYS } from '@/lib/domain/constants';
import { asDecimalString, asTickerSymbol } from '@/lib/domain/types';

beforeAll(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  Object.defineProperty(globalThis, 'ResizeObserver', {
    value: ResizeObserverMock,
    writable: true,
  });

  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }

  Element.prototype.scrollIntoView = () => {};
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
});

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-zen-mode');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-zen-mode');
});

function buildReport(): PatchDiffReport {
  return {
    patchId: 'patch-test-1',
    authorAgent: 'Agente de Teste',
    summary: 'Registra um aporte e atualiza a Caixinha',
    isValid: true,
    validCount: 2,
    rejectedCount: 1,
    operations: [
      {
        index: 0,
        op: 'ADD_ORDER',
        status: 'VALID',
        summary: 'ITSA4: 0 → 2 cotas',
        changes: ['ITSA4: 0 → 2 cotas', 'PM: R$ 0,00 → R$ 12,81'],
        warnings: [],
        affectedTickers: [asTickerSymbol('ITSA4')],
      },
      {
        index: 1,
        op: 'ADD_CASH_ENTRY',
        status: 'VALID',
        summary: 'Caixinha: +R$ 0,38',
        changes: ['Caixinha: +R$ 0,38'],
        warnings: ['Preço marcado como estimado'],
        affectedTickers: [],
      },
      {
        index: 2,
        op: 'DELETE_ORDER',
        status: 'REJECTED',
        summary: 'Excluir ordem inexistente',
        changes: [],
        warnings: [],
        error: 'Ordem não encontrada no histórico',
        affectedTickers: [],
      },
    ],
    warnings: ['Peso total das metas diferente de 100%'],
    metrics: {
      totalEquityBefore: asDecimalString('1000.00'),
      totalEquityAfter: asDecimalString('1012.80'),
      cashBalanceBefore: asDecimalString('10.00'),
      cashBalanceAfter: asDecimalString('10.38'),
      netExternalCashFlowBefore: asDecimalString('500.00'),
      netExternalCashFlowAfter: asDecimalString('526.00'),
      completedChallengeCellsBefore: 1,
      completedChallengeCellsAfter: 2,
    },
    beforeEvaluation: null as unknown as PatchDiffReport['beforeEvaluation'],
    afterEvaluation: null as unknown as PatchDiffReport['afterEvaluation'],
  };
}

function renderModal(onApply = vi.fn()) {
  render(
    <ZenModeProvider>
      <PatchDiffModal
        report={buildReport()}
        open
        onOpenChange={() => {}}
        onApply={onApply}
      />
    </ZenModeProvider>,
  );

  return onApply;
}

describe('PatchDiffModal — human-in-the-loop review', () => {
  it('renders the modal, metric deltas and every operation status', () => {
    renderModal();

    const modal = screen.getByTestId('ai-patch-diff-modal');
    expect(modal).not.toBeNull();
    expect(modal.textContent).toContain('Revisar alterações do agente');
    expect(modal.textContent).toContain('Patrimônio total');
    expect(modal.textContent).toContain('Caixinha');
    expect(modal.textContent).toContain('Aporte líquido externo');
    expect(modal.textContent).toContain('Casas do Desafio concluídas');
    expect(modal.textContent).toContain('Peso total das metas diferente de 100%');
    expect(modal.textContent).toContain('Ordem não encontrada no histórico');
    expect(modal.textContent).toContain('Preço marcado como estimado');
    expect(modal.textContent).toContain('1.000,00');
    expect(modal.textContent).toContain('1.012,80');
  });

  it('selects all valid operations by default and disables rejected ones', () => {
    renderModal();

    const first = screen.getByTestId('ai-patch-op-checkbox-0');
    const second = screen.getByTestId('ai-patch-op-checkbox-1');
    const rejected = screen.getByTestId('ai-patch-op-checkbox-2');

    expect(first.getAttribute('aria-checked')).toBe('true');
    expect(second.getAttribute('aria-checked')).toBe('true');
    expect(rejected.hasAttribute('disabled')).toBe(true);

    const apply = screen.getByTestId('ai-patch-apply-btn');
    expect(apply.textContent).toContain('Aplicar 2 operação(ões)');
  });

  it('applies only the operations the user keeps checked', () => {
    const onApply = renderModal();

    fireEvent.click(screen.getByTestId('ai-patch-op-checkbox-1'));

    expect(
      screen.getByTestId('ai-patch-op-checkbox-1').getAttribute('aria-checked'),
    ).toBe('false');

    const apply = screen.getByTestId('ai-patch-apply-btn');
    expect(apply.textContent).toContain('Aplicar 1 operação(ões)');

    fireEvent.click(apply);

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith([0]);
  });

  it('masks monetary metrics in Zen Mode', () => {
    window.localStorage.setItem(LOCAL_STORAGE_KEYS.ZEN_MODE, 'true');

    render(
      <ZenModeProvider>
        <PatchDiffModal
          report={buildReport()}
          open
          onOpenChange={() => {}}
          onApply={vi.fn()}
        />
      </ZenModeProvider>,
    );

    const modal = screen.getByTestId('ai-patch-diff-modal');
    const masked = modal.querySelectorAll('[data-money-value][data-zen-masked="true"]');

    expect(masked.length).toBeGreaterThan(0);
    expect(modal.textContent).not.toContain('1.000,00');
    expect(modal.textContent).not.toContain('1.012,80');
    expect(modal.textContent).not.toContain('526,00');
    expect(modal.textContent).not.toContain('0,38');
    expect(modal.textContent).toContain('R$ •••••');
  });
});
