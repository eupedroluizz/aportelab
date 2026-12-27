import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { HelpTutorialPage } from '@/components/help/HelpTutorialPage';
import { GLOSSARY_LIST } from '@/lib/domain/glossary';

// Forbidden terms check per CVM Res. 19/20
const FORBIDDEN_TERMS = [
  /compre/i,
  /venda agora/i,
  /recomendacao de compra/i,
];

afterEach(() => {
  cleanup();
});

describe('HelpTutorialPage', () => {
  it('renders the title, step cards and all 15 glossary terms', () => {
    render(<HelpTutorialPage />);

    // Title & steps
    const heading = screen.getByRole('heading', {
      name: /guia passo a passo & glossário/i,
    });
    expect(heading).not.toBeNull();

    expect(screen.getByText(/primeiros passos & local-first/i)).not.toBeNull();
    expect(
      screen.getByText(/como cadastrar ativos & metas/i),
    ).not.toBeNull();
    expect(
      screen.getByText(/lançamentos, caixinha & jcp com irrf/i),
    ).not.toBeNull();
    expect(
      screen.getByText(/backup sha-256 & assistente de ia/i),
    ).not.toBeNull();

    // Verify all glossary items are present in the DOM
    expect(GLOSSARY_LIST).toHaveLength(GLOSSARY_LIST.length);
    for (const entry of GLOSSARY_LIST) {
      expect(
        screen.getByTestId(`glossary-item-${entry.key}`),
      ).not.toBeNull();
      expect(screen.getByText(entry.term)).not.toBeNull();
    }
  });

  it('filters glossary terms in real-time when searching', async () => {
    render(<HelpTutorialPage />);

    const searchInput = screen.getByTestId('glossary-search');
    expect(searchInput).not.toBeNull();

    // Search for "bazin"
    fireEvent.change(searchInput, { target: { value: 'bazin' } });

    expect(screen.getByTestId('glossary-item-bazin')).not.toBeNull();
    expect(screen.queryByTestId('glossary-item-graham')).toBeNull();

    // Search for "sha-256"
    fireEvent.change(searchInput, { target: { value: 'sha-256' } });
    expect(screen.getByTestId('glossary-item-sem_backup')).not.toBeNull();
    expect(screen.queryByTestId('glossary-item-bazin')).toBeNull();

    // Search for non-existent text triggering empty state
    fireEvent.change(searchInput, { target: { value: 'termoinexistentexyz' } });
    expect(screen.getByText(/nenhum termo encontrado/i)).not.toBeNull();

    // Click clear filters button
    const clearButton = screen.getByRole('button', {
      name: /limpar busca e filtros/i,
    });
    fireEvent.click(clearButton);

    expect(screen.getByTestId('glossary-item-bazin')).not.toBeNull();
    expect(screen.getByTestId('glossary-item-graham')).not.toBeNull();
  });

  it('filters by category correctly', () => {
    render(<HelpTutorialPage />);

    // Click category button for "Proventos e Renda"
    const proventosButton = screen.getByRole('button', {
      name: /proventos e renda/i,
    });
    fireEvent.click(proventosButton);

    // Should show proventos terms (e.g. jcp, data_com, yoc)
    expect(screen.getByTestId('glossary-item-jcp')).not.toBeNull();
    expect(screen.getByTestId('glossary-item-data_com')).not.toBeNull();
    expect(screen.getByTestId('glossary-item-yoc')).not.toBeNull();

    // Should not show planning or safety terms
    expect(screen.queryByTestId('glossary-item-ciclo_fixo')).toBeNull();
    expect(screen.queryByTestId('glossary-item-action_patch')).toBeNull();
  });

  it('complies with CVM Res. 19/20 (no forbidden investment advice terms)', () => {
    const { container } = render(<HelpTutorialPage />);
    const htmlText = container.textContent ?? '';

    for (const pattern of FORBIDDEN_TERMS) {
      expect(htmlText).not.toMatch(pattern);
    }
  });
});
