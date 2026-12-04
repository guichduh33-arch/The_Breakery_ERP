// Lot F6-02 (décision D3 de Mamat, 2026-11-30) — la tuile « Gross margin » du
// tableau de bord et le P&L affichent LA MÊME marge brute : gross profit ÷
// revenue de `get_profit_loss`, sur le même jour. Ce test lit le hook réel
// contre une RPC simulée.

import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  pnlMarginPct, shiftIsoDay, useJournalGrossMargin,
} from '@/features/dashboard/hooks/useJournalGrossMargin.js';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc } }));

const BY_DAY: Record<string, { revenue: number; gross: number }> = {
  '2026-11-30': { revenue: 1_000_000, gross: 570_000 },
  '2026-11-29': { revenue: 2_000_000, gross: 1_100_000 },
  '2026-11-23': { revenue: 0, gross: 0 },
};

rpc.mockImplementation((fn: string, args: { p_date_start: string }) => {
  const d = BY_DAY[args.p_date_start] ?? { revenue: 0, gross: 0 };
  return Promise.resolve({
    data: { revenue: { total: d.revenue }, cogs: {}, opex: {}, gross_profit: d.gross, lines: [], period: {} },
    error: null,
    fn,
  });
});

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('useJournalGrossMargin', () => {
  it('shifts calendar days without a timezone', () => {
    expect(shiftIsoDay('2026-12-01', -1)).toBe('2026-11-30');
    expect(shiftIsoDay('2026-11-30', -7)).toBe('2026-11-23');
  });

  it('computes the P&L margin rate, null without revenue', () => {
    expect(pnlMarginPct(undefined)).toBeNull();
  });

  it('reads the P&L of the day, yesterday and D-7 through get_profit_loss', async () => {
    const { result } = renderHook(() => useJournalGrossMargin('2026-11-30', true), { wrapper });
    await waitFor(() => { expect(result.current.vs_yesterday_pt).not.toBeNull(); });
    // 570.000 ÷ 1.000.000 = 57 % — exactement la tuile « Gross margin » du P&L.
    expect(result.current.value).toBeCloseTo(57, 6);
    // Veille : 55 % → +2 pt. J-7 sans revenu : pas de base.
    expect(result.current.vs_yesterday_pt).toBeCloseTo(2, 6);
    expect(result.current.vs_d7_pt).toBeNull();
    expect(rpc.mock.calls.every(([fn]) => fn === 'get_profit_loss_v6')).toBe(true);
  });

  it('sends no request without access', () => {
    rpc.mockClear();
    renderHook(() => useJournalGrossMargin('2026-11-30', false), { wrapper });
    expect(rpc).not.toHaveBeenCalled();
  });
});
