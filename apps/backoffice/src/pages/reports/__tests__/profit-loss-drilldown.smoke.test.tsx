// apps/backoffice/src/pages/reports/__tests__/profit-loss-drilldown.smoke.test.tsx
// Session 32 / Wave 3.D — ProfitLossPage account drill-down smoke test.
//
// T1 : the account code cell is rendered as a <DrilldownLink> whose href
//      points to /accounting/general-ledger with the account_id UUID and
//      start/end query params propagated from the page filter state.
//
// Lot E (campagne Reports 2026-08-15) — le drill-down survit à la migration sur
// le socle Report shell v2 : il vit désormais dans la carte « Lines (per
// account) », et les bornes qu'il propage sont celles du contrôle de période
// unifié.

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ProfitLossPage from '../ProfitLossPage.js';
import { useAuthStore } from '@/stores/authStore.js';

vi.mock('@/features/reports/hooks/useProfitLoss.js', () => ({
  PROFIT_LOSS_QK: ['reports', 'profit-loss'],
  useProfitLoss: () => ({
    data: {
      revenue: { sales: 0, discounts: 0, adjustments: 0, total: 0 },
      cogs:    { production: 0, waste: 0, other: 0, total: 0 },
      gross_profit: 0,
      opex: { salary: 0, rent: 0, utilities: 0, supplies: 0, marketing: 0, maintenance: 0, other: 0, total: 0 },
      operating_profit: 0,
      net_profit: 0,
      lines: [
        {
          account_id:    'acc-xyz',
          code:          '4100',
          name:          'Sales Revenue',
          debit:         0,
          credit:        100000,
          balance:       100000,
          account_class: 4,
        },
      ],
      period: { start: '2026-05-01', end: '2026-05-26', section_id: null },
    },
    isLoading: false,
    error: null,
  }),
}));

class StubResizeObserver {
  observe()    { /* no-op */ }
  unobserve()  { /* no-op */ }
  disconnect() { /* no-op */ }
}
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true, writable: true, value: StubResizeObserver,
});

// Lot F2 : les liens vers le grand livre exigent `accounting.gl.read`.
function renderPage(permissions: string[] = ['accounting.gl.read']) {
  useAuthStore.setState({ permissions: permissions });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/backoffice/reports/profit-loss?start=2026-05-01&end=2026-05-26']}>
        <ProfitLossPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ProfitLossPage drilldown', () => {
  it('T1 wraps account code cell with DrilldownLink to /accounting/general-ledger?account_id=', () => {
    renderPage();
    const detail = screen.getByTestId('pnl-account-detail');
    const link = within(detail).getByRole('link', { name: /4100/ });
    const href = link.getAttribute('href') ?? '';
    expect(href).toContain('/accounting/general-ledger');
    expect(href).toContain('account_id=acc-xyz');
    expect(href).toMatch(/[?&]start=\d{4}-\d{2}-\d{2}/);
    expect(href).toMatch(/[?&]end=\d{4}-\d{2}-\d{2}/);
  });

  // Lot F2 (audit Finance) — le poste nomme ses comptes, chacun lié au grand livre.
  it('T2 a statement item lists its accounts, each linked to the general ledger', () => {
    renderPage();
    const sales = screen.getByTestId('pnl-item-revenue.sales');
    expect(within(sales).getByRole('link', { name: '4100' }).getAttribute('href'))
      .toBe('/backoffice/accounting/general-ledger?account_id=acc-xyz&start=2026-05-01&end=2026-05-26');
    // Un poste sans compte sur la période n'invente aucun lien.
    expect(within(screen.getByTestId('pnl-item-opex.rent')).queryByRole('link')).toBeNull();
  });

  it('T3 without accounting.gl.read the codes stay text, never a link that bounces', () => {
    renderPage([]);
    expect(within(screen.getByTestId('pnl-item-revenue.sales')).getByText('4100').closest('a')).toBeNull();
    expect(within(screen.getByTestId('pnl-account-detail')).queryByRole('link')).toBeNull();
  });

  // Lot F8-09 (audit Finance 2026-11-30) : cinq agrégats nuls ne dessinent pas
  // d'axe gradué de Rp 0 à Rp 0 — une phrase le dit.
  it('T4 an all-zero period replaces the chart with a sentence', () => {
    renderPage();
    const card = screen.getByTestId('chart-pnl-shape');
    expect(within(card).getByTestId('chart-pnl-zero')).toHaveTextContent('No revenue, cost or expense was posted');
    expect(within(card).queryByRole('img')).toBeNull();
  });
});
