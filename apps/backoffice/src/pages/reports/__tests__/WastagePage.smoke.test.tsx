// apps/backoffice/src/pages/reports/__tests__/WastagePage.smoke.test.tsx
//
// Lot F (campagne Reports 2026-08-15) — la page passe sur le socle Report shell
// v2. Ce fichier tient les acquis qui doivent survivre à la migration :
//
//  · la RPC reçoit des bornes MÉTIER (YYYY-MM-DD), et la période précédente est
//    requêtée quand la comparaison est méritée ;
//  · `lot_batch_number` et `reason`, câblés au lot A1 et jamais affichés, sont
//    désormais À L'ÉCRAN — colonne de lot, carte de ventilation par motif ;
//  · un lot absent est un tiret, pas un vide : les produits non lotés n'en
//    portent jamais, ce n'est pas une donnée manquante ;
//  · le total du pied reste celui de la PÉRIODE et non celui des lignes listées ;
//  · les deux exports restent atteignables (CSV + le gabarit PDF `wastage`).
//
// Lot C de l'audit des rapports (2026-12-05) — la ventilation par motif et le
// nombre de pertes viennent du SERVEUR (`by_reason`, `line_count`), pas des
// 500 lignes servies ; les tuiles de péremption et la colonne de lot sont
// retirées (ADR-004).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const mockRpc = vi.fn();
let truncated = false;
// Faux : la période n'a aucune perte automatique (filtre qui vide le tableau).
let withAutomatic = true;

function wastagePayload() {
  const payload = buildPayload();
  if (!withAutomatic) payload.lines = payload.lines.filter((l) => l.source !== 'delight_reserve_expiry');
  return payload;
}

function buildPayload() {
  return {
    period:  { start: '2026-04-25', end: '2026-05-25' },
    summary: {
      total_value: 150000,
      total_manual_waste_value: 60000,
      total_spoilage_value: 90000,
      total_automatic_waste_qty: 2,
      total_automatic_waste_value: 15000,
      total_qty: 17,
      // Plus d'événements que de lignes listées : la tuile doit lire ce compte.
      line_count: 7,
    },
    // Ventilation SERVEUR : « Dropped on floor » n'apparaît dans aucune ligne
    // listée. L'écran doit l'afficher quand même.
    by_reason: [
      { reason: 'Past best-before', qty: 12, value: 90000, count: 1 },
      { reason: 'Dropped on floor', qty: 3,  value: 40000, count: 5 },
      { reason: null,               qty: 5,  value: 20000, count: 1 },
    ],
    by_product: [
      {
        product_id: 'p-1', product_name: 'Croissant',
        manual_waste_qty: 0, manual_waste_value: 0,
        spoilage_qty: 12, spoilage_value: 90000,
        total_qty: 12, total_value: 90000,
      },
      {
        product_id: 'p-2', product_name: 'Baguette',
        manual_waste_qty: 5, manual_waste_value: 60000,
        spoilage_qty: 0, spoilage_value: 0,
        total_qty: 5, total_value: 60000,
      },
    ],
    truncated,
    lines: [
      {
        id: 'w-1', product_id: 'p-1', product_name: 'Croissant',
        type: 'spoilage', qty: 12, value: 90000,
        created_at: '2026-05-20T08:00:00Z', created_by_name: null,
        lot_id: 'lot-1', lot_batch_number: 'B-2026-14', reason: 'Past best-before',
      },
      {
        id: 'w-2', product_id: 'p-2', product_name: 'Baguette',
        type: 'manual_waste', qty: 5, value: 60000,
        created_at: '2026-05-22T09:30:00Z', created_by_name: 'Ada',
        // Produit non loté, et saisie sans motif : les deux cas du tiret.
        lot_id: null, lot_batch_number: null, reason: null, source: 'staff',
      },
      {
        // ADR-069 : perte déclarée par le comptage (réserve Delight expirée).
        id: 'w-3', product_id: 'p-3', product_name: 'Cruffin',
        type: 'manual_waste', qty: 2, value: 15000,
        created_at: '2026-05-23T10:00:00Z', created_by_name: 'Ada',
        lot_id: null, lot_batch_number: null, reason: 'expired', source: 'delight_reserve_expiry',
      },
    ],
  };
}

vi.mock('@/lib/supabase.js', () => ({
  supabase: {
    rpc: (fn: string, args: Record<string, unknown>) => {
      mockRpc(fn, args);
      if (fn === 'get_wastage_report_v6') {
        return Promise.resolve({ data: wastagePayload(), error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  },
}));

import WastagePage from '@/pages/reports/WastagePage.js';
import { useAuthStore } from '@/stores/authStore.js';

class StubResizeObserver {
  observe()    { /* no-op */ }
  unobserve()  { /* no-op */ }
  disconnect() { /* no-op */ }
}
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true, writable: true, value: StubResizeObserver,
});

function renderPage(search = '?start=2026-04-25&end=2026-05-25') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/backoffice/reports/wastage${search}`]}>
        <WastagePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function wastageCalls(): { p_date_start: string; p_date_end: string }[] {
  return mockRpc.mock.calls
    .filter(([fn]) => fn === 'get_wastage_report_v6')
    .map(([, args]) => args as { p_date_start: string; p_date_end: string });
}

/**
 * Attend la table CHARGÉE, pas la carte qui la contient. `findByTestId` sur une
 * PanelCard résout dès le montage — la carte existe pendant le chargement, son
 * corps n'est alors qu'un squelette. Un `getByText` juste après échouerait sans
 * réessayer.
 */
async function loadedLinesTable(): Promise<HTMLElement> {
  await waitFor(() => {
    expect(within(screen.getByTestId('wastage-lines')).getAllByRole('row').length)
      .toBeGreaterThan(1);
  });
  return screen.getByTestId('wastage-lines');
}

beforeEach(() => {
  useAuthStore.setState({ permissions: ['reports.export'] });
  mockRpc.mockReset();
  sessionStorage.clear();
  truncated = false;
  withAutomatic = true;
});

describe('WastagePage (smoke)', () => {
  it('renders the page heading', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: /Wastage/i, level: 1 })).toBeInTheDocument();
  });

  it('calls get_wastage_report_v6 with business-date bounds', async () => {
    renderPage();
    await waitFor(() => {
      expect(wastageCalls().length).toBeGreaterThan(0);
    });
    for (const args of wastageCalls()) {
      expect(args.p_date_start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(args.p_date_end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    expect(wastageCalls().some((a) => a.p_date_start === '2026-04-25')).toBe(true);
  });

  // La comparaison est méritée ici : une hausse des pertes est ce que l'écran
  // sert à voir. La période précédente doit donc être réellement requêtée.
  it('queries the previous period too, for the comparison', async () => {
    renderPage();
    await waitFor(() => {
      expect(wastageCalls().length).toBeGreaterThanOrEqual(2);
    });
    const windows = new Set(wastageCalls().map((a) => `${a.p_date_start}|${a.p_date_end}`));
    expect(windows.size).toBeGreaterThanOrEqual(2);
  });

  // Le nom paraît DEUX fois — sur l'axe du Pareto et dans la table. C'est la
  // règle data-viz (« étiquette directe »), pas un doublon : on porte donc
  // l'assertion sur la table.
  it('renders product rows once data loads', async () => {
    renderPage();
    const table = await loadedLinesTable();
    expect(within(table).getByText('Croissant')).toBeInTheDocument();
    expect(within(table).getByText('Baguette')).toBeInTheDocument();
  });

  // Lot C (2026-12-05) : la péremption de lot est retirée (ADR-004).
  it('has no spoilage tiles and no lot column', async () => {
    renderPage();
    const table = await loadedLinesTable();
    expect(screen.queryByTestId('kpi-spoilage')).toBeNull();
    expect(screen.queryByTestId('kpi-manual')).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: 'Lot' })).toBeNull();
  });

  it('counts every waste event of the period, not only the listed lines', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByTestId('kpi-events-value')).toHaveAttribute('title', '7');
    });
  });

  it('ventilates by reason, and names an unexplained write-off as such', async () => {
    renderPage();
    await waitFor(() => {
      expect(
        within(screen.getByTestId('breakdown-wastage-reasons')).getByText('Past best-before'),
      ).toBeInTheDocument();
    });
    const card = screen.getByTestId('breakdown-wastage-reasons');
    expect(within(card).getByText('No reason given')).toBeInTheDocument();
    // Servi par le serveur, absent des lignes listées.
    expect(within(card).getByText('Dropped on floor')).toBeInTheDocument();
  });

  it('renders the pareto of what weighs', async () => {
    renderPage();
    expect(await screen.findByTestId('chart-wastage-pareto')).toBeInTheDocument();
  });

  it('foots the table with the PERIOD total, not the listed lines', async () => {
    renderPage();
    const table = await loadedLinesTable();
    expect(within(table).getByText(/Total wastage value \(whole period\)/i)).toBeInTheDocument();
  });

  it('shows the truncation banner and says the total still covers the period', async () => {
    truncated = true;
    renderPage();
    const banner = await screen.findByTestId('wastage-truncated-banner');
    expect(banner.textContent).toMatch(/still covers the whole period/i);
  });

  // ADR-069 : l'origine de chaque perte est visible, et filtrable.
  it('shows the automatic waste tile and the origin of each line', async () => {
    renderPage();
    const table = await loadedLinesTable();
    expect(screen.getByTestId('kpi-automatic-value')).toHaveAttribute('title', expect.stringContaining('15'));
    const auto = within(table).getByText('Cruffin').closest('tr');
    const staff = within(table).getByText('Baguette').closest('tr');
    expect(auto).not.toBeNull();
    expect(staff).not.toBeNull();
    expect(within(auto as HTMLElement).getByText('Automatic')).toBeInTheDocument();
    expect(within(staff as HTMLElement).getByText('Staff')).toBeInTheDocument();
    const lot = within(table).getAllByText('Croissant').map((el) => el.closest('tr')).find(Boolean);
    expect(within(lot as HTMLElement).getByText('Batch expiry')).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Origin' })).toBeInTheDocument();
  });

  it('filters the lines to automatic waste only', async () => {
    renderPage();
    const table = await loadedLinesTable();
    fireEvent.change(screen.getByTestId('wastage-origin-filter'), { target: { value: 'automatic' } });
    await waitFor(() => {
      expect(within(table).queryByText('Baguette')).toBeNull();
    });
    expect(within(table).getByText('Cruffin')).toBeInTheDocument();
    expect(within(table).getByText(/Total of the listed lines/i)).toBeInTheDocument();
    expect(screen.queryByTestId('wastage-lines-empty')).toBeNull();
  });

  it('says so when the origin filter leaves no line', async () => {
    withAutomatic = false;
    renderPage();
    const table = await loadedLinesTable();
    fireEvent.change(screen.getByTestId('wastage-origin-filter'), { target: { value: 'automatic' } });
    await waitFor(() => {
      expect(within(table).getByTestId('wastage-lines-empty')).toHaveTextContent('No automatic wastage in this period.');
    });
    expect(within(table).queryByText(/Total of the listed lines/i)).toBeNull();
  });

  it('offers CSV and PDF once data is available', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByTestId('export-menu')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('export-menu'));
    expect(screen.getByTestId('export-csv')).toBeInTheDocument();
    expect(screen.getByTestId('export-pdf')).toBeInTheDocument();
  });
});
