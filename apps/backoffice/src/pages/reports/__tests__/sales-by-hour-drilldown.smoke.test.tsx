// apps/backoffice/src/pages/reports/__tests__/sales-by-hour-drilldown.smoke.test.tsx
//
// Session 32 / Wave 3.J — le drill-down par heure : chaque créneau non vide
// ouvre `/backoffice/orders?hour=N&start=<début>&end=<fin>`.
//
// Lot D (campagne Reports 2026-08-15) — le fichier tient l'archétype Report de
// la page : bande KPI, graphe, détail par heure, export sous menu.
//
// Audit des rapports, lot A (2026-12-04) — la page lit TOUTE la période
// (`useSalesByHourRange`, jour ISO × heure). Le fichier tient désormais :
//   · la comparaison à la période PRÉCÉDENTE (et non plus à la veille) ;
//   · la tuile « Busiest weekday », en moyenne par occurrence du jour ;
//   · la carte heure × jour de semaine, elle aussi en moyenne par occurrence ;
//   · le drill-down sur les bornes de la période entière.

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockUseSalesByHourRange = vi.fn();

vi.mock('@/features/reports/hooks/useSalesByHourRange.js', () => ({
  useSalesByHourRange: (...a: unknown[]): unknown => mockUseSalesByHourRange(...a),
}));
// Le graphe est importé transitivement ; supabase ne doit jamais être appelé.
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: vi.fn() } }));

import SalesByHourPage from '../SalesByHourPage.js';
import { useAuthStore } from '@/stores/authStore.js';

class StubResizeObserver {
  observe()    { /* no-op */ }
  unobserve()  { /* no-op */ }
  disconnect() { /* no-op */ }
}
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true, writable: true, value: StubResizeObserver,
});

// 2026-06-07 est un dimanche (jour ISO 7) ; la veille, un samedi (ISO 6).
const DAY = '2026-06-07';

const CELLS = [
  { dow: 7, hour: 9,  total: 100_000, order_count: 2 },
  { dow: 7, hour: 12, total: 500_000, order_count: 5 },
  { dow: 7, hour: 14, total: 0,       order_count: 0 },
];
const PREV_CELLS = [
  { dow: 6, hour: 9,  total: 80_000,  order_count: 2 },
  { dow: 6, hour: 12, total: 320_000, order_count: 4 },
];

function ok<T>(data: T) {
  return { data, isLoading: false, error: null };
}

/** Le jeu courant quand la période commence au début demandé, sinon le précédent. */
function seed(current: unknown = ok(CELLS), currentStart = DAY) {
  mockUseSalesByHourRange.mockImplementation((s: string) => (s === currentStart ? current : ok(PREV_CELLS)));
}

function renderPage(search = `?start=${DAY}&end=${DAY}`) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/backoffice/reports/sales-by-hour${search}`]}>
        <SalesByHourPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  useAuthStore.setState({ permissions: ['reports.export'] });
  seed();
});

describe('SalesByHourPage — archétype Report + drill-down horaire', () => {
  it('T1 per-hour table renders DrilldownLink for each non-empty hour', () => {
    renderPage();
    const table = screen.getByTestId('sbh-hour-detail');
    const link9  = within(table).getByRole('link', { name: '09:00' });
    const link12 = within(table).getByRole('link', { name: '12:00' });
    const href9 = link9.getAttribute('href') ?? '';
    expect(href9).toContain('/backoffice/orders');
    expect(href9).toContain('hour=9');
    expect(href9).toContain(`start=${DAY}`);
    expect(href9).toContain(`end=${DAY}`);
    expect(link12.getAttribute('href') ?? '').toContain('hour=12');
    // L'heure vide n'a pas de ligne : elle n'a rien à ouvrir.
    expect(within(table).queryByText('14:00')).toBeNull();
  });

  it('fenêtre multi-jours : le drill-down porte les DEUX bornes de la période', () => {
    seed(ok(CELLS), '2026-06-01');
    renderPage('?start=2026-06-01&end=2026-06-07');
    const href = within(screen.getByTestId('sbh-hour-detail'))
      .getByRole('link', { name: '12:00' }).getAttribute('href') ?? '';
    expect(href).toContain('start=2026-06-01');
    expect(href).toContain('end=2026-06-07');
  });

  it('lit la période entière : le hook reçoit les bornes, puis la période précédente', () => {
    seed(ok(CELLS), '2026-06-01');
    renderPage('?start=2026-06-01&end=2026-06-07');
    const ranges = mockUseSalesByHourRange.mock.calls.map(([s, e]) => `${String(s)}..${String(e)}`);
    expect(ranges).toContain('2026-06-01..2026-06-07');
    // Même longueur, juste avant : 7 jours → 25 au 31 mai.
    expect(ranges).toContain('2026-05-25..2026-05-31');
  });

  it('fil d’Ariane, h1, ligne méta et base de revenu', () => {
    renderPage();
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav).toHaveTextContent('Reports');
    expect(nav).toHaveTextContent('Sales');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sales by Hour');
    // `selector: 'p'` — la ligne méta visible, pas la région live `sr-only`.
    expect(screen.getByText(/Sunday, 7 June 2026/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText(/hourly buckets, business time/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByTestId('report-basis')).toHaveTextContent(/^Revenue basis: order totals/);
  });

  it('bande KPI : revenu en héro avec sa variation, pic et jour fort sans variation', () => {
    renderPage();
    const band = screen.getByTestId('report-kpi-band');
    for (const id of ['kpi-revenue', 'kpi-orders', 'kpi-avg-basket', 'kpi-peak-hour', 'kpi-busiest-day']) {
      expect(within(band).getByTestId(id)).toBeInTheDocument();
    }
    // 600.000 contre 400.000 la période précédente → hausse annoncée.
    expect(within(screen.getByTestId('kpi-revenue')).getByText(/^up /)).toBeInTheDocument();
    // Le pic est une HEURE, le jour fort un JOUR : aucune variation, une note.
    const peak = screen.getByTestId('kpi-peak-hour');
    expect(within(peak).getByText('12:00')).toBeInTheDocument();
    expect(within(peak).getByText('83,3% of revenue')).toBeInTheDocument();
    expect(within(peak).queryByText(/versus prev/)).toBeNull();
    expect(within(band).getAllByText(/versus prev/)).toHaveLength(3);
    expect(within(screen.getByTestId('kpi-busiest-day')).getByText('Sunday')).toBeInTheDocument();
  });

  it('jour fort : la MOYENNE par occurrence l’emporte sur la somme brute', () => {
    // 1er au 10 juin 2026 : deux lundis (1 et 8), un seul jeudi (4).
    // Lundi : 300.000 au total, soit 150.000 par lundi. Jeudi : 200.000 en un jour.
    seed(ok([
      { dow: 1, hour: 10, total: 300_000, order_count: 6 },
      { dow: 4, hour: 10, total: 200_000, order_count: 3 },
    ]), '2026-06-01');
    renderPage('?start=2026-06-01&end=2026-06-10');
    expect(within(screen.getByTestId('kpi-busiest-day')).getByText('Thursday')).toBeInTheDocument();
  });

  it('carte heure × jour : une ligne par heure active, la moyenne par occurrence', () => {
    // 1er au 10 juin : deux lundis, donc 6 commandes le lundi à 10 h → 3 par lundi.
    seed(ok([
      { dow: 1, hour: 10, total: 300_000, order_count: 6 },
      { dow: 4, hour: 15, total: 200_000, order_count: 3 },
    ]), '2026-06-01');
    renderPage('?start=2026-06-01&end=2026-06-10');
    const grid = screen.getByTestId('sbh-weekday-grid');
    const headers = within(grid).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Hour', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const rows = within(grid).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual(['10:00', '15:00']);
    const ten = within(rows[0]!).getAllByRole('cell');
    expect(ten[0]).toHaveTextContent('3');
    expect(ten[0]?.querySelector('[title]')?.getAttribute('title'))
      .toBe('Monday 10:00: 3 orders on average · 6 over 2 days · Rp 300.000');
    // Une cellule sans commande ne prétend rien.
    expect(ten[1]).toHaveTextContent('—');
  });

  it('carte : une petite moyenne non nulle s’écrit « <0.1 », jamais « 0 »', () => {
    // Année 2025 : 52 lundis, 1 seule commande un lundi → 0,019 par lundi.
    seed(ok([{ dow: 1, hour: 8, total: 10_000, order_count: 1 }]), '2025-01-01');
    renderPage('?start=2025-01-01&end=2025-12-31');
    const grid = screen.getByTestId('sbh-weekday-grid');
    const row = within(grid).getAllByRole('row')[1]!;
    expect(within(row).getAllByRole('cell')[0]).toHaveTextContent('<0.1');
  });

  it('toolbar : période + compare + export sous menu, pas de bouton Print', () => {
    renderPage();
    expect(screen.getByTestId('period-control')).toBeInTheDocument();
    expect(screen.getByTestId('compare-toggle')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('print-report')).toBeNull();

    fireEvent.click(screen.getByTestId('export-menu'));
    expect(screen.getByTestId('export-csv')).toBeInTheDocument();
    expect(screen.getByTestId('export-pdf')).toBeInTheDocument();
  });

  it('sans la permission reports.export, le bouton est DÉSACTIVÉ et dit pourquoi', () => {
    useAuthStore.setState({ permissions: [] });
    renderPage();
    const btn = screen.getByTestId('export-menu');
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('title', 'Requires the reports.export permission.');
  });

  it('période sans vente : EmptyState, aucune table de détail', () => {
    seed(ok([{ dow: 7, hour: 0, total: 0, order_count: 0 }]));
    renderPage();
    expect(screen.getByText('No orders')).toBeInTheDocument();
    expect(screen.queryByTestId('sbh-hour-detail')).toBeNull();
  });

  it('erreur RPC : bannière role=alert unifiée, corps non rendu', () => {
    seed({ data: undefined, isLoading: false, error: new Error('permission_denied') });
    renderPage();
    expect(screen.getByTestId('report-error')).toHaveTextContent(
      'You do not have permission to view this report.',
    );
    expect(screen.queryByTestId('sbh-hour-detail')).toBeNull();
  });

  it('chargement : squelettes de la bande, aucun « Rp 0 » affirmé', () => {
    seed({ data: undefined, isLoading: true, error: null });
    renderPage();
    expect(screen.getAllByTestId('kpi-skeleton')).toHaveLength(5);
    expect(screen.queryByTestId('kpi-revenue')).toBeNull();
  });
});
