// ADR-064 — l'écran client ne reçoit que le PRÉNOM du client rattaché et les
// chiffres de fidélité calculés par la caisse ; jamais le nom complet ni le téléphone.
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCartStore } from '@/stores/cartStore';
import { usePaymentStore } from '@/stores/paymentStore';
import { broadcastPaymentComplete, useCartBroadcast, type DisplayLoyalty } from '../hooks/useCartBroadcast';

let posted: unknown[] = [];
class FakeBC {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) { /* noop */ }
  postMessage(m: unknown) { posted.push(m); }
  close() { /* noop */ }
}

const customer = {
  id: 'c1', name: 'Dewi Ayu Lestari', phone: '081234567890', email: 'dewi@example.test',
  customer_type: 'retail', loyalty_points: 12,
};

beforeEach(() => {
  vi.useFakeTimers();
  posted = [];
  vi.stubGlobal('BroadcastChannel', FakeBC);
  usePaymentStore.setState({ attempt: null });
  useCartStore.setState({
    cart: { items: [{ id: 'l1', product_id: 'p1', name: 'Latte', unit_price: 35000, quantity: 1, modifiers: [] }], order_type: 'take_out' },
    attachedCustomer: customer, appliedPromotions: [],
  } as never);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

interface Update { type: string; customer: { name: string; loyalty: DisplayLoyalty | null } | null }

describe('cart_update privacy (ADR-064)', () => {
  it('carries the first name only, never the full name or the phone', () => {
    renderHook(() => useCartBroadcast(0.1, true, { points: 0, to_next: 15000 }));
    const last = posted.at(-1) as Update;
    expect(last.type).toBe('cart_update');
    expect(last.customer).toEqual({ name: 'Dewi', loyalty: { points: 0, to_next: 15000 } });
    const raw = JSON.stringify(posted);
    expect(raw).not.toContain('Lestari');
    expect(raw).not.toContain('081234567890');
    expect(raw).not.toContain('dewi@example.test');
  });

  it('republishes once when the loyalty preview changes, not on identical figures', () => {
    const { rerender } = renderHook(({ l }: { l: DisplayLoyalty | null }) => useCartBroadcast(0.1, true, l),
      { initialProps: { l: { points: 0, to_next: 15000 } } });
    expect(posted).toHaveLength(1);
    rerender({ l: { points: 0, to_next: 15000 } });
    expect(posted).toHaveLength(1);
    rerender({ l: { points: 1, to_next: 35000 } });
    expect(posted).toHaveLength(2);
    expect((posted.at(-1) as Update).customer?.loyalty).toEqual({ points: 1, to_next: 35000 });
  });

  it('carries the loyalty programme rules for the join invitation', () => {
    renderHook(() => useCartBroadcast(0.1, true, null));
    expect((posted.at(-1) as { program: unknown }).program)
      .toEqual({ trancheAmount: 50000, pointsPerVoucher: 10, voucherValue: 30000 });
  });

  it('sends a null customer for an anonymous cart', () => {
    useCartStore.setState({ attachedCustomer: null });
    renderHook(() => useCartBroadcast(0.1, true, null));
    expect((posted.at(-1) as Update).customer).toBeNull();
  });

  it('payment_complete keeps the first name only', () => {
    broadcastPaymentComplete({
      total: 35000, change: 0, method: 'cash', tax_amount: 3182, tax_inclusive: true,
      customer_name: 'Dewi Ayu Lestari', points_earned: null, loyalty_balance_after: null,
    });
    expect((posted.at(-1) as { customer_name: string }).customer_name).toBe('Dewi');
  });
});
