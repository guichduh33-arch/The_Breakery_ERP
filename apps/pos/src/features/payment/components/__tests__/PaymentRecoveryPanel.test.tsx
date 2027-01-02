/// <reference types="@testing-library/jest-dom" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PaymentAttempt } from '@/stores/paymentAttempt';
import { useCartStore } from '@/stores/cartStore';
import { usePaymentStore } from '@/stores/paymentStore';
import { PaymentRecoveryPanel } from '../PaymentRecoveryPanel';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabaseUrl: 'http://stub.local', supabase: { rpc } }));
vi.mock('@/lib/accessToken', () => ({ getAccessToken: () => Promise.resolve('token') }));

const outbox = vi.hoisted(() => ({ pending: [] as { id: string }[], setAside: [] as { intent: { id: string } }[] }));
vi.mock('@/features/lan/offlineOutbox', () => ({
  getPendingIntents: () => Promise.resolve(outbox.pending), getQuarantinedIntents: () => Promise.resolve(outbox.setAside),
}));

const cart = { items: [{ id: 'l1', product_id: 'p1', name: 'Cake', unit_price: 25_000, quantity: 1, modifiers: [] }], order_type: 'take_out' as const };
const attempt: PaymentAttempt = {
  version: 1, state: 'unknown', reconciliationRequired: true, cart, tenders: [{ method: 'card', amount: 25_000 }], customer: null,
  offline: false, taxRate: 0.1, taxInclusive: true,
  context: { idempotencyKey: 'key-1', appendUuid: 'append-1', sessionId: 's1', userId: 'another-cashier', pickedUpOrderId: null,
    orderOrigin: null, lockedItemIds: [], printedItemIds: [], appliedPromotions: [] },
};

async function check(): Promise<void> {
  render(<PaymentRecoveryPanel />);
  fireEvent.click(screen.getByTestId('payment-recovery-check'));
  for (const digit of '123456') fireEvent.click(await screen.findByRole('button', { name: digit }));
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ verified_user_id: 'm1', authorization_id: 'nonce' }))));
  useCartStore.setState({ cart: { items: [], order_type: 'take_out' }, pickedUpOrderId: null, lockedItemIds: [], printedItemIds: [] });
  usePaymentStore.getState().beginAttempt(attempt);
  usePaymentStore.getState().settleAttempt('unknown', true);
});
afterEach(() => { cleanup(); rpc.mockReset(); vi.unstubAllGlobals(); usePaymentStore.getState().reset(); outbox.pending = []; outbox.setAside = []; });

describe('PaymentRecoveryPanel', () => {
  it('not recorded: brings the ticket back with a new payment key', async () => {
    rpc.mockResolvedValue({ data: { status: 'not_recorded' }, error: null });
    await check();
    fireEvent.click(await screen.findByRole('button', { name: 'Return to payment' }));
    expect(rpc).toHaveBeenCalledWith('reconcile_payment_attempt_v1', { p_authorization_id: 'nonce', p_idempotency_key: 'key-1', p_client_uuid: 'append-1' });
    expect(usePaymentStore.getState().attempt).toBeNull();
    expect(usePaymentStore.getState().idempotencyKey).not.toBe('key-1');
    expect(useCartStore.getState().cart.items).toHaveLength(1);
  });

  it('recorded: closes the ticket, never offers to pay again', async () => {
    useCartStore.setState({ cart });
    rpc.mockResolvedValue({ data: { status: 'recorded', order_id: 'o1', order_number: '#12', total: 25_000, amount_paid: 25_000 }, error: null });
    await check();
    expect(await screen.findByText(/#12 is recorded. Do not charge/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to payment' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close this ticket' }));
    expect(useCartStore.getState().cart.items).toHaveLength(0);
    expect(usePaymentStore.getState().attempt).toBeNull();
  });

  it.each([
    ['queued', () => { outbox.pending = [{ id: 'key-1' }]; }, /will sync by itself/],
    ['refused by the ERP', () => { outbox.setAside = [{ intent: { id: 'key-1' } }]; }, /A manager must review it/],
  ] as const)('an offline sale %s is never offered for payment again, even without network', async (_, hold, message) => {
    hold();
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    usePaymentStore.setState({ attempt: { ...attempt, offline: true } });
    await check();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Return to payment' })).not.toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a failed check releases nothing', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    await check();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByTestId('payment-recovery-continue')).not.toBeInTheDocument();
    expect(usePaymentStore.getState().attempt?.reconciliationRequired).toBe(true);
  });
});
