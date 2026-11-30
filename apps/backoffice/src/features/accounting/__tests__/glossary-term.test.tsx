// apps/backoffice/src/features/accounting/__tests__/glossary-term.test.tsx
//
// Lot F3 — l'info-bulle de glossaire (WCAG 1.4.13) : atteignable au clavier,
// congédiable par Échap, persistante au survol, absente du nom d'un en-tête
// de colonne tant qu'elle est fermée.
//
// `@testing-library/user-event` n'est pas une dépendance du back-office :
// le focus clavier se simule par `focus()` réel (qui déclenche `onFocus`).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GlossaryTerm } from '@/features/accounting/components/GlossaryTerm.js';
import { GLOSSARY } from '@/features/accounting/utils/glossary.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('GlossaryTerm', () => {
  it('gives every term one sentence and one example', () => {
    for (const entry of Object.values(GLOSSARY)) {
      expect(entry.definition.length).toBeGreaterThan(10);
      expect(entry.example.length).toBeGreaterThan(10);
    }
  });

  it('keeps a column header name short while closed', () => {
    render(
      <table>
        <thead>
          <tr>
            <th scope="col"><GlossaryTerm term="debit" /></th>
          </tr>
        </thead>
      </table>,
    );
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
    expect(screen.getByRole('columnheader')).not.toHaveTextContent(GLOSSARY.debit.definition);
  });

  it('opens on keyboard focus, is described, and closes on Escape', () => {
    render(<GlossaryTerm term="cogs" />);
    const button = screen.getByRole('button', { name: 'What is “COGS”?' });
    act(() => button.focus());
    expect(button).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Example:');
    expect(button).toHaveAccessibleDescription(new RegExp(GLOSSARY.cogs.definition.slice(0, 20)));
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('stays open after a mouse click (focus then click does not toggle it shut)', () => {
    render(<GlossaryTerm term="credit" />);
    const button = screen.getByRole('button', { name: 'What is “Credit”?' });
    act(() => button.focus());
    fireEvent.click(button);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  it('lets the pointer move from the term onto the bubble, and Escape closes a hover', () => {
    vi.useFakeTimers();
    const { getByTestId } = render(<GlossaryTerm term="cogs" data-testid="term" />);
    fireEvent.mouseEnter(getByTestId('term'));
    const bubble = screen.getByRole('tooltip');
    fireEvent.mouseLeave(getByTestId('term'));
    fireEvent.mouseEnter(bubble);
    act(() => { vi.advanceTimersByTime(500); });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('closes after the pointer leaves for good', () => {
    vi.useFakeTimers();
    const { getByTestId } = render(<GlossaryTerm term="cogs" data-testid="term" />);
    fireEvent.mouseEnter(getByTestId('term'));
    fireEvent.mouseLeave(getByTestId('term'));
    act(() => { vi.advanceTimersByTime(500); });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('renders the given children in place of the term', () => {
    render(<GlossaryTerm term="credit"><span>CREDIT</span></GlossaryTerm>);
    expect(screen.getByText('CREDIT')).toBeInTheDocument();
  });
});
