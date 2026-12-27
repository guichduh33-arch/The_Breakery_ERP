// Vrai client Supabase/PostgREST. Seul le transport HTTP est simulé.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { isSupabaseCloudEnabled, setSupabaseCloudEnabled } from '@breakery/supabase';
import { usePaymentFlowLogic } from '../usePaymentFlowLogic';
import { useAuthStore } from '@/stores/authStore';
import { useShiftStore } from '@/stores/shiftStore';
import { useCartStore } from '@/stores/cartStore';
import { usePaymentStore } from '@/stores/paymentStore';
import { readPaymentAttempt } from '@/stores/paymentAttempt';

vi.mock('@/features/settings/hooks/useTaxConfig', () => ({ useTaxConfig: () => ({ taxRate: 0.1, taxInclusive: true }) }));
vi.mock('@/features/settings/hooks/useEnabledPaymentMethods', () => ({ useEnabledPaymentMethods: () => new Set(['card']) }));
vi.mock('@/features/settings/hooks/useOrgDisplaySettings', () => ({ useOrgDisplaySettings: () => ({}) }));
vi.mock('@/features/settings/hooks/usePOSPresets', () => ({ usePOSPresets: () => ({ presets: { quickPayments: [] } }) }));
vi.mock('@/features/lan/hooks/useOfflinePaymentGate', () => ({ useOfflinePaymentGate: () => ({ offlineMode: false }) }));
vi.mock('@/features/cart/hooks/useFireToStations', () => ({
  useFireToStations: () => ({ mutation: { mutateAsync: () => Promise.resolve([]), isPending: false }, firableCount: 0 }),
}));
vi.mock('@/features/lan/terminalPaymentAccess', () => ({ assertTerminalPaymentAllowed: () => undefined }));

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => usePaymentFlowLogic(), {
    wrapper: ({ children }) => React.createElement(QueryClientProvider, { client }, children),
  });
}

const append = 'fire_counter_order_v15';
const pay = 'pay_existing_order_v27';
const receipt = { order_id: 'syn-order', order_number: 'SYN', total: 25000, tax_amount: 0, change_given: 0 };
beforeEach(() => {
  usePaymentStore.getState().reset();
  useShiftStore.setState({ current: { id: 's1', opened_at: '', opening_cash: 0 } });
  useCartStore.setState({
    cart: { items: [{ id: 'l1', product_id: 'p1', name: 'Synthetic', unit_price: 25000, quantity: 1, modifiers: [] }], order_type: 'dine_in' },
    lockedItemIds: [], printedItemIds: [], attachedCustomer: null, pickedUpOrderId: 'syn-order',
    appliedPromotions: [], dismissedPromotionIds: new Set<string>(), isOffline: false, offlineOrder: null,
  });
  useAuthStore.setState({ user: { id: 'u1', full_name: 'Synthetic', role_code: 'CASHIER', employee_code: 'S1' } });
  usePaymentStore.setState({ isOpen: true, selectedMethod: 'card', cashReceivedStr: '25000', tenders: [] });
});
const enabled = isSupabaseCloudEnabled();
afterEach(() => { setSupabaseCloudEnabled(enabled); vi.unstubAllGlobals(); usePaymentStore.getState().reset(); });

for (const target of [append, pay]) {
  it.each(['P0002', 'PT401', 'P0017'])(`preserves a definitive refusal %s on ${target}`, async (code) => {
    vi.stubGlobal('fetch', (input: string | URL) => Promise.resolve(
      new URL(input).pathname.endsWith(target)
        ? Response.json({ code, message: 'Synthetic refusal' }, { status: code === 'PT401' ? 401 : 500 })
        : Response.json({ order_id: 'syn-order' }),
    ));
    setSupabaseCloudEnabled(true);
    const initial = mount();
    await act(async () => { await initial.result.current.handleProcess(); });
    expect(initial.result.current.lastError?.kind).toBe('fatal');
    expect(readPaymentAttempt()?.state).toBe('refused');
    initial.unmount();
  });
}

it('blocks an unreconciled order after reload without issuing a new charge', async () => {
  const http = vi.fn(() => Promise.resolve(Response.json({ order_id: 'syn-other' })));
  vi.stubGlobal('fetch', http);
  setSupabaseCloudEnabled(true);
  const initial = mount();
  await act(async () => { await initial.result.current.handleProcess(); });
  initial.unmount();
  const saved = readPaymentAttempt();
  expect(saved).toMatchObject({ state: 'unknown', reconciliationRequired: true });
  usePaymentStore.setState({ attempt: saved, attemptUnsettled: true, isOpen: true });
  const resumed = mount();
  expect(resumed.result.current.lastError?.userMessage).toMatch(/Do not charge again/);
  expect(resumed.result.current.attemptLocked).toBe(true);
  await act(async () => { await resumed.result.current.handleProcess(); resumed.result.current.handleRetry(); });
  expect(http).toHaveBeenCalledTimes(1);
  resumed.unmount();
});

const failures = [
  ...[200, 201, 202, 204, 206, 408, 429, 502, 504, 0].map((status) => ({ status, body: undefined })),
  { status: 502, body: '{"error":"gateway unavailable"}' },
  { status: 504, body: '{"detail":"timeout"}' },
  { status: 500, body: '{"message":"bad","code":"P00022"}' },
  { status: 400, body: '{"message":false,"code":"PT401"}' },
  { status: 200, body: 'null' },
  { status: 503, body: '{"code":"P0002","message":"gateway unavailable"}' },
  ...['null', 'false', '0', '[]', '"unavailable"', '', '{', '{"message":null}', '{"message":42}',
    '{"message":{},"code":[]}', '{"error":{},"message":"unavailable"}', '{"code":42}',
    '{"message":{"toString":null},"code":false}', '{"code":"P0002","message":null}',
  ].map((body) => ({ status: 502, body })),
];

for (const target of [append, pay]) {
  it.each(failures)(`resumes ${target} after committed response lost ($status, $body)`, async ({ status, body }) => {
    const calls: string[] = [];
    const committed = new Map<string, string>();
    let lost = false;
    const bodies = new Map<string, Set<string>>();
    vi.stubGlobal('fetch', (input: string | URL, init: { body: string }) => {
      const rpc = new URL(input).pathname.split('/').at(-1)!;
      calls.push(rpc);
      const payload = JSON.parse(init.body) as Record<string, unknown>;
      const key = String(rpc === append ? payload.p_client_uuid : payload.p_idempotency_key);
      bodies.set(key, (bodies.get(key) ?? new Set<string>()).add(init.body));
      committed.set(key, rpc);
      if (rpc === target && !lost) {
        lost = true;
        if (body !== undefined) return Promise.resolve(new Response(body, { status }));
        if (!status) return Promise.reject(new DOMException('Request aborted', 'AbortError'));
        // Le serveur a validé. Une réponse 2xx peut être illisible ou vide.
        if (status === 204) return Promise.resolve(new Response(null, { status }));
        if (status === 202) return Promise.resolve(new Response('<html>interrupted', { status }));
        if (status < 300) return Promise.resolve(new Response('{"order_id":"syn-order","total":', {
          status, headers: { 'Content-Type': 'application/json' },
        }));
        return Promise.resolve(new Response('Gateway unavailable', { status }));
      }
      return Promise.resolve(Response.json(rpc === append ? { order_id: 'syn-order' } : receipt));
    });
    setSupabaseCloudEnabled(true);
    const initial = mount();
    await act(async () => { await initial.result.current.handleProcess(); });
    expect(calls, JSON.stringify(initial.result.current.lastError)).toEqual(target === append ? [append] : [append, pay]);
    const saved = readPaymentAttempt();
    expect(saved?.state).toBe('unknown');
    expect(saved?.context.pickedUpOrderId).toBe('syn-order');
    expect(saved?.tenders).toMatchObject([{ method: 'card', amount: 25000 }]);
    expect(initial.result.current.lastError?.kind).toBe('retryable');
    expect(initial.result.current.lastError?.userMessage).toMatch(/Do not charge again/);
    expect(initial.result.current.attemptLocked).toBe(true);
    initial.unmount();
    usePaymentStore.setState({ attempt: saved, attemptUnsettled: true, isOpen: true });
    useCartStore.setState({ pickedUpOrderId: null, cart: { items: [], order_type: 'take_out' } });
    const resumed = mount();
    act(() => { resumed.result.current.handleRetry(); resumed.result.current.handleRetry(); });
    await waitFor(() => expect(resumed.result.current.success?.orderNumber).toBe('SYN'));
    expect(calls).toEqual(target === append ? [append, append, pay] : [append, pay, append, pay]);
    expect([...committed]).toEqual([[saved?.context.appendUuid, append], [saved?.context.idempotencyKey, pay]]);
    expect([...bodies.values()].map((values) => values.size)).toEqual([1, 1]);
    resumed.unmount();
  });
}
