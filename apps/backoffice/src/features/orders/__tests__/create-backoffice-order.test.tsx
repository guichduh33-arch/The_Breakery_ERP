import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  mutate: vi.fn<(args: Record<string, unknown>) => Promise<unknown>>(),
}));

vi.mock('../hooks/useBackofficeOrderOptions.js', () => ({
  useBackofficeOrderProducts: () => ({
    data: [{ id: 'p-capu', sku: 'CAP', name: 'Capuccino' }], isLoading: false,
  }),
  useBackofficeOrderCustomers: () => ({
    data: [{ id: 'c-dani', name: 'Dani', phone: null }], isLoading: false,
  }),
  useBackofficeLinePrices: () => ({
    data: new Map([['p-capu', 31500]]), isError: false, refetch: vi.fn(),
  }),
}));
vi.mock('../hooks/useCreateBackofficeOrder.js', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...real, useCreateBackofficeOrder: () => ({ mutateAsync: mocks.mutate, isPending: false }) };
});

import { CreateBackofficeOrderModal } from '../components/CreateBackofficeOrderModal.js';
import { classifyBackofficeOrderError } from '../hooks/useCreateBackofficeOrder.js';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.mutate.mockResolvedValue({ order_number: 'BO22122026001', total: 31500 });
});

function pickCapuccino(): void {
  fireEvent.change(screen.getByLabelText('Product for line 1'), { target: { value: 'p-capu' } });
}

describe('Back-office order entered off-till (ADR-077)', () => {
  it('sends a paid order with its reference and the server price total', async () => {
    const close = vi.fn();
    render(<CreateBackofficeOrderModal open onClose={close} />);
    pickCapuccino();
    expect(screen.getByRole('button', { name: 'Add paid order' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reference'), { target: { value: 'TRF-001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    const args = mocks.mutate.mock.calls[0]![0];
    expect(args.outstanding).toBe(false);
    expect(args.items).toEqual([{ product_id: 'p-capu', quantity: 1 }]);
    expect(args.payments).toEqual([{ method: 'transfer', amount: 31500, reference: 'TRF-001' }]);
  });

  it('needs a customer for an unpaid tab and sends no payment', async () => {
    render(<CreateBackofficeOrderModal open onClose={vi.fn()} />);
    pickCapuccino();
    fireEvent.click(screen.getByLabelText('Unpaid (customer tab)'));
    expect(screen.getByRole('button', { name: 'Add unpaid order' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Customer'), { target: { value: 'c-dani' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add unpaid order' }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledOnce());
    const args = mocks.mutate.mock.calls[0]![0];
    expect(args.outstanding).toBe(true);
    expect(args.customerId).toBe('c-dani');
    expect(args.payments).toEqual([]);
  });

  it('keeps the same key when the same order is sent again after an error', async () => {
    mocks.mutate.mockRejectedValueOnce(new Error('network'));
    render(<CreateBackofficeOrderModal open onClose={vi.fn()} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledTimes(2));
    expect(mocks.mutate.mock.calls[1]![0].idempotencyKey).toBe(mocks.mutate.mock.calls[0]![0].idempotencyKey);
    expect(mocks.mutate.mock.calls[0]![0].payments).toEqual([{ method: 'cash', amount: 31500 }]);
  });

  it('classifies the server refusals', () => {
    expect(classifyBackofficeOrderError('permission_denied: super_admin_required')).toBe('permission_denied');
    expect(classifyBackofficeOrderError('payments_total_mismatch (total: 1, payments: 2)')).toBe('payments_total_mismatch');
    expect(classifyBackofficeOrderError('outstanding_requires_customer')).toBe('outstanding_requires_customer');
    expect(classifyBackofficeOrderError('something else')).toBe('unknown');
  });
});
