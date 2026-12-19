// ADR-076 — extras ajoutés depuis la caisse à une ligne déjà envoyée.
//
// Ce que ces tests protègent :
//   - le bouton « + Extra » ne s'offre que sur une ligne envoyée, enregistrée,
//     ni annulée, ni offerte, ni remisée, ni combo (miroir de la RPC) ;
//   - l'envoi passe la session ouverte du caissier et jamais de prix ;
//   - la caisse relit l'état serveur de la commande avant d'imprimer ;
//   - la cuisine reçoit un ticket additionnel « + EXTRA » sous sa propre clé ;
//   - un refus serveur remonte, et rien n'est imprimé.
/// <reference types="@testing-library/jest-dom" />
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { CartItem, TabletCart } from '@breakery/domain';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), print: vi.fn(), snapshot: vi.fn() }));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  Toaster: () => null,
}));
vi.mock('@/features/combos/hooks/useComboConfig', () => ({
  useComboConfig: () => ({ data: undefined }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: mocks.rpc },
  supabaseUrl: 'http://localhost:54321',
}));
vi.mock('@/features/tablet/hooks/printTabletTickets', () => ({ printTabletTickets: mocks.print }));
vi.mock('@/features/inbox/hooks/fetchOrderSnapshot', () => ({ fetchOrderSnapshot: mocks.snapshot }));
vi.mock('@/features/lan/offlineMode', () => ({ isOfflineMode: () => false }));

import { CartLineRow } from '../CartLineRow';
import { canAddCounterExtra, useAddCounterExtras } from '../hooks/useAddCounterExtras';
import { useCartStore } from '@/stores/cartStore';
import { useShiftStore } from '@/stores/shiftStore';

const cheese = { group_name: 'Extra', option_label: 'Cheese', price_adjustment: 5000 };
const sent: CartItem = {
  id: 'line-1', server_id: 'oi-1', product_id: 'p1', name: 'Croque', unit_price: 30000, quantity: 2, modifiers: [],
};

function rpcResult(data: unknown, error: unknown = null) {
  return { abortSignal: () => Promise.resolve({ data, error }) };
}

function renderRow(item: CartItem, locked: boolean, onAddExtra = vi.fn()) {
  render(<CartLineRow item={item} locked={locked} onChangeQty={vi.fn()} onRemove={vi.fn()} onAddExtra={onAddExtra} />);
  return onAddExtra;
}

describe('bouton + Extra sur une ligne de caisse', () => {
  it('s’offre sur une ligne envoyée et ouvre le sélecteur', () => {
    const onAddExtra = renderRow(sent, true);
    fireEvent.click(screen.getByRole('button', { name: 'Add extra to Croque' }));
    expect(onAddExtra).toHaveBeenCalledWith(sent);
  });

  it('absent d’une ligne pas encore envoyée', () => {
    renderRow(sent, false);
    expect(screen.queryByRole('button', { name: /Add extra/ })).not.toBeInTheDocument();
  });

  it('éligibilité : miroir des refus serveur', () => {
    expect(canAddCounterExtra(sent, true)).toBe(true);
    expect(canAddCounterExtra(sent, false)).toBe(false);
    const { server_id: _unsaved, ...unsaved } = sent;
    expect(canAddCounterExtra(unsaved, true)).toBe(false);
    expect(canAddCounterExtra({ ...sent, is_cancelled: true }, true)).toBe(false);
    expect(canAddCounterExtra({ ...sent, is_promo_gift: true }, true)).toBe(false);
    expect(canAddCounterExtra({ ...sent, product_type: 'combo' }, true)).toBe(false);
    expect(canAddCounterExtra({ ...sent, discount: { type: 'fixed_amount', value: 1000, amount: 1000, reason: 'x' } }, true))
      .toBe(false);
  });
});

describe('useAddCounterExtras', () => {
  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(() => useAddCounterExtras(), { wrapper }).result;
  }

  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.print.mockReset();
    mocks.snapshot.mockReset();
    mocks.print.mockResolvedValue(true);
    mocks.snapshot.mockResolvedValue({
      order_id: 'order-1', order_number: '#P0042', order_type: 'take_out', created_via: 'pos',
      customerId: null, tableNumber: null, notes: null,
      items: [{ id: 'oi-1', client_line_id: 'line-1', product_id: 'p1', name_snapshot: 'Croque', unit_price: 30000,
        quantity: 2, line_total: 70000, modifiers: [cheese], is_locked: true, kitchen_status: 'pending' }],
    });
    useCartStore.setState({
      cart: { ...useCartStore.getState().cart, items: [sent], order_type: 'take_out' },
      lockedItemIds: ['line-1'], printedItemIds: ['line-1'],
      pickedUpOrderId: 'order-1', orderNumber: '#P0042', offlineOrder: null,
    });
    useShiftStore.setState({ current: { id: 'session-1' } } as never);
  });

  it('envoie avec la session, relit la commande puis imprime + EXTRA', async () => {
    mocks.rpc.mockReturnValue(rpcResult({ order_id: 'order-1' }));
    const result = await setup().current.mutateAsync({ item: sent, modifiers: [cheese], idempotencyKey: 'key-1' });

    expect(mocks.rpc).toHaveBeenCalledWith('add_order_item_extras_v2', {
      p_idempotency_key: 'key-1',
      p_order_id: 'order-1',
      p_extras: [{ order_item_id: 'oi-1', modifiers: [{ group_name: 'Extra', option_label: 'Cheese' }] }],
      p_session_id: 'session-1',
    });
    expect(mocks.snapshot).toHaveBeenCalledWith('order-1');
    expect(useCartStore.getState().cart.items[0]).toMatchObject({ id: 'line-1', modifiers: [cheese] });

    const [, ticket, key, orderNumber, , additional] = mocks.print.mock.calls[0] as
      [unknown, TabletCart, string, string, string, boolean];
    expect(key).toBe('counter-extras:key-1');
    expect(orderNumber).toBe('#P0042');
    expect(additional).toBe(true);
    expect(ticket.items[0]).toMatchObject({ name: '+ EXTRA Croque', quantity: 2, product_id: 'p1' });
    expect(result).toEqual({ printed: true });
  });

  it('refus serveur : l’erreur remonte et rien n’est imprimé', async () => {
    mocks.rpc.mockReturnValue(rpcResult(null, { code: 'P0002', message: 'Order not found or not appendable' }));
    await expect(setup().current.mutateAsync({ item: sent, modifiers: [cheese], idempotencyKey: 'key-2' }))
      .rejects.toThrow('Order not found or not appendable');
    expect(mocks.snapshot).not.toHaveBeenCalled();
    expect(mocks.print).not.toHaveBeenCalled();
  });

  it('commande non enregistrée : rien n’est envoyé', async () => {
    useCartStore.setState({ pickedUpOrderId: null });
    await expect(setup().current.mutateAsync({ item: sent, modifiers: [cheese], idempotencyKey: 'key-3' }))
      .rejects.toThrow('This order is not saved yet');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
