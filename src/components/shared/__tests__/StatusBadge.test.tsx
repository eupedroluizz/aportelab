import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  STATUS_BADGE_CONFIG,
  StatusBadge,
} from '@/components/shared/StatusBadge';
import type { ValuationStatus } from '@/lib/finance/contracts';

const STATUSES: ValuationStatus[] = [
  'BELOW_CEILING',
  'NEAR_CEILING',
  'ABOVE_CEILING',
  'DCA_NEUTRAL',
  'INSUFFICIENT_DATA',
];

afterEach(cleanup);

describe('StatusBadge — CVM-compliant, colourblind-safe status', () => {
  it.each(STATUSES)('renders the neutral copy and an icon for %s', (status) => {
    render(<StatusBadge status={status} />);

    const badge = screen.getByTestId(`status-badge-${status}`);
    const expected = STATUS_BADGE_CONFIG[status];

    expect(badge).not.toBeNull();
    expect(badge.getAttribute('data-status')).toBe(status);
    expect(badge.textContent).toContain(expected.label);
    expect(badge.querySelector('svg')).not.toBeNull();
  });

  it('uses the exact compliance labels for all five statuses', () => {
    const expectedLabels: Record<ValuationStatus, string> = {
      BELOW_CEILING: 'Abaixo do seu teto',
      NEAR_CEILING: 'Próximo do seu teto (±5%)',
      ABOVE_CEILING: 'Acima do seu teto',
      DCA_NEUTRAL: 'Modo DCA / Sem teto',
      INSUFFICIENT_DATA: 'Dados insuficientes',
    };

    for (const status of STATUSES) {
      const { container, unmount } = render(<StatusBadge status={status} />);
      expect(container.textContent).toContain(expectedLabels[status]);
      unmount();
    }
  });

});
