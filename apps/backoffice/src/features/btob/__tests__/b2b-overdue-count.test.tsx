// apps/backoffice/src/features/btob/__tests__/b2b-overdue-count.test.tsx
//
// Revue 2026-12-16 M13 : le compteur « Overdue » est compté serveur sur la
// même population que get_ar_aging_v2 — reste dû > 0 ET statut b2b_pending.

import { describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const calls = vi.hoisted(() => [] as [string, ...unknown[]][]);

vi.mock('@/lib/supabase.js', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'gt', 'eq', 'or']) {
    chain[m] = (...args: unknown[]) => { calls.push([m, ...args]); return chain; };
  }
  chain.then = (cb: (v: { count: number; error: null }) => unknown) => Promise.resolve({ count: 4, error: null }).then(cb);
  return { supabase: { from: (table: string) => { calls.push(['from', table]); return chain; } } };
});

import { useB2bOverdueCount } from '../hooks/useB2bOverdue.js';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('useB2bOverdueCount', () => {
  it('counts only open b2b_pending invoices with an amount still due', async () => {
    const { result } = renderHook(() => useB2bOverdueCount('and(customer_id.in.(x),invoice_date.lt."y")'), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(4));
    expect(calls).toContainEqual(['from', 'view_b2b_invoices']);
    expect(calls).toContainEqual(['gt', 'outstanding', 0]);
    expect(calls).toContainEqual(['eq', 'order_status', 'b2b_pending']);
  });

  it('does not query while the customer terms are unknown', () => {
    calls.length = 0;
    const { result } = renderHook(() => useB2bOverdueCount(null), { wrapper });
    expect(result.current.fetchStatus).toBe('idle');
    expect(calls).toHaveLength(0);
  });
});
