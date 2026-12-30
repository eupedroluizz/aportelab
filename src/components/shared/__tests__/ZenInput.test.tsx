import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ZenInput } from '@/components/shared/ZenInput';
import { ZenModeProvider } from '@/hooks/useZenMode';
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

describe('ZenInput — Zen Mode input protection', () => {
  it('forces empty value, mask placeholder, and disabled when sensitive and Zen Mode is active', () => {
    setStoredZenMode(true);

    const { getByTestId } = render(
      <ZenModeProvider>
        <ZenInput
          data-testid="zen-input"
          sensitive
          value="12500.00"
          placeholder="Ex.: 1000,00"
          onChange={() => {}}
        />
      </ZenModeProvider>,
    );

    const input = getByTestId('zen-input') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('•••••');
    expect(input.disabled).toBe(true);
    expect(input.getAttribute('data-zen-masked')).toBe('true');
  });

  it('preserves value, placeholder, and enabled state when Zen Mode is inactive', () => {
    setStoredZenMode(false);

    const { getByTestId } = render(
      <ZenModeProvider>
        <ZenInput
          data-testid="zen-input"
          sensitive
          value="12500.00"
          placeholder="Ex.: 1000,00"
          onChange={() => {}}
        />
      </ZenModeProvider>,
    );

    const input = getByTestId('zen-input') as HTMLInputElement;
    expect(input.value).toBe('12500.00');
    expect(input.placeholder).toBe('Ex.: 1000,00');
    expect(input.disabled).toBe(false);
    expect(input.getAttribute('data-zen-masked')).toBe('false');
  });

  it('does not mask when sensitive is false even if Zen Mode is active', () => {
    setStoredZenMode(true);

    const { getByTestId } = render(
      <ZenModeProvider>
        <ZenInput
          data-testid="zen-input"
          sensitive={false}
          value="PETR4"
          placeholder="Ticker"
          onChange={() => {}}
        />
      </ZenModeProvider>,
    );

    const input = getByTestId('zen-input') as HTMLInputElement;
    expect(input.value).toBe('PETR4');
    expect(input.placeholder).toBe('Ticker');
    expect(input.disabled).toBe(false);
    expect(input.getAttribute('data-zen-masked')).toBe('false');
  });
});
