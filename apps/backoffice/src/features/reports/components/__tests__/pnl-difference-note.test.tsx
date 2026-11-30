// Lot F6-02 (décision D3 de Mamat, 2026-11-30) — un écran qui affiche une
// marge ou une charge homonyme de celle du P&L nomme sa base et chiffre
// l'écart, avec un lien vers le P&L de la même période.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/authStore.js';
import { PnlDifferenceNote, pnlGap } from '../PnlDifferenceNote.js';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc } }));

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({
    data: { revenue: { total: 10_000_000 }, cogs: {}, opex: { total: 2_000_000 }, gross_profit: 5_800_000, lines: [], period: {} },
    error: null,
  });
  useAuthStore.setState({
    user: { id: 'u-1', full_name: 'Reader', role_code: 'MANAGER', employee_code: 'E1' },
    permissions: ['reports.financial.read', 'reports.statements.read'],
  });
});

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PnlDifferenceNote
          testId="note"
          thisLabel="Margin at current cost"
          thisValue={6_100_000}
          pnlLabel="P&L gross profit"
          pick={(p) => p.gross_profit}
          start="2026-11-01"
          end="2026-11-30"
          reason="Different cost basis."
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PnlDifferenceNote', () => {
  it('computes the gap as this screen minus the P&L', () => {
    expect(pnlGap(6_100_000, 5_800_000)).toBe(300_000);
    expect(pnlGap(1_000, 1_250)).toBe(-250);
  });

  it('names both figures, the gap, and links to the P&L of the same period', async () => {
    show();
    const gap = await screen.findByTestId('note-gap');
    expect(gap).toHaveTextContent('Margin at current cost');
    expect(gap).toHaveTextContent('P&L gross profit');
    expect(gap.textContent).toMatch(/difference.*300\.000/);
    expect(screen.getByTestId('note')).toHaveTextContent('Why this differs from P&L');
    expect(screen.getByTestId('note-link').getAttribute('href'))
      .toBe('/backoffice/finance/profit-loss?start=2026-11-01&end=2026-11-30');
    expect(rpc).toHaveBeenCalledWith('get_profit_loss_v5', { p_date_start: '2026-11-01', p_date_end: '2026-11-30' });
  });

  it('keeps the explanation but neither reads nor links the P&L without access', () => {
    useAuthStore.setState({ permissions: ['reports.financial.read'] });
    show();
    expect(screen.getByTestId('note')).toHaveTextContent('Different cost basis.');
    expect(screen.queryByTestId('note-link')).toBeNull();
    expect(screen.queryByTestId('note-gap')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});
