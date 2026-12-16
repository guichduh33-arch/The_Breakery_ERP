// Création B2B (lot D) : après succès, la page affiche commande + facture et un lien vers la fiche.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CreatedB2bOrderNotice } from '../components/CreatedB2bOrderNotice.js';

describe('CreatedB2bOrderNotice', () => {
  it('affiche les numéros, le lien vers la fiche et se ferme', () => {
    const onDismiss = vi.fn();
    render(
      <MemoryRouter>
        <CreatedB2bOrderNotice
          created={{ order_id: 'o-42', order_number: 'B2B-0042', invoice_number: 'INV/2026/00042' }}
          onDismiss={onDismiss}
        />
      </MemoryRouter>,
    );
    const notice = screen.getByTestId('b2b-order-created');
    expect(notice).toHaveTextContent('B2B order B2B-0042 created — invoice INV/2026/00042.');
    expect(screen.getByRole('link', { name: 'Open order' })).toHaveAttribute('href', '/backoffice/b2b/orders/o-42');
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('sans numéro de facture, n’affiche que la commande', () => {
    render(
      <MemoryRouter>
        <CreatedB2bOrderNotice created={{ order_id: 'o-1', order_number: 'B2B-0001', invoice_number: '' }} onDismiss={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('b2b-order-created')).toHaveTextContent('B2B order B2B-0001 created.');
  });
});
