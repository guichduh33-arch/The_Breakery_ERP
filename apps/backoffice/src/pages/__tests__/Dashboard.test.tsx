// apps/backoffice/src/pages/__tests__/Dashboard.test.tsx
//
// Écran 1c — tests de la page (enveloppe get_dashboard_overview_v9).
// La prop `data` désactive le hook agrégat ET les trois panneaux : aucun réseau.

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toLocalDateStr } from '@breakery/domain';
import type { PermissionCode } from '@breakery/supabase';

import DashboardPage from '@/pages/Dashboard.js';
import { useAuthStore } from '@/stores/authStore.js';
import type { DashboardOverview } from '@/features/dashboard/hooks/useDashboardOverview.js';
import { resetJournalMargin } from '@/features/dashboard/__tests__/journalMarginMock.js';

// Lot F6-02 (D3) : marge du P&L remplacée par un état de test (aucun réseau).
vi.mock('@/features/dashboard/hooks/useJournalGrossMargin.js', async () =>
  (await import('@/features/dashboard/__tests__/journalMarginMock.js')).journalMarginModule());

// Précharger les vrais graphes lazy avant les assertions : transformer recharts
// à froid sous la charge de la suite dépassait le délai de findByText.
// Ne pas les mocker : les tests vérifient leurs états vides et leurs erreurs.
// Le délai du hook absorbe la transformation sous la charge de la suite complète.
beforeAll(async () => {
  await Promise.all([
    import('@/features/dashboard/components/RevenueTrendChart.js'),
    import('@/features/dashboard/components/HourlySalesChart.js'),
  ]);
}, 90_000);

beforeEach(() => {
  cleanup();
  resetJournalMargin();
  useAuthStore.setState({
    user: { id: 'u-1', full_name: 'Mamat', role_code: 'OWNER', employee_code: 'E1' },
    sessionToken: 'tok',
    permissions: [],
    isAuthenticated: true,
    isLoading: false,
    error: null,
  });
});

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

function overviewFixture(over: Partial<DashboardOverview> = {}): DashboardOverview {
  return {
    kpis: {
      net_revenue:  { value: 8_420_000, vs_yesterday: 12.4, vs_d7: 6.1 },
      orders:       { value: 247, vs_yesterday: 8.3, vs_d7: -2 },
      customers:    { value: 189, vs_yesterday: 4.4, vs_d7: -1.2 },
      items_sold:   { value: 1_084, vs_yesterday: 5.2, vs_d7: 1.1 },
      avg_basket:   { value: 34_100, vs_yesterday: 3.8, vs_d7: 9.4 },
      gross_margin: {
        value: 61.8, vs_yesterday_pt: -1.4, vs_d7_pt: 0,
        basis: 'current_cost_price', cost_coverage_pct: 87.5,
      },
      cash_on_hand: {
        value: 3_170_000, drawer: 1_840_000, safe: 1_330_000, is_derived: true,
        wallets: [{ code: '1110', name: 'Undeposited funds', balance: 3_170_000 }],
      },
    },
    revenue_30d: Array.from({ length: 30 }, (_, i) => ({
      date: `2026-07-${String(i + 1).padStart(2, '0')}`,
      net: (i + 1) * 10_000,
      prev_net: i * 9_000,
    })),
    revenue_30d_summary: { total: 231_400_000, prev_total: 211_900_000, delta_pct: 9.2 },
    hourly_sales: Array.from({ length: 12 }, (_, i) => ({
      hour: 6 + i, today: (i + 1) * 1_000, last_week: i * 900,
    })),
    hourly_peak: { from_hour: 7, to_hour: 9, share_pct: 34 },
    revenue_share: [
      { order_type: 'dine_in',  gross: 3_700_000, order_count: 90, share_pct: 44 },
      { order_type: 'take_out', gross: 2_440_000, order_count: 80, share_pct: 29 },
      { order_type: 'b2b',      gross: 842_000,   order_count: 4,  share_pct: 10 },
    ],
    payments: {
      lines: [
        { method: 'qris', amount: 3_450_000, count: 100, share_pct: 41 },
        { method: 'cash', amount: 3_200_000, count: 90,  share_pct: 38 },
      ],
      total: 8_420_000,
      cash_expected_drawer: 1_840_000,
    },
    cost_mtd: {
      cogs_total: 71_200_000, opex_total: 46_800_000, sales_mtd: 209_000_000,
      cogs_pct_of_sales: 34.1, opex_pct_of_sales: 22.4,
      total: 118_000_000, cost_per_basket: 19_100,
      lines: [
        { account_code: '5100', account_name: 'Flour & grains', family: 'cogs', amount: 24_600_000, mom_delta_pct: -2.1 },
        { account_code: '6200', account_name: 'Salaries',       family: 'opex', amount: 28_500_000, mom_delta_pct: 0 },
      ],
    },
    generated_at: '2026-08-06T09:42:00Z',
    ...over,
  };
}

/**
 * Le rôle de test n'a AUCUNE permission par défaut (`beforeEach`) : les tuiles
 * sortent donc inertes tant qu'on n'accorde rien, ce qui est aussi le
 * comportement attendu d'un rôle sans droit sur l'écran visé.
 */
function grant(...codes: PermissionCode[]): void {
  useAuthStore.setState({ permissions: codes });
}

/** Jour métier du poste — la même source que celle lue par la bande KPI. */
const TODAY = toLocalDateStr(new Date());

function renderWith(o: DashboardOverview | null, extra: Partial<{ isLoading: boolean; error: Error | null; refetch: () => void }> = {}) {
  return wrap(
    <DashboardPage
      data={{
        data: o,
        isLoading: extra.isLoading ?? false,
        error: extra.error ?? null,
        refetch: extra.refetch ?? vi.fn(),
      }}
    />,
  );
}

describe('DashboardPage — écran 1c', () => {
  it('keeps four primary measures and preserves secondary drill-downs', () => {
    grant('reports.sales.read');
    renderWith(overviewFixture());
    const primary = within(screen.getByTestId('dashboard-kpi-row'));
    const secondary = within(screen.getByTestId('dashboard-secondary-kpis'));
    for (const id of ['net-revenue', 'orders', 'gross-margin', 'cash-on-hand']) {
      expect(primary.getByTestId(`kpi-${id}`)).toBeInTheDocument();
    }
    for (const id of ['customers', 'items-sold', 'avg-basket']) {
      expect(primary.queryByTestId(`kpi-${id}`)).not.toBeInTheDocument();
      expect(secondary.getByTestId(`kpi-${id}`)).toBeInTheDocument();
    }
    expect(secondary.getByTestId('kpi-avg-basket').tagName).toBe('A');
    expect(screen.queryByTestId('gross-margin-basis')).not.toBeInTheDocument();
  });

  it('keeps operational panels together above the secondary figures', () => {
    renderWith(overviewFixture());
    const floor = screen.getByRole('region', { name: 'On the floor' });
    expect(within(floor).getByTestId('card-open-orders')).toBeInTheDocument();
    expect(within(floor).getByTestId('card-display-stock')).toBeInTheDocument();
    expect(floor.compareDocumentPosition(screen.getByTestId('dashboard-secondary-kpis'))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders the "Today · <date>" title and the six KPI labels', () => {
    renderWith(overviewFixture());
    expect(screen.getByRole('heading', { level: 1, name: /^Today · / })).toBeInTheDocument();
    for (const label of ['Net revenue', 'Orders', 'Items sold', 'Avg basket', 'Gross margin', 'Cash on hand']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('renders both comparisons on a KPI tile', () => {
    renderWith(overviewFixture());
    const tile = screen.getByTestId('kpi-net-revenue');
    expect(tile).toHaveTextContent('12,4%');
    expect(tile).toHaveTextContent('yest');
    expect(tile).toHaveTextContent('6,1%');
    expect(tile).toHaveTextContent('D-7');
  });

  // Régression : la refonte 1c a supprimé ce compteur en silence, parce que rien
  // ne le lisait. Le test existe pour que la prochaine disparition soit bruyante.
  it('renders the customers counter alongside orders', () => {
    renderWith(overviewFixture());
    const tile = screen.getByTestId('kpi-customers');
    expect(tile).toHaveTextContent('189');
    expect(tile).toHaveTextContent('4,4%');
  });

  it('renders the gross margin in POINTS, never as a relative change', () => {
    grant('reports.financial.read', 'reports.statements.read');
    resetJournalMargin({ hasJournal: false }); // estimation : ses comparaisons
    renderWith(overviewFixture());
    // 1,4pt, pas 1,4% : comparer deux taux en relatif est le rapport faux type.
    expect(screen.getByTestId('kpi-gross-margin')).toHaveTextContent('1,4pt');
  });

  it('keeps the gross-margin figure without the explanatory paragraph', () => {
    grant('reports.financial.read', 'reports.statements.read');
    renderWith(overviewFixture());
    // Session clôturée : le P&L (57,0 % du mock) remplace l'estimation (61,8 %).
    expect(screen.getByTestId('kpi-gross-margin')).toHaveTextContent('57,0%');
    expect(screen.getByTestId('kpi-gross-margin')).not.toHaveTextContent('61,8');
    expect(screen.queryByText(/Gross margin uses the current cost price/i)).not.toBeInTheDocument();
  });

  it('renders a dash and says "restricted" when the cash block is gated', () => {
    const o = overviewFixture();
    o.kpis.cash_on_hand = { value: null, restricted: true, wallets: [] };
    renderWith(o);
    const tile = screen.getByTestId('kpi-cash-on-hand');
    expect(tile).toHaveTextContent('—');
    expect(tile).toHaveTextContent(/restricted/i);
  });

  it('renders a dash — never a zero — when a comparison has no base', () => {
    const o = overviewFixture();
    o.kpis.orders = { value: 12, vs_yesterday: null, vs_d7: null };
    renderWith(o);
    expect(screen.getByTestId('kpi-orders')).toHaveTextContent('—');
  });

  // Le squelette compte autant de tuiles que la bande en rendra : un squelette
  // plus court fait sauter la grille au premier octet reçu.
  it('renders 7 skeleton tiles while loading', () => {
    renderWith(null, { isLoading: true });
    expect(screen.getAllByTestId('kpi-skeleton')).toHaveLength(7);
  });

  it('renders the error banner on a generic error', () => {
    renderWith(null, { error: new Error('rpc_failed') });
    expect(screen.getByTestId('dashboard-error')).toHaveTextContent(/rpc_failed/);
  });

  // Le défaut que ce bloc verrouille : la bande restait en squelette pulsant
  // pendant que quatre composants affirmaient « aucune vente aujourd'hui ».
  // Quatre assertions factuelles fausses contre une alerte — un gérant qui lit
  // ça à 15 h ne conclut pas « le réseau a lâché », il conclut « la caisse est
  // tombée ». Un « 0 » et un « je ne sais pas » ne sont pas la même phrase.
  describe('on a generic error, the page never asserts a fact it does not have', () => {
    const boom = (): { error: Error } => ({ error: new Error('rpc_failed') });

    it('stops pretending to load: no skeleton survives once loading is over', () => {
      renderWith(null, boom());
      expect(screen.queryByTestId('kpi-skeleton')).not.toBeInTheDocument();
      expect(screen.getAllByTestId('kpi-unavailable')).toHaveLength(7);
    });

    it('renders dashes, never zeros, in the KPI strip', () => {
      renderWith(null, boom());
      const strip = screen.getByTestId('dashboard-kpi-row');
      expect(strip).toHaveTextContent('—');
      expect(strip.textContent).not.toMatch(/\bRp\s*0\b/);
    });

    it('never claims there were no sales', () => {
      renderWith(null, boom());
      expect(screen.queryByText(/no sales today yet/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/no revenue data/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/no sale recorded today/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/no peak yet today/i)).not.toBeInTheDocument();
    });

    it('offers a way back: the banner carries a retry control', () => {
      const refetch = vi.fn();
      renderWith(null, { ...boom(), refetch });
      fireEvent.click(within(screen.getByTestId('dashboard-error')).getByRole('button', { name: /retry/i }));
      expect(refetch).toHaveBeenCalledTimes(1);
    });
  });

  it('renders the restricted state (no KPI row, no alert) on permission denied', () => {
    const err = Object.assign(new Error('permission denied: reports.read required'), { code: '42501' });
    renderWith(null, { error: err });
    expect(screen.getByTestId('dashboard-restricted')).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-kpi-row')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('calls refetch when the refresh control is clicked', () => {
    const refetch = vi.fn();
    renderWith(overviewFixture(), { refetch });
    fireEvent.click(screen.getByRole('button', { name: /Refresh dashboard/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  // Le défaut que ce bloc verrouille (audit /impeccable 2026-08-13, P2-4) : le
  // seul témoin d'un rafraîchissement en cours était la ROTATION de l'icône,
  // que `motion-reduce:animate-none` éteint. Un utilisateur en mouvement réduit
  // cliquait donc dans le vide et recliquait. Le témoin doit être STATIQUE, donc
  // lisible quel que soit le réglage de mouvement — une classe CSS ne se teste
  // pas, un état désactivé et un libellé se testent.
  describe('le rafraîchissement se signale sans mouvement', () => {
    it('désactive le contrôle et nomme son état pendant le chargement', () => {
      const refetch = vi.fn();
      renderWith(null, { isLoading: true, refetch });

      const btn = screen.getByRole('button', { name: /Refreshing dashboard/i });
      expect(btn).toBeDisabled();
      fireEvent.click(btn);
      expect(refetch).not.toHaveBeenCalled();
    });

    it('remplace « Last sync » par un libellé porteur, pas par une heure figée', () => {
      renderWith(null, { isLoading: true });
      // Le sous-titre est le parent direct du contrôle — le viser par là évite
      // de dépendre d'un testid ajouté pour le seul confort du test.
      const subtitle = screen.getByRole('button', { name: /Refreshing dashboard/i }).parentElement;
      expect(subtitle).toHaveTextContent('Refreshing…');
      expect(subtitle).not.toHaveTextContent('Last sync');
    });

    it('rend le contrôle au repos dès que les chiffres sont là', () => {
      renderWith(overviewFixture());
      const btn = screen.getByRole('button', { name: /Refresh dashboard/i });
      expect(btn).toBeEnabled();
      expect(btn.parentElement).toHaveTextContent('Last sync');
      expect(btn.parentElement).not.toHaveTextContent('Refreshing…');
    });
  });

  it('renders the four detail cards with their data', () => {
    grant('reports.financial.read');
    renderWith(overviewFixture());
    expect(screen.getByTestId('card-open-orders')).toBeInTheDocument();
    expect(screen.getByTestId('card-display-stock')).toBeInTheDocument();
    expect(screen.getByTestId('card-cost-mtd')).toHaveTextContent('Flour & grains');
    const share = screen.getByTestId('card-revenue-share');
    expect(share).toHaveTextContent('Dine-in');
    expect(share).toHaveTextContent('QRIS');
    expect(share).toHaveTextContent(/Cash expected in drawer/i);
  });

  it('renders the 30-day comparison and the hourly peak in the chart headers', () => {
    renderWith(overviewFixture());
    expect(screen.getAllByText(/9,2%/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Peak 07:00–09:00/)).toBeInTheDocument();
  });

  // Les deux états vides des graphes vivent DANS les composants `lazy` : ils
  // n'existent qu'après résolution du chunk `charts`, d'où le `findByText`.
  // Les deux autres sont rendus par la page elle-même, hors Suspense.
  it('renders empty states rather than zeros when the day has no activity', async () => {
    const o = overviewFixture({
      revenue_30d: Array.from({ length: 30 }, (_, i) => ({
        date: `2026-07-${String(i + 1).padStart(2, '0')}`, net: 0, prev_net: 0,
      })),
      hourly_sales: Array.from({ length: 12 }, (_, i) => ({ hour: 6 + i, today: 0, last_week: 0 })),
      hourly_peak: null,
      revenue_share: [],
      payments: { lines: [], total: 0, cash_expected_drawer: 0 },
    });
    renderWith(o);
    // Les deux états vides vivent DANS les graphes chargés à la demande, d'où
    // le `findByText` : même préchargés (cf. `beforeAll`), ils passent par une
    // frontière `Suspense`, donc par une microtâche. Le délai explicite reste
    // en ceinture — il ne coûte RIEN au cas passant, `findBy` rendant la main
    // dès que le nœud paraît ; il ne borne que l'échec.
    expect(await screen.findByText(/No revenue data/i, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByText(/No sales today yet/i, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/No sale recorded today/i)).toBeInTheDocument();
    expect(screen.getByText(/No peak yet today/i)).toBeInTheDocument();
  });
});

// Le défaut que ce bloc verrouille : sept chiffres exacts et aucun moyen de les
// vérifier. Un gérant qui doute d'un CA doit pouvoir remonter à la page qui le
// porte — et y retrouver LA MÊME journée, sinon le lien ne prouve rien.
describe('DashboardPage — un chiffre remonte à son origine', () => {
  function href(testId: string): string | null {
    return screen.getByTestId(testId).getAttribute('href');
  }

  it('sends each wired tile to the page that carries its measure, on its own window', () => {
    grant('reports.sales.read', 'orders.read', 'accounting.cash.read');
    renderWith(overviewFixture());

    expect(href('kpi-net-revenue'))
      .toBe(`/backoffice/reports/daily-sales?start=${TODAY}&end=${TODAY}`);
    expect(href('kpi-orders')).toBe(`/backoffice/orders?start=${TODAY}&end=${TODAY}`);
    expect(href('kpi-items-sold'))
      .toBe(`/backoffice/reports/sales-by-category?start=${TODAY}&end=${TODAY}`);
    expect(href('kpi-avg-basket'))
      .toBe(`/backoffice/reports/daily-sales?start=${TODAY}&end=${TODAY}`);
    // Un solde, pas un flux : aucune fenêtre à transmettre.
    expect(href('kpi-cash-on-hand')).toBe('/backoffice/accounting/cash');
  });

  // La tuile sans cible FIDÈLE reste muette. « Customers » compte les
  // acheteurs distincts d'une journée, qu'aucun écran ne liste. « Gross margin »
  // sans accès au P&L reste muette aussi (lien D3 : dashboardKpiStrip.test).
  it('leaves a tile inert rather than pointing it at a different number', () => {
    grant('reports.sales.read', 'orders.read', 'accounting.cash.read');
    renderWith(overviewFixture());

    expect(screen.getByTestId('kpi-customers').tagName).not.toBe('A');
    expect(screen.getByTestId('kpi-gross-margin').tagName).not.toBe('A');
  });

  // Sans ce filtre, la tuile mènerait à un `PermissionGate` qui renvoie sur
  // /backoffice : un aller-retour qui ressemble à une panne.
  it('does not offer a link the role cannot open', () => {
    grant('orders.read');
    renderWith(overviewFixture());

    expect(screen.getByTestId('kpi-orders').tagName).toBe('A');
    expect(screen.getByTestId('kpi-net-revenue').tagName).not.toBe('A');
    expect(screen.getByTestId('kpi-cash-on-hand').tagName).not.toBe('A');
  });

  // Le bloc trésorerie restreint rend déjà « — » : un lien sur un tiret
  // promettrait un détail qu'on n'a pas le droit de lire.
  it('keeps the cash tile inert when the cash block is gated', () => {
    grant('accounting.cash.read');
    const o = overviewFixture();
    o.kpis.cash_on_hand = { value: null, restricted: true, wallets: [] };
    renderWith(o);

    expect(screen.getByTestId('kpi-cash-on-hand').tagName).not.toBe('A');
  });

  it('names its destination for a screen reader without hiding the figure', () => {
    grant('reports.sales.read');
    renderWith(overviewFixture());

    const tile = screen.getByTestId('kpi-net-revenue');
    expect(tile).toHaveTextContent(/Open Daily Sales for today/i);
    expect(tile).toHaveTextContent('Net revenue');
    expect(tile.getAttribute('aria-label')).toBeNull();
  });

  // La fenêtre du lien vient des dates DÉJÀ tracées, pas d'un intervalle
  // recalculé côté client qui pourrait diverger de la courbe affichée.
  it('sends the 30-day chart to the same window it plots', () => {
    grant('reports.sales.read');
    renderWith(overviewFixture());

    expect(screen.getByTestId('revenue-30d-link').getAttribute('href'))
      .toBe('/backoffice/reports/daily-sales?start=2026-07-01&end=2026-07-30');
  });
});

// Le défaut que ce bloc verrouille : à 07:10, la bande affichait sept
// « ▼ down 100,0% versus yest ». Arithmétiquement exact, métier faux — la
// journée n'a pas chuté, elle n'a pas commencé. Un gérant qui ouvre la page à
// l'aube lit un mur rouge et cherche une panne qui n'existe pas.
describe('DashboardPage — la journée n\'a pas commencé', () => {
  function freshDay(): DashboardOverview {
    const o = overviewFixture();
    o.kpis.net_revenue = { value: 0, vs_yesterday: -100, vs_d7: -100 };
    o.kpis.orders      = { value: 0, vs_yesterday: -100, vs_d7: -100 };
    o.kpis.customers   = { value: 0, vs_yesterday: -100, vs_d7: -100 };
    o.kpis.items_sold  = { value: 0, vs_yesterday: -100, vs_d7: -100 };
    o.kpis.avg_basket  = { value: null, vs_yesterday: null, vs_d7: null };
    o.kpis.gross_margin = {
      value: null, vs_yesterday_pt: null, vs_d7_pt: null,
      basis: 'current_cost_price', cost_coverage_pct: null,
    };
    return o;
  }

  it('drops the comparisons instead of painting a wall of -100%', () => {
    renderWith(freshDay());

    const strip = screen.getByTestId('dashboard-kpi-row');
    expect(strip).not.toHaveTextContent('100,0%');
    expect(strip).not.toHaveTextContent('yest');
    expect(strip).not.toHaveTextContent('D-7');
  });

  it('says why, once, instead of leaving seven blanks to guess', () => {
    renderWith(freshDay());

    const note = screen.getByTestId('no-sales-yet');
    expect(note).toHaveTextContent(/No sales recorded yet today/i);
    expect(note).toHaveTextContent(/comparisons resume with the first sale/i);
  });

  it('still shows the figures — the tiles go quiet, not empty', () => {
    renderWith(freshDay());

    expect(screen.getByTestId('kpi-orders')).toHaveTextContent('0');
    // La trésorerie est un solde : elle survit à une journée sans vente.
    expect(screen.getByTestId('kpi-cash-on-hand')).toHaveTextContent(/drawer/i);
  });

  it('says nothing on a day that has sales', () => {
    renderWith(overviewFixture());

    expect(screen.queryByTestId('no-sales-yet')).not.toBeInTheDocument();
    expect(screen.getByTestId('kpi-orders')).toHaveTextContent('yest');
  });

  // `null` veut dire « on ne sait pas », jamais « zéro » : confondre les deux
  // rendrait une panne de la RPC indiscernable du petit matin.
  it('does not mistake an unknown order count for an empty day', () => {
    const o = overviewFixture();
    o.kpis.orders = { value: null, vs_yesterday: null, vs_d7: null };
    renderWith(o);

    expect(screen.queryByTestId('no-sales-yet')).not.toBeInTheDocument();
  });
});
