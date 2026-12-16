// apps/backoffice/src/features/btob/__tests__/b2b-order-payments-card.test.tsx
//
// Revue 2026-12-16 M9 : sur la fiche commande, un règlement annulé reste listé,
// barré et marqué « Voided », à côté des règlements en vigueur.

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { B2bOrderPaymentsCard } from '../components/B2bOrderPaymentsCard.js';

vi.mock('../hooks/useB2bOrderDetail.js', () => ({
  useB2bOrderPayments: () => ({
    data: [
      { allocationId: 'voided-p9', amount: 70000, kind: 'payment', number: 'PAY-0009', date: '2026-11-05T03:00:00Z', method: 'cash', voided: true },
      { allocationId: 'al1', amount: 50000, kind: 'payment', number: 'PAY-0010', date: '2026-11-06T03:00:00Z', method: 'cash', voided: false },
    ],
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));

describe('B2bOrderPaymentsCard', () => {
  it('shows a voided payment struck through and marked Voided', () => {
    render(<B2bOrderPaymentsCard orderId="o1" />);
    const voided = screen.getByTestId('b2b-order-payment-voided-p9');
    expect(within(voided).getByText('Voided')).toBeInTheDocument();
    expect(within(voided).getByText('PAY-0009')).toHaveClass('line-through');
    const active = screen.getByTestId('b2b-order-payment-al1');
    expect(within(active).queryByText('Voided')).not.toBeInTheDocument();
    expect(within(active).getByText('PAY-0010')).not.toHaveClass('line-through');
  });
});
