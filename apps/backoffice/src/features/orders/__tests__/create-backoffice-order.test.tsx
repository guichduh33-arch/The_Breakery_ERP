import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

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
import { classifyBackofficeOrderError, CreateBackofficeOrderError } from '../hooks/useCreateBackofficeOrder.js';

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  mocks.mutate.mockResolvedValue({ order_number: 'BO22122026001', total: 31500 });
});

function pickCapuccino(): void {
  fireEvent.change(screen.getByLabelText('Product for line 1'), { target: { value: 'p-capu' } });
}

describe('Back-office order entered off-till (ADR-077)', () => {
  it('sends a paid order with its reference and the server price total', async () => {
    const close = vi.fn();
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={close} />);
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
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={vi.fn()} />);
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
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={vi.fn()} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Retry same order' }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledTimes(2));
    expect(mocks.mutate.mock.calls[1]![0].idempotencyKey).toBe(mocks.mutate.mock.calls[0]![0].idempotencyKey);
    expect(mocks.mutate.mock.calls[0]![0].payments).toEqual([{ method: 'cash', amount: 31500 }]);
  });

  it('retains the exact pending attempt after remount and prevents editing or starting another charge', async () => {
    mocks.mutate.mockRejectedValueOnce(new Error('network'));
    const first = render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={vi.fn()} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Reference'), { target: { value: 'TRF-LOST' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    await screen.findByRole('alert');
    const original = mocks.mutate.mock.calls[0]![0];
    expect(screen.getByLabelText('Product for line 1')).toBeDisabled();
    first.unmount();
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Add paid order' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry same order' }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledTimes(2));
    expect(mocks.mutate.mock.calls[1]![0]).toEqual(original);
    await waitFor(() => expect(sessionStorage.length).toBe(0));
  });

  it('allows editing after a definitive first server rejection, with a new key', async () => {
    mocks.mutate.mockRejectedValueOnce(new CreateBackofficeOrderError('payments_total_mismatch', 'bad amount', true));
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={vi.fn()} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Product for line 1')).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledTimes(2));
    expect(mocks.mutate.mock.calls[1]![0].idempotencyKey).not.toBe(mocks.mutate.mock.calls[0]![0].idempotencyKey);
  });

  it('does not dismiss an ongoing submission', async () => {
    let resolve: (result: unknown) => void = () => undefined;
    mocks.mutate.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const close = vi.fn();
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={close} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close (attempt retained)' }));
    expect(close).not.toHaveBeenCalled();
    resolve({ order_number: 'BO-FIXTURE', total: 31500 });
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });

  it('keeps a confirmed recorded order retryable only with its original key if storage removal fails', async () => {
    const removal = vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => { throw new Error('storage'); });
    const close = vi.fn();
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={close} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('BO22122026001 is recorded');
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry same order' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(mocks.mutate.mock.calls[1]![0]).toEqual(mocks.mutate.mock.calls[0]![0]);
    removal.mockRestore();
  });

  it('retains the unresolved key when owner permission is refused on retry', async () => {
    mocks.mutate.mockRejectedValueOnce(new Error('network'));
    mocks.mutate.mockRejectedValueOnce(new CreateBackofficeOrderError('permission_denied', 'permission_denied', true));
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={vi.fn()} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Retry same order' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Only the owner'));
    expect(screen.getByLabelText('Product for line 1')).toBeDisabled();
    expect(sessionStorage.length).toBe(1);
    expect(mocks.mutate.mock.calls[1]![0]).toEqual(mocks.mutate.mock.calls[0]![0]);
  });

  it('does not clear a newer pending order if the original unmounted request resolves late', async () => {
    let resolveFirst: (result: unknown) => void = () => undefined;
    mocks.mutate.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    const firstClose = vi.fn();
    const first = render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={firstClose} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    const firstRequest = mocks.mutate.mock.calls[0]![0];
    first.unmount();

    const secondClose = vi.fn();
    const second = render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={secondClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry same order' }));
    await waitFor(() => expect(secondClose).toHaveBeenCalledOnce());
    expect(mocks.mutate.mock.calls[1]![0]).toEqual(firstRequest);
    second.unmount();

    let resolveNew: (result: unknown) => void = () => undefined;
    mocks.mutate.mockImplementationOnce(() => new Promise((r) => { resolveNew = r; }));
    const thirdClose = vi.fn();
    render(<CreateBackofficeOrderModal ownerId="owner-fixture" open onClose={thirdClose} />);
    pickCapuccino();
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'cash' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add paid order' }));
    const newRequest = mocks.mutate.mock.calls[2]![0];
    expect(newRequest.idempotencyKey).not.toBe(firstRequest.idempotencyKey);
    await act(async () => { resolveFirst({ order_number: 'BO-OLD', total: 31500 }); await Promise.resolve(); });
    expect(firstClose).not.toHaveBeenCalled();
    expect(thirdClose).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem('breakery.bo.pending-order.v1.owner-fixture') ?? 'null')).toEqual(newRequest);
    await act(async () => { resolveNew({ order_number: 'BO-NEW', total: 31500 }); await Promise.resolve(); });
    await waitFor(() => expect(thirdClose).toHaveBeenCalledOnce());
    expect(sessionStorage.length).toBe(0);
  });

  it('classifies the server refusals', () => {
    expect(classifyBackofficeOrderError('permission_denied: super_admin_required')).toBe('permission_denied');
    expect(classifyBackofficeOrderError('payments_total_mismatch (total: 1, payments: 2)')).toBe('payments_total_mismatch');
    expect(classifyBackofficeOrderError('outstanding_requires_customer')).toBe('outstanding_requires_customer');
    expect(classifyBackofficeOrderError('something else')).toBe('unknown');
  });
});
