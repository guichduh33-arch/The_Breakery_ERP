import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), invoke: vi.fn(), upload: vi.fn(),
  order: { total_amount: 500000, purchase_order_items: [{ id: 'line', quantity: 2 }] },
}));
vi.mock('@/lib/supabase.js', () => ({ supabase: {
  rpc: mocks.rpc,
  functions: { invoke: mocks.invoke },
  storage: { from: () => ({ upload: mocks.upload }) },
  from: () => {
    const query = { select: () => query, eq: () => query, maybeSingle: () => Promise.resolve({ data: mocks.order, error: null }) };
    return query;
  },
} }));
vi.mock('@/stores/authStore.js', () => ({ useAuthStore: { getState: () => ({ sessionToken: 'session-secret' }) } }));
import { DirectPurchaseError, useRecordDirectPurchase, type DirectPurchaseArgs } from '../hooks/useRecordDirectPurchase.js';

function invoiceFile(content = 'invoice-bytes'): File {
  const file = new File([content], 'invoice.pdf', { type: 'application/pdf' });
  Object.defineProperty(file, 'arrayBuffer', { configurable: true, value: () => Promise.resolve(new TextEncoder().encode(content).buffer) });
  return file;
}
const input: DirectPurchaseArgs = {
  supplierId: 'supplier', productId: 'flour', quantity: 2, unit: 'bag', unitFactorToBase: 25,
  pricePerUnit: 250000, purchaseDate: '2026-09-09', paymentMethod: 'cash', paymentAmount: 500000,
  paymentDate: '2026-09-09', invoice: invoiceFile(), idempotencyKey: '12345678-1234-1234-1234-123456789012',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function verification(verified: boolean) {
  return { po_id: 'po', exempt: false, verified, has_invoice: true, stale: false, latest: null, decisive: null };
}
function checkResult(status: string, verified: boolean, message: string | null = null) {
  return { check_id: 'check', po_id: 'po', status, reasons: [], message, findings: [], corrections: null,
    created_at: '2026-09-09T01:00:00Z', verification: verification(verified), idempotent_replay: false };
}
function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
function serverResult(fn: string, args: Record<string, unknown>): unknown {
  if (fn === 'create_purchase_order_v4') return { po_id: 'po', po_number: 'PO', total_amount: 500000 };
  if (fn === 'set_po_invoice_v3') return { po_id: 'po', invoice_path: args.p_storage_path, applied: true, idempotent_replay: false };
  if (fn === 'receive_purchase_order_v10') return { grn_id: 'grn', grn_number: 'GRN' };
  return { payment_id: 'payment' };
}

describe('achat direct — idempotence des étapes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('crypto', webcrypto);
    mocks.order = { total_amount: 500000, purchase_order_items: [{ id: 'line', quantity: 2 }] };
    mocks.invoke.mockResolvedValue({ data: checkResult('verified', true), error: null });
    mocks.upload.mockResolvedValue({ data: {}, error: null });
  });
  it.each(['create_purchase_order_v4', 'set_po_invoice_v3', 'receive_purchase_order_v10', 'record_po_payment_v4'])(
    'reprend la réponse perdue de %s sans modifier les paramètres ni doubler les écritures', async (lostStep) => {
      const writes = new Map<string, number>();
      const confirmed = new Map<string, unknown>();
      let loseResponse = true;
      mocks.rpc.mockImplementation((fn: string, args: Record<string, unknown>) => {
        const key = `${fn}:${String(args.p_idempotency_key)}`;
        if (!confirmed.has(key)) {
          writes.set(fn, (writes.get(fn) ?? 0) + 1);
          confirmed.set(key, serverResult(fn, args));
        }
        if (loseResponse && fn === lostStep) { loseResponse = false; return Promise.reject(new Error('response lost')); }
        return Promise.resolve({ data: confirmed.get(key), error: null });
      });
      const { result } = renderHook(() => useRecordDirectPurchase(), { wrapper });
      await act(async () => { await expect(result.current.mutateAsync({ ...input })).rejects.toThrow('response lost'); });
      const initialCalls = structuredClone(mocks.rpc.mock.calls) as unknown[][];
      await act(async () => {
        await result.current.mutateAsync({ ...input, quantity: 99, pricePerUnit: 1, paymentAmount: 1, paymentMethod: 'transfer', invoice: invoiceFile('other') });
      });
      expect([...writes.values()]).toEqual([1, 1, 1, 1]);
      for (const [fn, args] of initialCalls) {
        const repeats = mocks.rpc.mock.calls.filter((call) => call[0] === fn);
        for (const repeated of repeats) expect(repeated[1]).toEqual(args);
      }
      expect(mocks.rpc).toHaveBeenLastCalledWith('record_po_payment_v4', expect.objectContaining({ p_amount: 500000, p_method: 'cash', p_paid_at: '2026-09-09' }));
      expect(result.current.progress).toMatchObject({ poId: 'po', grnId: 'grn', paymentId: 'payment', checkStatus: 'verified' });
    },
  );

  it('joint la facture au chemin de sa clé, la vérifie par l\'EF, puis reçoit la quantité relue', async () => {
    mocks.rpc.mockImplementation((fn: string, args: Record<string, unknown>) => Promise.resolve(
      fn === 'set_po_invoice_v3' && mocks.upload.mock.calls.length === 0
        ? { data: null, error: { code: 'P0002', message: 'invoice_object_not_found' } }
        : { data: serverResult(fn, args), error: null }));
    // La correction a remplacé la ligne (nouvel id) et porté la quantité à 3.
    mocks.invoke.mockResolvedValue({ data: checkResult('corrected', true, 'Order updated from the invoice: 1 change.'), error: null });
    mocks.order = { total_amount: 780000, purchase_order_items: [{ id: 'line-corrected', quantity: 3 }] };
    const { result } = renderHook(() => useRecordDirectPurchase(), { wrapper });
    let done: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
    await act(async () => { done = await result.current.mutateAsync({ ...input }); });

    const attach = mocks.rpc.mock.calls.filter((c) => c[0] === 'set_po_invoice_v3');
    const args = attach[0]![1] as Record<string, unknown>;
    expect(args.p_idempotency_key).toMatch(UUID);
    expect(args.p_storage_path).toBe(`purchase-orders/po/${String(args.p_idempotency_key)}.pdf`);
    expect(attach[1]![1]).toEqual(args);
    expect(mocks.upload).toHaveBeenCalledWith(args.p_storage_path, input.invoice, { upsert: false, contentType: 'application/pdf' });

    expect(mocks.invoke).toHaveBeenCalledOnce();
    const [name, options] = mocks.invoke.mock.calls[0] as [string, { body: unknown; headers: Record<string, string> }];
    expect(name).toBe('verify-po-invoice');
    expect(options.body).toEqual({ po_id: 'po' });
    expect(options.headers['x-session-token']).toBe('session-secret');
    expect(options.headers['x-idempotency-key']).toMatch(UUID);
    expect(new Set([args.p_idempotency_key, options.headers['x-idempotency-key']]).size).toBe(2);

    expect(mocks.rpc).toHaveBeenCalledWith('receive_purchase_order_v10', expect.objectContaining({
      p_received_items: [{ po_item_id: 'line-corrected', received_quantity: 3 }] }));
    // Payé en entier à la saisie : le total courant, corrigé, est réglé.
    expect(mocks.rpc).toHaveBeenLastCalledWith('record_po_payment_v4', expect.objectContaining({ p_amount: 780000 }));
    expect(done).toMatchObject({ total: 780000, checkStatus: 'corrected', grnId: 'grn' });
  });

  it('borne un acompte au total corrigé et ne le gonfle pas', async () => {
    mocks.rpc.mockImplementation((fn: string, args: Record<string, unknown>) => Promise.resolve({ data: serverResult(fn, args), error: null }));
    mocks.order = { total_amount: 150000, purchase_order_items: [{ id: 'line', quantity: 2 }] };
    const { result } = renderHook(() => useRecordDirectPurchase(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ ...input, paymentAmount: 200000 }); });
    expect(mocks.rpc).toHaveBeenLastCalledWith('record_po_payment_v4', expect.objectContaining({ p_amount: 150000 }));
  });

  it('s\'arrête sans réception ni paiement quand la facture n\'est pas vérifiée, et garde le bon', async () => {
    mocks.rpc.mockImplementation((fn: string, args: Record<string, unknown>) => Promise.resolve({ data: serverResult(fn, args), error: null }));
    mocks.invoke.mockResolvedValue({ data: checkResult('needs_review', false, 'Review needed. Some invoice lines are not on the order.'), error: null });
    const { result } = renderHook(() => useRecordDirectPurchase(), { wrapper });
    let failure: unknown;
    await act(async () => { await result.current.mutateAsync({ ...input }).catch((e: unknown) => { failure = e; }); });
    expect(failure).toBeInstanceOf(DirectPurchaseError);
    expect(failure).toMatchObject({ step: 'verify', final: true, message: 'Review needed. Some invoice lines are not on the order.',
      stoppedOrder: { poId: 'po', poNumber: 'PO' } });
    const called = mocks.rpc.mock.calls.map((c) => String(c[0]));
    expect(called).not.toContain('receive_purchase_order_v10');
    expect(called).not.toContain('record_po_payment_v4');
    expect(result.current.progress).toMatchObject({ poId: 'po', poNumber: 'PO', checkStatus: 'needs_review' });

    // Le bon gardé, un nouvel achat peut commencer avec une autre clé.
    act(() => { result.current.discard(); });
    await act(async () => {
      await result.current.mutateAsync({ ...input, idempotencyKey: '22345678-1234-1234-1234-123456789012' }).catch(() => undefined);
    });
    expect(mocks.rpc.mock.calls.filter((c) => c[0] === 'create_purchase_order_v4')).toHaveLength(2);
  });

  it('garde la reprise ouverte quand la lecture n\'a pas répondu, et rejoue la même clé', async () => {
    mocks.rpc.mockImplementation((fn: string, args: Record<string, unknown>) => Promise.resolve({ data: serverResult(fn, args), error: null }));
    mocks.invoke.mockResolvedValueOnce({ data: null, error: { context: new TypeError('network down') } });
    const { result } = renderHook(() => useRecordDirectPurchase(), { wrapper });
    let failure: unknown;
    await act(async () => { await result.current.mutateAsync({ ...input }).catch((e: unknown) => { failure = e; }); });
    expect(failure).toMatchObject({ step: 'verify', final: false });
    await act(async () => { await result.current.mutateAsync({ ...input }); });
    const keys = mocks.invoke.mock.calls.map((c) => (c[1] as { headers: Record<string, string> }).headers['x-idempotency-key']);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(mocks.rpc).toHaveBeenCalledWith('receive_purchase_order_v10', expect.anything());
  });

  function alreadyVerified() {
    return { data: null, error: { context: new Response(JSON.stringify({ error: 'invoice_already_verified' }), { status: 409 }) } };
  }
  const corrected = { id: 'c1', status: 'corrected', reasons: [], message: 'Order updated.', created_at: '2026-09-09T01:00:00Z',
    findings: [], override_reason: null, actor_name: 'Ana' };

  it('un 409 « déjà vérifiée » relit l\'état du bon et poursuit la réception', async () => {
    mocks.rpc.mockImplementation((fn: string, args: Record<string, unknown>) => Promise.resolve({
      data: fn === 'get_po_invoice_verification_v1' ? { ...verification(true), decisive: corrected, latest: corrected } : serverResult(fn, args),
      error: null }));
    mocks.invoke.mockResolvedValue(alreadyVerified());
    const { result } = renderHook(() => useRecordDirectPurchase(), { wrapper });
    let done: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
    await act(async () => { done = await result.current.mutateAsync({ ...input }); });
    expect(mocks.rpc).toHaveBeenCalledWith('get_po_invoice_verification_v1', { p_po_id: 'po' });
    expect(mocks.rpc).toHaveBeenCalledWith('receive_purchase_order_v10', expect.anything());
    expect(done).toMatchObject({ checkStatus: 'corrected', grnId: 'grn' });
  });

  it('un 409 « déjà vérifiée » sur un bon redevenu non vérifié arrête l\'achat sur le bon', async () => {
    mocks.rpc.mockImplementation((fn: string, args: Record<string, unknown>) => Promise.resolve({
      data: fn === 'get_po_invoice_verification_v1' ? { ...verification(false), stale: true, decisive: corrected, latest: corrected } : serverResult(fn, args),
      error: null }));
    mocks.invoke.mockResolvedValue(alreadyVerified());
    const { result } = renderHook(() => useRecordDirectPurchase(), { wrapper });
    let failure: unknown;
    await act(async () => { await result.current.mutateAsync({ ...input }).catch((e: unknown) => { failure = e; }); });
    expect(failure).toMatchObject({ step: 'verify', final: true, stoppedOrder: { poId: 'po', poNumber: 'PO' } });
    expect(mocks.rpc.mock.calls.map((c) => String(c[0]))).not.toContain('receive_purchase_order_v10');
  });

  it('un état illisible après le 409 reste une erreur de lecture reprenable', async () => {
    mocks.rpc.mockImplementation((fn: string, args: Record<string, unknown>) => Promise.resolve(
      fn === 'get_po_invoice_verification_v1' ? { data: null, error: { message: 'boom' } } : { data: serverResult(fn, args), error: null }));
    mocks.invoke.mockResolvedValue(alreadyVerified());
    const { result } = renderHook(() => useRecordDirectPurchase(), { wrapper });
    let failure: unknown;
    await act(async () => { await result.current.mutateAsync({ ...input }).catch((e: unknown) => { failure = e; }); });
    expect(failure).toMatchObject({ step: 'verify', final: false,
      message: 'The invoice verification status could not be read. Retry the purchase.' });
  });
});
