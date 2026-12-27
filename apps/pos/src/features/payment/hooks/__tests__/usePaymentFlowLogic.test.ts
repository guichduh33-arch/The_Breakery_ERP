vi.mock('@/features/settings/hooks/useTaxConfig', () => ({ useTaxConfig: () => ({ taxRate: 0.1, taxInclusive: true }) }));
vi.mock('@/features/settings/hooks/useEnabledPaymentMethods', () => ({ useEnabledPaymentMethods: () => new Set(['cash', 'card', 'qris', 'store_credit']) }));
vi.mock('@/features/settings/hooks/useOrgDisplaySettings', () => ({ useOrgDisplaySettings: () => ({}) }));
import { useShiftStore } from '@/stores/shiftStore';
// apps/pos/src/features/payment/hooks/__tests__/usePaymentFlowLogic.test.ts
// Bonus unit coverage unlocked by the refactor: the derived flags
// (remaining / draftValid / fastPathReady / canProcess) in isolation.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { toast } from 'sonner';
import { usePaymentFlowLogic } from '../usePaymentFlowLogic';
import { useCartStore } from '@/stores/cartStore';
import { usePaymentStore } from '@/stores/paymentStore';
import { useAuthStore } from '@/stores/authStore';
import { hubBus } from '@/features/lan/hubBusClient';
import type * as OfflineOutboxModule from '@/features/lan/offlineOutbox';
import type { OfflineIntent, OfflinePaymentIntent } from '@/features/lan/offlineOutbox';
import type { OfflinePaymentGate } from '@/features/lan/hooks/useOfflinePaymentGate';

// vi.hoisted so the mock fn keeps a stable ref (S39 lesson) and tests can
// program per-case resolutions/rejections.
const fireMock = vi.hoisted(() => ({ mutateAsync: vi.fn().mockResolvedValue([]) }));
const checkoutMock = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
// ADR-015 — gate hors-ligne pilotable par cas. Défaut ONLINE : les suites
// pré-existantes de ce fichier passent par dispatchCheckout (chemin cloud).
const offlineGateMock = vi.hoisted(() => ({
  current: { offlineMode: false, paymentsAllowed: false, blockedReason: null },
})) as { current: OfflinePaymentGate };
const outboxMock = vi.hoisted(() => ({
  enqueueIntent: vi.fn<(intent: OfflineIntent) => Promise<void>>().mockResolvedValue(undefined),
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() }, Toaster: () => null }));
vi.mock('@/features/lan/hooks/useOfflinePaymentGate', () => ({
  useOfflinePaymentGate: () => offlineGateMock.current,
}));
// importOriginal : cartStore et useFireToStations consomment d'autres exports
// du même module (removeIntentsByRoot, getPendingIntents) — les écraser
// casserait le chargement du graphe.
vi.mock('@/features/lan/offlineOutbox', async (importOriginal) => {
  const actual = await importOriginal<typeof OfflineOutboxModule>();
  return { ...actual, enqueueIntent: outboxMock.enqueueIntent };
});
vi.mock('../useCheckout', () => ({ useCheckout: () => ({ mutateAsync: checkoutMock.mutateAsync, isPending: false }) }));
vi.mock('@/features/cart/hooks/useFireToStations', () => ({
  // mutateAsync must RESOLVE (the success path chains `.then()` on it).
  useFireToStations: () => ({ mutation: { mutateAsync: fireMock.mutateAsync, isPending: false }, firableCount: 0 }),
}));
vi.mock('@/features/settings/hooks/usePOSPresets', () => ({
  usePOSPresets: () => ({ presets: { quickPayments: [50_000, 100_000] } }),
}));

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return React.createElement(QueryClientProvider, { client: qc }, children);
}

function seedCartOneItem(): void {
  usePaymentStore.getState().reset();
  useShiftStore.setState({ current: { id: 's1', opened_at: '', opening_cash: 0 } });
  useCartStore.setState({
    cart: {
      items: [{ id: 'l1', product_id: 'p1', name: 'Latte', unit_price: 25_000, quantity: 1, modifiers: [] }],
      order_type: 'dine_in',
    },
    lockedItemIds: [],
    attachedCustomer: null,
    pickedUpOrderId: null,
    appliedPromotions: [],
    dismissedPromotionIds: new Set<string>(),
    isOffline: false,
  });
  useAuthStore.setState({ user: { id: 'u1', full_name: 'T', role_code: 'CASHIER', employee_code: 'E1' } });
}

describe('usePaymentFlowLogic — derived flags', () => {
  beforeEach(() => {
    seedCartOneItem();
  });

  it('cash exact draft (received === total) is fastPathReady and canProcess', () => {
    usePaymentStore.setState({ isOpen: true, selectedMethod: 'cash', cashReceivedStr: '25000', tenders: [] });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    expect(result.current.total).toBe(25_000);
    expect(result.current.fastPathReady).toBe(true);
    expect(result.current.canProcess).toBe(true);
  });

  it('cash overpay (received > total) is fastPathReady with positive cashChange', () => {
    usePaymentStore.setState({ isOpen: true, selectedMethod: 'cash', cashReceivedStr: '30000', tenders: [] });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    expect(result.current.fastPathReady).toBe(true);
    expect(result.current.cashChange).toBe(5_000);
  });

  it('non-cash must equal total exactly: under-amount is not fastPathReady', () => {
    usePaymentStore.setState({ isOpen: true, selectedMethod: 'card', cashReceivedStr: '20000', tenders: [] });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    expect(result.current.fastPathReady).toBe(false);
    expect(result.current.draftValid).toBe(true); // partial card tender is a valid Add-Tender candidate
    expect(result.current.canProcess).toBe(false);
  });

  it('no method selected: nothing is processable', () => {
    usePaymentStore.setState({ isOpen: true, selectedMethod: null, cashReceivedStr: '', tenders: [] });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    expect(result.current.draftValid).toBe(false);
    expect(result.current.fastPathReady).toBe(false);
    expect(result.current.canProcess).toBe(false);
  });
});

describe('usePaymentFlowLogic — fatal error lifecycle on close (S43 P0-1b)', () => {
  beforeEach(() => {
    seedCartOneItem();
    checkoutMock.mutateAsync.mockReset();
    // Cash-exact fast path so handleProcess() ships a tender.
    usePaymentStore.setState({ isOpen: true, selectedMethod: 'cash', cashReceivedStr: '25000', tenders: [] });
  });

  it('close() clears a FATAL lastError (stale banner must not reappear on reopen)', async () => {
    checkoutMock.mutateAsync.mockRejectedValueOnce(
      Object.assign(new Error('discount_requires_authorizer'), {
        details: { error: 'discount_requires_authorizer' },
        status: 409,
      }),
    );
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });
    expect(result.current.lastError?.kind).toBe('fatal');

    act(() => { result.current.close(); });
    expect(result.current.lastError).toBeNull();
  });

  it('close() preserves a RETRYABLE lastError (keeps the retry affordance)', async () => {
    checkoutMock.mutateAsync.mockRejectedValueOnce(
      Object.assign(new Error('network_error'), { details: { error: 'network_error' } }),
    );
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });
    expect(result.current.lastError?.kind).toBe('retryable');

    act(() => { result.current.close(); });
    expect(result.current.lastError?.kind).toBe('retryable');
  });

  it('close() preserves an ALREADY_PAID lastError (cashier must dismiss it explicitly)', async () => {
    checkoutMock.mutateAsync.mockRejectedValueOnce(
      Object.assign(new Error('already_paid'), { details: { error: 'already_paid' } }),
    );
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });
    expect(result.current.lastError?.kind).toBe('already_paid');

    act(() => { result.current.close(); });
    expect(result.current.lastError?.kind).toBe('already_paid');
  });
});

describe('usePaymentFlowLogic — loyalty from server envelope (S44 D4)', () => {
  beforeEach(() => {
    seedCartOneItem();
    checkoutMock.mutateAsync.mockReset();
    usePaymentStore.setState({ isOpen: true, selectedMethod: 'cash', cashReceivedStr: '25000', tenders: [] });
  });

  it('success.pointsEarned + loyaltyBalanceAfter come from the server result, not a client recompute', async () => {
    // Server-resolved figures (DB tier × category multiplier). 73 ≠ any local
    // estimate for a 25 000 cart, so a client recompute would NOT produce 73.
    checkoutMock.mutateAsync.mockResolvedValueOnce({
      ok: true,
      order_id: 'o-1',
      order_number: '#0001',
      total: 25_000,
      tax_amount: 2_273,
      change_given: 0,
      loyalty_points_earned: 73,
      loyalty_balance_after: 666,
    });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });
    expect(result.current.success?.pointsEarned).toBe(73);
    expect(result.current.success?.loyaltyBalanceAfter).toBe(666);
  });
});

// ADR-015 (spec 015x lot 4) — dispatch hors-ligne : le split est débloqué,
// l'avoir est refusé EN AMONT (jamais mis en file : le gate D8 serveur n'est
// pas bypassé par p_offline_replay, et un intent rejeté au replay bloquerait
// tout le drain derrière lui).
describe('usePaymentFlowLogic — dispatch hors-ligne (ADR-015)', () => {
  beforeEach(() => {
    seedCartOneItem();
    checkoutMock.mutateAsync.mockReset();
    outboxMock.enqueueIntent.mockClear();
    vi.mocked(toast.error).mockClear();
    offlineGateMock.current = { offlineMode: true, paymentsAllowed: true, blockedReason: null };
    // Commande locale déjà sur le bus : le dispatch n'a pas à re-firer.
    useCartStore.setState({
      isOffline: true,
      offlineOrder: { clientUuid: 'c0000000-0000-4000-8000-000000000001', localNumber: 'L-12' },
    });
    usePaymentStore.setState({
      isOpen: true,
      selectedMethod: null,
      cashReceivedStr: '',
      tenders: [],
      idempotencyKey: 'i0000000-0000-4000-8000-000000000009',
    });
  });

  it('met en file UN intent payment portant les 2 règlements du split cash+carte', async () => {
    const publishSpy = vi.spyOn(hubBus, 'publish').mockReturnValue(true);
    // Carte d'abord, cash en dernier avec surpaiement : seul le volet espèces
    // porte un rendu monnaie (les autres canaux encaissent au centime).
    usePaymentStore.setState({
      tenders: [
        { method: 'card', amount: 15_000 },
        { method: 'cash', amount: 10_000, cash_received: 20_000, change_given: 10_000 },
      ],
    });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });

    expect(checkoutMock.mutateAsync).not.toHaveBeenCalled(); // aucun aller cloud
    expect(outboxMock.enqueueIntent).toHaveBeenCalledTimes(1);
    const intent = outboxMock.enqueueIntent.mock.calls[0]![0] as OfflinePaymentIntent;
    expect(intent.kind).toBe('payment');
    expect(intent.id).toBe('i0000000-0000-4000-8000-000000000009'); // clé d'origine
    expect(intent.root_client_uuid).toBe('c0000000-0000-4000-8000-000000000001');
    expect(intent.payments).toHaveLength(2);
    expect(intent.payments.map((t) => t.method)).toEqual(['card', 'cash']);

    // Rendu monnaie calculé sur le SEUL volet espèces (20 000 reçus - 10 000 dus).
    expect(publishSpy).toHaveBeenCalledWith(
      'order.paid_offline',
      expect.objectContaining({ change_given: 10_000, cash_received: 20_000, amount: 25_000 }),
    );
    expect(result.current.success?.changeGiven).toBe(10_000);
    publishSpy.mockRestore();
  });

  it('refuse un règlement store_credit SANS rien mettre en file', async () => {
    usePaymentStore.setState({
      tenders: [
        { method: 'cash', amount: 5_000, cash_received: 5_000 },
        { method: 'store_credit', amount: 20_000 },
      ],
    });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });

    expect(outboxMock.enqueueIntent).not.toHaveBeenCalled();
    expect(result.current.success).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Store credit unavailable offline — remove this tender');
    expect(usePaymentStore.getState().attempt).toBeNull();
    expect(result.current.attemptLocked).toBe(false);
  });

  // Lot antifraude 1 (2026-12-05) : le rejeu serveur refuse toute remise.
  it('refuse une ligne remisée SANS rien mettre en file', async () => {
    useCartStore.setState((s) => ({
      cart: {
        ...s.cart,
        items: [{
          id: 'l1', product_id: 'p1', name: 'Latte', unit_price: 25_000, quantity: 1, modifiers: [],
          discount: { type: 'fixed_amount', value: 5_000, amount: 5_000, reason: 'regular customer', authorized_by: 'mgr-1' },
        }],
      },
    }));
    usePaymentStore.setState({
      tenders: [{ method: 'cash', amount: 20_000, cash_received: 20_000 }],
    });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });

    expect(outboxMock.enqueueIntent).not.toHaveBeenCalled();
    expect(result.current.success).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Line discounts unavailable offline — remove them before checkout');
  });

  it('refuse tout encaissement quand le réglage est OFF (fail-closed), sans mise en file', async () => {
    offlineGateMock.current = { offlineMode: true, paymentsAllowed: false, blockedReason: 'payments_disabled' };
    usePaymentStore.setState({
      tenders: [{ method: 'cash', amount: 25_000, cash_received: 25_000 }],
    });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });

    expect(outboxMock.enqueueIntent).not.toHaveBeenCalled();
    expect(result.current.success).toBeNull();
  });
});

describe('payment durability', () => {
  beforeEach(() => {
    seedCartOneItem();
    useCartStore.setState({ offlineOrder: null, printedItemIds: [] });
    checkoutMock.mutateAsync.mockReset();
    fireMock.mutateAsync.mockReset().mockResolvedValue([]);
    offlineGateMock.current = { offlineMode: false, paymentsAllowed: false, blockedReason: null };
    usePaymentStore.setState({ isOpen: true, selectedMethod: 'cash', cashReceivedStr: '25000', tenders: [] });
  });

  it('persists before dispatch, blocks double taps and survives closing during the call', async () => {
    let finish!: (value: unknown) => void;
    checkoutMock.mutateAsync.mockImplementation(() => {
      expect(localStorage.getItem('breakery.payment-attempt.v1')).toContain('pending');
      return new Promise((resolve) => { finish = resolve; });
    });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    let first!: Promise<void>;
    act(() => { first = result.current.handleProcess(); void result.current.handleProcess(); });
    const key = usePaymentStore.getState().idempotencyKey;
    act(() => { result.current.close(); useCartStore.getState().clear(); usePaymentStore.getState().open(); });
    expect(useCartStore.getState().cart.items).toHaveLength(1);
    expect(usePaymentStore.getState().idempotencyKey).toBe(key);
    expect(checkoutMock.mutateAsync).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ order_id: 'o1', order_number: 'P-1', total: 25000, tax_amount: 0, change_given: 0 }); await first; });
    expect(usePaymentStore.getState().attempt?.state).toBe('confirmed');
    act(() => result.current.handleNewOrder());
    expect(useCartStore.getState().cart.items).toEqual([]);
    expect(usePaymentStore.getState().attempt).toBeNull();
  });

  it.each(['40P01', '40001'])('resumes one saved card payment after %s', async (code) => {
    checkoutMock.mutateAsync.mockRejectedValueOnce(Object.assign(new Error('Synthetic'), { details: { code } }));
    usePaymentStore.setState({ selectedMethod: 'card' });
    useCartStore.setState({ pickedUpOrderId: 'syn-order' });
    const mounted = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await mounted.result.current.handleProcess(); });
    expect(mounted.result.current.lastError?.kind).toBe('retryable');
    expect(checkoutMock.mutateAsync).toHaveBeenCalledTimes(1);
    const first = checkoutMock.mutateAsync.mock.calls[0]![0] as unknown;
    expect(first).toMatchObject({ payment: [{ method: 'card', amount: 25000 }],
      context: { pickedUpOrderId: 'syn-order' } });
    mounted.unmount();
    const { readPaymentAttempt } = await import('@/stores/paymentAttempt');
    const recovered = readPaymentAttempt();
    expect(recovered?.state).toBe('unknown');
    expect(recovered?.context.idempotencyKey).toBeTruthy();
    expect(recovered?.context.appendUuid).toBeTruthy();
    expect(first).toMatchObject({ context: recovered?.context });
    const key = 'breakery.payment-attempt.v1';
    for (const field of ['idempotencyKey', 'appendUuid', 'sessionId', 'pickedUpOrderId', 'printedItemIds']) {
      localStorage.setItem(key, JSON.stringify({ ...recovered, context: { ...recovered?.context, [field]: undefined } }));
      expect(() => readPaymentAttempt()).toThrow(/contact a manager/);
    }
    localStorage.setItem(key, JSON.stringify(recovered));
    usePaymentStore.setState({ attempt: recovered, attemptUnsettled: true, isOpen: true });
    useCartStore.setState({ pickedUpOrderId: null, cart: { items: [], order_type: 'take_out' } });
    checkoutMock.mutateAsync.mockResolvedValue({ order_id: 'syn-order', order_number: 'SYN', total: 25000, tax_amount: 0, change_given: 0 });
    const resumed = renderHook(() => usePaymentFlowLogic(), { wrapper });
    act(() => { resumed.result.current.handleRetry(); resumed.result.current.handleRetry(); });
    await waitFor(() => expect(resumed.result.current.success).not.toBeNull());
    expect(checkoutMock.mutateAsync).toHaveBeenCalledTimes(2);
    expect(checkoutMock.mutateAsync.mock.calls[1]![0]).toEqual(first);
  });

  it('replays the exact saved cart and tenders after a lost response and remount', async () => {
    checkoutMock.mutateAsync.mockRejectedValueOnce(new Error('Failed to fetch'));
    const mounted = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await mounted.result.current.handleProcess(); });
    const first = checkoutMock.mutateAsync.mock.calls[0]![0] as unknown;
    mounted.unmount();
    const { readPaymentAttempt } = await import('@/stores/paymentAttempt');
    const recovered = readPaymentAttempt();
    expect(recovered?.state).toBe('unknown');
    usePaymentStore.setState({ attempt: recovered, attemptUnsettled: true, isOpen: true });
    useCartStore.setState({ cart: { items: [], order_type: 'take_out' } });
    checkoutMock.mutateAsync.mockResolvedValue({ order_id: 'o1', order_number: 'P-1', total: 25000, tax_amount: 0, change_given: 0 });
    const resumed = renderHook(() => usePaymentFlowLogic(), { wrapper });
    act(() => { resumed.result.current.handleRetry(); });
    await waitFor(() => expect(resumed.result.current.success).not.toBeNull());
    expect(checkoutMock.mutateAsync.mock.calls[1]![0]).toEqual(first);
    expect(resumed.result.current.success?.orderNumber).toBe('P-1');
  });

  it('does not dispatch when durable storage fails', async () => {
    const original = Storage.prototype.setItem.bind(localStorage);
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'breakery.payment-attempt.v1') throw new DOMException('Storage full', 'QuotaExceededError');
      original.call(this, key, value);
    });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleProcess(); });
    expect(checkoutMock.mutateAsync).not.toHaveBeenCalled();
    expect(usePaymentStore.getState().attempt).toBeNull();
    spy.mockRestore();
  });

  it('queues unsent additions before an offline split payment on an existing local order', async () => {
    offlineGateMock.current = { offlineMode: true, paymentsAllowed: true, blockedReason: null };
    useCartStore.setState({ offlineOrder: { clientUuid: 'root-1', localNumber: 'L-1' }, lockedItemIds: [] });
    const events: string[] = [];
    fireMock.mutateAsync.mockImplementation(() => { events.push('fire'); useCartStore.getState().markLocked(['l1']); return Promise.resolve([]); });
    outboxMock.enqueueIntent.mockImplementation(() => { events.push('payment'); return Promise.resolve(); });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleSplitComplete([{ method: 'cash', amount: 10000 }, { method: 'card', amount: 15000 }]); });
    expect(events).toEqual(['fire', 'payment']);
    expect(usePaymentStore.getState().attempt?.result?.offline).toBe(true);
  });
});

describe('Outstanding partial payment', () => {
  beforeEach(() => { seedCartOneItem(); offlineGateMock.current = { offlineMode: false, paymentsAllowed: true, blockedReason: null }; checkoutMock.mutateAsync.mockReset(); useShiftStore.setState({ current: { id: 'shift', opened_at: '', opening_cash: 0 } }); });
  it('freezes actual tenders and the deferred flag in the durable attempt', async () => {
    useCartStore.setState({ attachedCustomer: { id: 'customer', name: 'Client', lifetime_points: 0 } as never,
      cart: { ...useCartStore.getState().cart, customerId: 'customer' } });
    usePaymentStore.setState({ isOpen: true, tenders: [{ method: 'cash', amount: 10000, cash_received: 10000 }] });
    checkoutMock.mutateAsync.mockResolvedValue({ ok: true, order_id: 'order', order_number: 'P-1', total: 25000, tax_amount: 0,
      change_given: 0, amount_received: 10000, amount_paid: 10000, outstanding_due: 15000, remaining_due: 15000 });
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleOutstanding(); });
    const sent = checkoutMock.mutateAsync.mock.calls[0]?.[0] as { payment: unknown; context: { outstanding: boolean } };
    expect(sent.payment).toEqual([{ method: 'cash', amount: 10000, cash_received: 10000 }]);
    expect(sent.context.outstanding).toBe(true);
    expect(result.current.success).toMatchObject({ outstandingDue: 15000, amountReceived: 10000, amountPaid: 10000 });
    expect(usePaymentStore.getState().attempt?.tenders[0]?.amount).toBe(10000);
  });
  it('does not defer without an identified customer', async () => {
    const { result } = renderHook(() => usePaymentFlowLogic(), { wrapper });
    await act(async () => { await result.current.handleOutstanding(); });
    expect(checkoutMock.mutateAsync).not.toHaveBeenCalled();
  });
});
