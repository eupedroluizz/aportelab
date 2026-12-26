import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MoneyValue } from '@/components/shared/MoneyValue';
import { ZenModeProvider, useZenMode } from '@/hooks/useZenMode';
import { LOCAL_STORAGE_KEYS } from '@/lib/domain/constants';

function setStoredZenMode(enabled: boolean) {
  window.localStorage.setItem(LOCAL_STORAGE_KEYS.ZEN_MODE, String(enabled));
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-zen-mode');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-zen-mode');
});

describe('MoneyValue — Zen Mode anti-leakage', () => {
  it('removes the real currency text from the DOM when Zen Mode is active', () => {
    setStoredZenMode(true);

    const { container } = render(
      <ZenModeProvider>
        <MoneyValue value="1234.56" />
      </ZenModeProvider>,
    );

    const element = container.querySelector('[data-money-value]');
    expect(element).not.toBeNull();
    expect(element?.getAttribute('data-zen-masked')).toBe('true');
    expect(container.textContent).toContain('R$ •••••');
    expect(container.textContent).not.toContain('1.234');
    expect(container.textContent).not.toContain('1234');
    expect(container.textContent).not.toContain('56');
    expect(container.innerHTML).not.toContain('1234');
  });

  it('removes owned quantities from the DOM when Zen Mode is active', () => {
    setStoredZenMode(true);

    const { container } = render(
      <ZenModeProvider>
        <MoneyValue value="150" kind="quantity" />
      </ZenModeProvider>,
    );

    expect(container.textContent).toContain('••••');
    expect(container.textContent).not.toContain('150');
    expect(container.innerHTML).not.toContain('150');
  });

  it('never masks public market data when sensitive is false', () => {
    setStoredZenMode(true);

    const { container } = render(
      <ZenModeProvider>
        <MoneyValue value="12.80" sensitive={false} />
      </ZenModeProvider>,
    );

    expect(container.textContent).toContain('12,80');
    expect(container.textContent).not.toContain('•');
    expect(
      container.querySelector('[data-money-value]')?.getAttribute('data-zen-masked'),
    ).toBe('false');
  });

  it('masks sensitive percentages with a stable placeholder', () => {
    setStoredZenMode(true);

    const { container } = render(
      <ZenModeProvider>
        <MoneyValue value="42.5" kind="percent" />
      </ZenModeProvider>,
    );

    expect(container.textContent).toContain('•••%');
    expect(container.textContent).not.toContain('42,5');
  });

  it('renders real values when Zen Mode is off', () => {
    setStoredZenMode(false);

    const { container } = render(
      <ZenModeProvider>
        <MoneyValue value="1234.56" />
      </ZenModeProvider>,
    );

    expect(container.textContent).toContain('1.234,56');
    expect(container.textContent).not.toContain('•');
  });

  it('toggles masking without a remount', () => {
    setStoredZenMode(false);

    function Harness() {
      const { zenMode, toggleZenMode } = useZenMode();
      return (
        <div>
          <button type="button" onClick={toggleZenMode}>
            {zenMode ? 'ligado' : 'desligado'}
          </button>
          <MoneyValue value="987.65" />
        </div>
      );
    }

    const { container } = render(
      <ZenModeProvider>
        <Harness />
      </ZenModeProvider>,
    );

    expect(container.textContent).toContain('987,65');

    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByRole('button').textContent).toBe('ligado');
    expect(container.textContent).toContain('R$ •••••');
    expect(container.textContent).not.toContain('987,65');
  });

  it('renders the placeholder for missing values', () => {
    setStoredZenMode(false);

    const { container } = render(
      <ZenModeProvider>
        <MoneyValue value={null} placeholder="—" />
      </ZenModeProvider>,
    );

    expect(container.textContent).toContain('—');
  });
});
