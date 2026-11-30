// Lot F8 (audit Finance 2026-11-30) — panneau d'analyse des coffres.
//   F8-04 : un échec n'est pas un panneau qui disparaît en silence.
//   F8-01 : les montants passent par le helper commun (`Rp 1.250.000`).

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CashAnalysisPanel } from '../components/CashAnalysisPanel.js';

const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));

function renderPanel(): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CashAnalysisPanel start="2026-11-01" end="2026-11-30" />
    </QueryClientProvider>,
  );
}

beforeEach(() => { state.rpc.mockReset(); });

describe('CashAnalysisPanel', () => {
  it('a failure shows the error banner with a retry, never an empty panel', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    renderPanel();
    expect(await screen.findByTestId('cash-analysis-error')).toHaveAttribute('role', 'alert');
    expect(screen.queryByText('No petty-cash expenses in this period.')).toBeNull();
    state.rpc.mockResolvedValue({
      data: { revenue_by_shift: [], top_petty_categories: [], deposits_total: 0, boss_withdrawals_total: 0 },
      error: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No petty-cash expenses in this period.')).toBeInTheDocument();
  });

  it('renders amounts with the shared currency format', async () => {
    state.rpc.mockResolvedValue({
      data: {
        revenue_by_shift: [],
        top_petty_categories: [{ category: 'Gas', total: 1250000, occurrences: 3 }],
        deposits_total: 5000000,
        boss_withdrawals_total: 0,
      },
      error: null,
    });
    renderPanel();
    expect(await screen.findByText('Rp 1.250.000')).toBeInTheDocument();
    expect(screen.getByText('Rp 5.000.000')).toBeInTheDocument();
  });
});
