// apps/backoffice/src/features/dashboard/components/__tests__/dashboardKpiStrip.test.tsx
//
// Écran 1c — la bande KPI et les DEUX états où une comparaison n'a pas d'objet.
//
//  · La journée n'a pas commencé (couvert par `hasNoSalesYetToday`).
//  · La journée a vendu, mais la période COMPARÉE était vide. Le RPC répond
//    alors `null` sur les six comparaisons du créneau et la bande alignait six
//    tirets — indiscernables d'une panne. Ces comparaisons restent masquées.
//
// Le test porte sur ce que le lecteur VOIT : la présence ou l'absence des
// libellés de période (« yest », « D-7 »), sans paragraphe explicatif ajouté.

import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { DashboardKpiStrip } from '../DashboardKpiStrip.js';
import type { DashboardKpis } from '../../hooks/useDashboardOverview.js';

function wrap(ui: React.ReactNode) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

afterEach(cleanup);

/** Journée pleine, les deux bases de comparaison existent. */
function kpisWith(
  vsYesterday: number | null,
  vsD7: number | null,
): DashboardKpis {
  const d = (value: number) => ({ value, vs_yesterday: vsYesterday, vs_d7: vsD7 });
  return {
    net_revenue: d(8_420_000),
    orders:      d(46),
    customers:   d(31),
    items_sold:  d(118),
    avg_basket:  d(183_000),
    gross_margin: {
      value: 61.4,
      vs_yesterday_pt: vsYesterday,
      vs_d7_pt: vsD7,
      basis: 'current_cost_price',
      cost_coverage_pct: 92.5,
    },
    cash_on_hand: { value: 2_100_000, drawer: 900_000, safe: 1_200_000, wallets: [] },
  };
}

describe('DashboardKpiStrip — comparisons with no baseline', () => {
  it('renders both comparisons when both baselines exist', () => {
    wrap(<DashboardKpiStrip kpis={kpisWith(4.2, -1.8)} isLoading={false} />);
    expect(screen.getAllByText('yest')).toHaveLength(6);
    expect(screen.getAllByText('D-7')).toHaveLength(6);
    expect(screen.queryByTestId('no-baseline')).not.toBeInTheDocument();
  });

  it('hides yesterday comparisons without adding a paragraph when yesterday was empty', () => {
    wrap(<DashboardKpiStrip kpis={kpisWith(null, -1.8)} isLoading={false} />);
    expect(screen.queryByText('yest')).not.toBeInTheDocument();
    expect(screen.getAllByText('D-7')).toHaveLength(6);
    expect(screen.queryByText(/No sales yesterday/i)).not.toBeInTheDocument();
  });

  it('hides both comparison periods without adding a paragraph when no baseline exists', () => {
    wrap(<DashboardKpiStrip kpis={kpisWith(null, null)} isLoading={false} />);
    expect(screen.queryByText('yest')).not.toBeInTheDocument();
    expect(screen.queryByText('D-7')).not.toBeInTheDocument();
    expect(screen.queryByText(/yesterday or on the same weekday last week/i)).not.toBeInTheDocument();
  });

  it('keeps the dash of a SINGLE measure without a baseline', () => {
    // La marge n'a pas de base (net négatif la veille) mais les cinq autres en
    // ont une : la colonne reste, seule la marge affiche son tiret.
    const kpis = kpisWith(4.2, -1.8);
    kpis.gross_margin.vs_yesterday_pt = null;
    wrap(<DashboardKpiStrip kpis={kpis} isLoading={false} />);
    expect(screen.getAllByText('yest')).toHaveLength(6);
    expect(screen.queryByTestId('no-baseline')).not.toBeInTheDocument();
  });

  it('shows no comparison and no baseline note before the day has started', () => {
    const kpis = kpisWith(null, null);
    kpis.orders.value = 0;
    wrap(<DashboardKpiStrip kpis={kpis} isLoading={false} />);
    expect(screen.getByTestId('no-sales-yet')).toBeInTheDocument();
    // La mention d'ouverture couvre déjà le cas : la doubler serait le mur en gris.
    expect(screen.queryByTestId('no-baseline')).not.toBeInTheDocument();
  });

  it('labels closed-shift cash without rendering a hidden drawer split', () => {
    const kpis = kpisWith(null, null);
    kpis.cash_on_hand = { value: 2_100_000, drawer: null, safe: null, wallets: [], is_derived: false };
    wrap(<DashboardKpiStrip kpis={kpis} isLoading={false} />);
    expect(screen.getByText('Closed-shift cash balances')).toBeInTheDocument();
    expect(screen.queryByText(/drawer .*outside drawer/)).not.toBeInTheDocument();
  });

  // `safe` du payload = tous les coffres moins le tiroir ouvert, pas le compte
  // 11101 : le libellé dit « outside drawer » depuis que le coffre a son compte.
  it('labels the non-drawer share as outside drawer, not safe', () => {
    const kpis = kpisWith(null, null);
    kpis.cash_on_hand = { value: 2_100_000, drawer: 900_000, safe: 1_200_000, wallets: [], is_derived: true };
    wrap(<DashboardKpiStrip kpis={kpis} isLoading={false} />);
    expect(screen.getByText(/drawer .*· outside drawer /)).toBeInTheDocument();
    expect(screen.queryByText(/· safe /)).not.toBeInTheDocument();
  });
});

it('hides restricted margin values and comparisons even when residual numbers exist', () => {
  const kpis = kpisWith(4.2, -1.8);
  kpis.gross_margin.restricted = true;
  wrap(<DashboardKpiStrip kpis={kpis} isLoading={false} />);
  const margin = screen.getByTestId('kpi-gross-margin');
  expect(margin).toHaveTextContent(/restricted/i);
  expect(margin).toHaveTextContent('—');
  expect(margin).not.toHaveTextContent('61,4');
  expect(margin).not.toHaveTextContent('yest');
  expect(margin).not.toHaveTextContent('D-7');
});
