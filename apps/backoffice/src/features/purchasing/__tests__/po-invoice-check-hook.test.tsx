// ADR-070 — contrat des appels du contrôle de facture : état (RPC), lecture
// (EF `verify-po-invoice`) et déblocage du super admin (RPC, PIN en argument).

import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { financialTestAuth, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';

const { rpc, invoke } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc, functions: { invoke } } }));
vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));

import {
  PoInvoiceOverrideError,
  useOverridePoInvoiceCheck,
  usePoInvoiceVerification,
  useVerifyPoInvoice,
} from '../hooks/usePoInvoiceCheck.js';
import { overrideErrorMessage } from '../poInvoiceCheck.js';

const poId = '00000000-0000-4000-8000-000000000001';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const state = (over: Record<string, unknown> = {}) => ({
  po_id: poId, exempt: false, verified: false, has_invoice: true, stale: false, latest: null, decisive: null, ...over,
});
const result = (status: string) => ({
  check_id: 'check-1', po_id: poId, status, reasons: [], message: 'ok', findings: [], corrections: null,
  created_at: '2026-12-12T01:00:00Z', verification: state({ verified: status !== 'needs_review' }), idempotent_replay: false,
});
let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const httpError = (status: number, error: string) => ({ data: null, error: { context: Response.json({ error }, { status }) } });

beforeEach(() => {
  rpc.mockReset(); invoke.mockReset(); resetFinancialSession();
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});

describe('état de vérification', () => {
  it('lit la RPC avec le seul identifiant du bon et valide sa forme', async () => {
    rpc.mockResolvedValue({ data: state({ verified: true }), error: null });
    const { result: view } = renderHook(() => usePoInvoiceVerification(poId), { wrapper });
    await waitFor(() => expect(view.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith('get_po_invoice_verification_v1', { p_po_id: poId });
    expect(view.current.data?.verified).toBe(true);
  });
  it('refuse une réponse d\'une autre forme au lieu de la croire vérifiée', async () => {
    rpc.mockResolvedValue({ data: { po_id: poId, verified: true }, error: null });
    const { result: view } = renderHook(() => usePoInvoiceVerification(poId), { wrapper });
    await waitFor(() => expect(view.current.isError).toBe(true));
    expect(view.current.data).toBeUndefined();
  });
  it.each([
    ['session', { sessionToken: '' }],
    ['permission', { hasPermission: (p: string) => p !== 'purchasing.po.read' }],
  ])('ne lance pas la lecture sans %s', (_label, patch) => {
    financialTestAuth.setState(patch);
    renderHook(() => usePoInvoiceVerification(poId), { wrapper });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('lecture de la facture (EF)', () => {
  it('envoie seulement po_id, la session et une clé UUID en en-têtes', async () => {
    invoke.mockResolvedValue({ data: result('verified'), error: null });
    const { result: view } = renderHook(() => useVerifyPoInvoice(poId), { wrapper });
    await act(async () => { await view.current.verify(); });
    expect(invoke).toHaveBeenCalledOnce();
    const [name, options] = invoke.mock.calls[0] as [string, { body: unknown; headers: Record<string, string> }];
    expect(name).toBe('verify-po-invoice');
    expect(options.body).toEqual({ po_id: poId });
    expect(Object.keys(options.headers).sort()).toEqual(['x-idempotency-key', 'x-session-token']);
    expect(options.headers['x-session-token']).toBe('session-a-secret');
    expect(options.headers['x-idempotency-key']).toMatch(UUID);
  });
  it.each([
    [429, 'rate_limited', 'Too many verifications in a minute'],
    [401, 'session_timeout', 'Your session expired'],
    [403, 'permission_denied', 'not allowed to verify'],
    [404, 'invoice_not_found', 'Upload it first'],
    [409, 'po_changed', 'The order changed while the invoice was being checked'],
    [409, 'invoice_already_verified', 'The invoice is already verified.'],
    [503, 'verification_unavailable', 'unavailable right now'],
    [500, 'something_new', 'unavailable right now'],
  ])('traduit un refus HTTP %i %s', async (status, code, text) => {
    invoke.mockResolvedValue(httpError(status, code));
    const { result: view } = renderHook(() => useVerifyPoInvoice(poId), { wrapper });
    await act(async () => { await view.current.verify(); });
    await waitFor(() => expect(view.current.error?.message).toContain(text));
    expect(view.current.error?.code).toBe(code);
  });
  it('garde la clé après une réponse perdue, en change après une réponse reçue', async () => {
    invoke
      .mockResolvedValueOnce({ data: null, error: { context: new TypeError('Failed to fetch') } })
      .mockResolvedValueOnce(httpError(503, 'verification_unavailable'))
      .mockResolvedValue({ data: result('needs_review'), error: null });
    const { result: view } = renderHook(() => useVerifyPoInvoice(poId), { wrapper });
    for (let i = 0; i < 4; i += 1) await act(async () => { await view.current.verify(); });
    const keys = invoke.mock.calls.map((c) => (c[1] as { headers: Record<string, string> }).headers['x-idempotency-key']);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[3]).not.toBe(keys[2]);
  });
  it('ne rejoue pas la clé d\'une réponse perdue pour une nouvelle facture (fresh)', async () => {
    invoke
      .mockResolvedValueOnce({ data: null, error: { context: new TypeError('Failed to fetch') } })
      .mockResolvedValue({ data: result('verified'), error: null });
    const { result: view } = renderHook(() => useVerifyPoInvoice(poId), { wrapper });
    await act(async () => { await view.current.verify(); });
    await act(async () => { await view.current.verify({ fresh: true }); });
    const keys = invoke.mock.calls.map((c) => (c[1] as { headers: Record<string, string> }).headers['x-idempotency-key']);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toMatch(UUID);
    expect(keys[1]).not.toBe(keys[0]);
  });
  it('rafraîchit la fiche, la liste, les paiements et l\'historique après une correction', async () => {
    invoke.mockResolvedValue({ data: result('corrected'), error: null });
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result: view } = renderHook(() => useVerifyPoInvoice(poId), { wrapper });
    await act(async () => { await view.current.verify(); });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    for (const expected of [['po-invoice-verification', poId], ['purchase-order-detail', poId], ['po-activity', poId],
      ['po-payments', poId], ['purchase-orders-bo']]) expect(keys).toContain(JSON.stringify(expected));
  });
  it('ne rafraîchit ni la liste ni les paiements quand le bon n\'a pas changé', async () => {
    invoke.mockResolvedValue({ data: result('verified'), error: null });
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result: view } = renderHook(() => useVerifyPoInvoice(poId), { wrapper });
    await act(async () => { await view.current.verify(); });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['po-invoice-verification', poId]));
    expect(keys).not.toContain(JSON.stringify(['po-payments', poId]));
  });
  it('relit l\'état et le droit de dépôt après un 409 « déjà vérifiée » (contrôle concurrent)', async () => {
    invoke.mockResolvedValue(httpError(409, 'invoice_already_verified'));
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result: view } = renderHook(() => useVerifyPoInvoice(poId), { wrapper });
    await act(async () => { await view.current.verify(); });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['po-invoice-verification', poId]));
    // Une facture lue illisible se redépose même sur un bon payé : le droit de dépôt est relu.
    expect(keys).toContain(JSON.stringify(['po-invoice-upload']));
  });
});

describe('déblocage du super admin', () => {
  const input = { poId, reason: '  checked by hand  ', managerPin: '123456', idempotencyKey: 'key-1' };
  it('passe le PIN en argument, le motif nettoyé, et rafraîchit l\'état', async () => {
    rpc.mockResolvedValue({ data: { ok: true, check_id: 'c', status: 'overridden', replayed: false }, error: null });
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result: view } = renderHook(() => useOverridePoInvoiceCheck(), { wrapper });
    await act(async () => { await view.current.mutateAsync(input); });
    expect(rpc).toHaveBeenCalledWith('override_po_invoice_check_v1', {
      p_po_id: poId, p_reason: 'checked by hand', p_manager_pin: '123456', p_idempotency_key: 'key-1' });
    expect(spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey))).toContain(JSON.stringify(['po-invoice-verification', poId]));
  });
  it('lit un PIN faux renvoyé (non levé) comme invalid_pin', async () => {
    rpc.mockResolvedValue({ data: { ok: false, error: 'invalid_pin' }, error: null });
    const { result: view } = renderHook(() => useOverridePoInvoiceCheck(), { wrapper });
    await act(async () => { await expect(view.current.mutateAsync(input)).rejects.toMatchObject({ code: 'invalid_pin' }); });
  });
  it.each([
    ['invoice_illegible_reupload_required', 'sharper photo'],
    ['super_admin_only', 'Only the super admin'],
    ['invoice_already_verified', 'already verified'],
    ['reason_required', '3 to 500 characters'],
  ])('traduit le refus %s', async (code, text) => {
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: code } });
    const { result: view } = renderHook(() => useOverridePoInvoiceCheck(), { wrapper });
    let failure: unknown;
    await act(async () => { await view.current.mutateAsync(input).catch((e: unknown) => { failure = e; }); });
    expect(failure).toBeInstanceOf(PoInvoiceOverrideError);
    expect(overrideErrorMessage((failure as PoInvoiceOverrideError).code)).toContain(text);
  });
});
