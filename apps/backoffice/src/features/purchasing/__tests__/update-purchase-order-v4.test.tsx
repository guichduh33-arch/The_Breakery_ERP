// ADR-070 — la modification d'un bon passe par `update_purchase_order` (v4) et
// peut porter le taux de PPN ; un bon modifié relit l'état de sa facture.

import type { PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdatePOError, updatePoErrorMessage, useUpdatePurchaseOrder } from '../hooks/useUpdatePurchaseOrder.js';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc } }));
let client: QueryClient;
function wrapper({ children }: PropsWithChildren) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const saved = { po_id: 'po', po_number: 'PO-7', subtotal: 600000, vat_amount: 66000, total_amount: 666000, item_count: 1, status: 'pending' };

describe('modification d\'un bon — update_purchase_order v4', () => {
  beforeEach(() => {
    rpc.mockReset();
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  });

  it('envoie le taux de PPN dans le patch et relit le contrôle de la facture', async () => {
    rpc.mockResolvedValue({ data: saved, error: null });
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useUpdatePurchaseOrder(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ poId: 'po', vatRate: 0.11, notes: 'n' }); });
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('update_purchase_order_v4', { p_po_id: 'po', p_patch: { notes: 'n', vat_rate: 0.11 } });
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual(['po-invoice-verification', 'po']);
  });

  it('n\'envoie pas de taux de PPN quand il n\'est pas modifié', async () => {
    rpc.mockResolvedValue({ data: saved, error: null });
    const { result } = renderHook(() => useUpdatePurchaseOrder(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ poId: 'po', notes: 'n' }); });
    expect(rpc.mock.calls[0]?.[1]).toEqual({ p_po_id: 'po', p_patch: { notes: 'n' } });
  });

  it('traduit un taux refusé par le serveur', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'invalid_vat_rate' } });
    const { result } = renderHook(() => useUpdatePurchaseOrder(), { wrapper });
    let failure: unknown;
    await act(async () => { await result.current.mutateAsync({ poId: 'po', vatRate: 11 }).catch((e: unknown) => { failure = e; }); });
    expect(failure).toBeInstanceOf(UpdatePOError);
    expect(failure).toMatchObject({ code: 'invalid_vat_rate' });
    expect(updatePoErrorMessage('invalid_vat_rate')).toBe('The VAT rate must be between 0 and 1 (for example 0.11 for 11%).');
  });
});
