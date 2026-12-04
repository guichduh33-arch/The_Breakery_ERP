// apps/backoffice/src/features/reports/__tests__/SalesByHourPage.smoke.test.tsx
//
// Smoke au niveau RPC : la page rend son titre et interroge la BONNE plage.
//
// Audit des rapports, lot A (2026-12-04) — la page lit
// `get_sales_by_hour_range_v1` sur TOUTE la période, et la période précédente
// de même longueur pour la comparaison. Elle n'appelle plus
// `get_sales_by_hour_v5`, qui ne lisait qu'un jour (la caisse s'en sert encore).
// L'ancien paramètre `?date=` reste lu en REPLI : un lien copié avant
// l'unification ouvre toujours la même journée.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import SalesByHourPage from '@/pages/reports/SalesByHourPage.js';

const mockRpc = vi.fn();

vi.mock('@/lib/supabase.js', () => ({
  supabase: {
    rpc: (fn: string, args: Record<string, unknown>) => {
      mockRpc(fn, args);
      if (fn === 'get_sales_by_hour_range_v1') {
        // 168 cellules zéro-remplies, comme le serveur.
        const data = Array.from({ length: 168 }, (_, i) => {
          const dow = Math.floor(i / 24) + 1;
          const hour = i % 24;
          const hit = dow === 1 && hour === 8;
          return { dow, hour, total: hit ? 12_345 : 0, order_count: hit ? 3 : 0 };
        });
        return Promise.resolve({ data, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  },
}));

// Recharts uses ResizeObserver under the hood; jsdom doesn't ship it.
class StubResizeObserver {
  observe()   { /* no-op */ }
  unobserve() { /* no-op */ }
  disconnect() { /* no-op */ }
}
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  writable: true,
  value: StubResizeObserver,
});

function renderPage(search = '') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/backoffice/reports/sales-by-hour${search}`]}>
        <SalesByHourPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

interface RangeArgs { p_date_start: string; p_date_end: string; p_filters?: unknown }

function rangesQueried(): string[] {
  return mockRpc.mock.calls
    .filter(([fn]) => fn === 'get_sales_by_hour_range_v1')
    .map(([, args]) => {
      const a = args as RangeArgs;
      return `${a.p_date_start}..${a.p_date_end}`;
    });
}

describe('SalesByHourPage (smoke)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    sessionStorage.clear();
  });

  it('renders the heading and queries get_sales_by_hour_range_v1 with YYYY-MM-DD bounds', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Sales by Hour', level: 1 })).toBeInTheDocument();

    await waitFor(() => {
      expect(rangesQueried().length).toBeGreaterThan(0);
    });
    for (const r of rangesQueried()) expect(r).toMatch(/^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/);
    // L'ancienne RPC d'un jour n'est plus appelée par le back-office.
    expect(mockRpc.mock.calls.some(([fn]) => fn === 'get_sales_by_hour_v5')).toBe(false);
  });

  it('lit la fenêtre ENTIÈRE, et la période précédente de même longueur', async () => {
    renderPage('?start=2026-06-01&end=2026-06-07');
    await waitFor(() => {
      expect(rangesQueried()).toContain('2026-06-01..2026-06-07');
    });
    expect(rangesQueried()).toContain('2026-05-25..2026-05-31');
  });

  it('sans filtre, l’argument p_filters est omis', async () => {
    renderPage('?start=2026-06-01&end=2026-06-07');
    await waitFor(() => {
      expect(rangesQueried().length).toBeGreaterThan(0);
    });
    for (const [, args] of mockRpc.mock.calls) {
      expect(Object.prototype.hasOwnProperty.call(args, 'p_filters')).toBe(false);
    }
  });

  it('un filtre de commande part dans p_filters, sur les DEUX plages', async () => {
    renderPage('?start=2026-06-01&end=2026-06-07&order_type=dine_in');
    await waitFor(() => {
      expect(rangesQueried()).toContain('2026-05-25..2026-05-31');
    });
    const filtered = mockRpc.mock.calls
      .filter(([fn]) => fn === 'get_sales_by_hour_range_v1')
      .map(([, args]) => (args as RangeArgs).p_filters);
    expect(filtered.length).toBeGreaterThanOrEqual(2);
    for (const f of filtered) expect(f).toEqual({ order_type: 'dine_in' });
  });

  it('repli sur l’ancien paramètre `date` — un lien copié ouvre le même jour', async () => {
    renderPage('?date=2026-05-20');
    await waitFor(() => {
      expect(rangesQueried()).toContain('2026-05-20..2026-05-20');
    });
    expect(rangesQueried()).toContain('2026-05-19..2026-05-19');
  });
});
