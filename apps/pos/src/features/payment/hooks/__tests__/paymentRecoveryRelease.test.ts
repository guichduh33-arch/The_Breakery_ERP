// Après la vérification manager, le ticket suivant ne doit rien garder de l'ancien.
import { afterEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import type { PaymentAttempt } from '@/stores/paymentAttempt';
import { usePaymentStore } from '@/stores/paymentStore';
import { usePaymentFlowLogic } from '../usePaymentFlowLogic';

const mutateAsync = vi.hoisted(() => vi.fn());
vi.mock('../useCheckout', () => ({ useCheckout: () => ({ mutateAsync, isPending: false }) }));
vi.mock('@/features/settings/hooks/useTaxConfig', () => ({ useTaxConfig: () => ({ taxRate: 0.1, taxInclusive: true }) }));
vi.mock('@/features/settings/hooks/useEnabledPaymentMethods', () => ({ useEnabledPaymentMethods: () => new Set(['cash']) }));
vi.mock('@/features/settings/hooks/usePOSPresets', () => ({ usePOSPresets: () => ({ presets: { quickPayments: [] } }) }));
vi.mock('@/features/lan/hooks/useOfflinePaymentGate', () => ({ useOfflinePaymentGate: () => ({ offlineMode: false }) }));
vi.mock('@/features/cart/hooks/useFireToStations', () => ({ useFireToStations: () => ({ mutation: { mutateAsync: vi.fn() }, firableCount: 0 }) }));

afterEach(() => { usePaymentStore.getState().reset(); });

it('a released payment leaves no retry for the next customer', () => {
  usePaymentStore.getState().beginAttempt({
    version: 1, state: 'unknown', customer: null, offline: false, taxRate: 0.1, taxInclusive: true,
    cart: { items: [], order_type: 'take_out' }, tenders: [{ method: 'cash', amount: 25_000 }],
    context: { idempotencyKey: 'k', appendUuid: 'a', sessionId: 's', userId: 'u', pickedUpOrderId: null, orderOrigin: null,
      lockedItemIds: [], printedItemIds: [], appliedPromotions: [] },
  } satisfies PaymentAttempt);
  const client = new QueryClient();
  const { result } = renderHook(() => usePaymentFlowLogic(), {
    wrapper: ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children),
  });
  expect(result.current.lastError?.kind).toBe('retryable');
  // Un règlement bloqué garde sa bannière, donc la sortie par manager, une fois refermé.
  act(() => usePaymentStore.getState().settleAttempt('unknown', true));
  act(() => result.current.handleRetry());
  expect(result.current.lastError?.kind).toBe('fatal');
  act(() => result.current.close());
  expect(result.current.lastError?.kind).toBe('fatal');
  act(() => usePaymentStore.getState().releaseAttempt());
  expect(result.current.lastError).toBeNull();
  act(() => result.current.handleRetry());
  expect(mutateAsync).not.toHaveBeenCalled();
});
