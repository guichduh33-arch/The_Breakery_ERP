// ADR-074 — extras ajoutés depuis la tablette à des articles déjà envoyés.
//
// Ce que ces tests protègent :
//   - un envoi « extras seuls » n'appelle pas la création (qui exige un
//     article) et vise la commande complétée ;
//   - le prix n'est jamais envoyé : le serveur le relit ;
//   - la cuisine reçoit un ticket additionnel « + EXTRA », sous une clé
//     d'impression distincte de celle des articles ;
//   - articles ajoutés puis extras refusés net : l'envoi n'échoue pas (sinon
//     la reprise renverrait les articles) ; issue réseau : l'erreur remonte.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { TabletCart, TabletExtraAdd } from '@breakery/domain';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), print: vi.fn() }));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: mocks.rpc,
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          abortSignal: vi.fn(() => ({
            single: vi.fn().mockResolvedValue({ data: { order_number: '#0042' }, error: null }),
          })),
        })),
      })),
    })),
  },
  supabaseUrl: 'http://localhost:54321',
}));
vi.mock('../hooks/printTabletTickets', () => ({ printTabletTickets: mocks.print }));
vi.mock('@/features/lan/offlineMode', () => ({ isOfflineMode: () => false }));

import { useCreateTabletOrder } from '../hooks/useCreateTabletOrder';

function rpcResult(data: unknown, error: unknown = null) {
  return { abortSignal: () => Promise.resolve({ data, error }) };
}

const cheese = { group_name: 'Extra', option_label: 'Cheese', price_adjustment: 5000 };
const extra: TabletExtraAdd = {
  order_item_id: 'oi-1', product_id: 'p1', name: 'Sandwich', quantity: 2, modifiers: [cheese, cheese],
};
const newItem = { id: 'l1', product_id: 'p2', name: 'Latte', unit_price: 30000, quantity: 1, modifiers: [] };

function cartWith(items: TabletCart['items']): TabletCart {
  return { items, tableNumber: '4', orderType: 'dine_in', notes: null, extras: [extra] };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useCreateTabletOrder(), { wrapper }).result;
}

const args = (cart: TabletCart) => ({ cart, waiterId: 'w1', clientUuid: 'uuid-1', appendToOrderId: 'order-1' });

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.print.mockReset();
  mocks.print.mockResolvedValue(true);
});

describe('extras sur articles déjà envoyés', () => {
  it('extras seuls : pas de création, extras sur la commande visée, ticket + EXTRA', async () => {
    mocks.rpc.mockReturnValue(rpcResult({ order_id: 'order-1' }));
    const result = await setup().current.mutateAsync(args(cartWith([])));

    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('add_order_item_extras_v2', {
      p_idempotency_key: 'uuid-1',
      p_order_id: 'order-1',
      p_extras: [{ order_item_id: 'oi-1', modifiers: [
        { group_name: 'Extra', option_label: 'Cheese' },
        { group_name: 'Extra', option_label: 'Cheese' },
      ] }],
    });
    expect(mocks.print).toHaveBeenCalledTimes(1);
    const [, ticketCart, key, orderNumber, , additional] = mocks.print.mock.calls[0] as [unknown, TabletCart, string, string, string, boolean];
    expect(key).toBe('uuid-1:extras');
    expect(orderNumber).toBe('#0042');
    expect(additional).toBe(true);
    expect(ticketCart.items[0]).toMatchObject({ name: '+ EXTRA Sandwich', quantity: 2, product_id: 'p1' });
    expect(result).toMatchObject({ orderId: 'order-1', printingConfirmed: true });
  });

  it('articles puis extras, dans cet ordre', async () => {
    mocks.rpc.mockImplementation((name: string) =>
      rpcResult(name === 'create_tablet_order_v12' ? 'order-1' : { order_id: 'order-1' }));
    await setup().current.mutateAsync(args(cartWith([newItem])));
    expect(mocks.rpc.mock.calls.map((call): unknown => call[0])).toEqual(['create_tablet_order_v12', 'add_order_item_extras_v2']);
    expect(mocks.print).toHaveBeenCalledTimes(2);
  });

  it('articles ajoutés, extras refusés net : envoi réussi, refus signalé', async () => {
    mocks.rpc.mockImplementation((name: string) => name === 'create_tablet_order_v12'
      ? rpcResult('order-1')
      : rpcResult(null, { code: '23514', message: 'extra_option_not_addable' }));
    const result = await setup().current.mutateAsync(args(cartWith([newItem])));
    expect(result.extrasError).toBe('extra_option_not_addable');
    expect(result.orderId).toBe('order-1');
    expect(mocks.print).toHaveBeenCalledTimes(1);
  });

  it('extras seuls refusés : l’envoi échoue (rien n’est parti)', async () => {
    mocks.rpc.mockReturnValue(rpcResult(null, { code: '23514', message: 'extra_option_not_addable' }));
    await expect(setup().current.mutateAsync(args(cartWith([])))).rejects.toThrow('extra_option_not_addable');
    expect(mocks.print).not.toHaveBeenCalled();
  });

  it('issue réseau inconnue après les articles : l’erreur remonte pour une reprise sûre', async () => {
    mocks.rpc.mockImplementation((name: string) => name === 'create_tablet_order_v12'
      ? rpcResult('order-1')
      : rpcResult(null, { message: 'Failed to fetch' }));
    await expect(setup().current.mutateAsync(args(cartWith([newItem])))).rejects.toThrow('Failed to fetch');
  });
});
