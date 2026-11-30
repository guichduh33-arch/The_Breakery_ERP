// Lot F4-06 (audit Finance 2026-11-30) — décision D4 de Mamat : la clôture de
// période se LIT avec le droit de lecture comptable, les gestes restent au
// droit de clôture (`accounting.period.close`), à la clôture annuelle
// (`accounting.year.close`) et au propriétaire pour la réouverture.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SettingsAccountingPage from '@/features/accounting/pages/SettingsAccountingPage.js';

const state = vi.hoisted(() => ({
  perms: [] as string[],
  role: 'MANAGER',
}));

vi.mock('@/lib/supabase.js', () => {
  const rows = [
    { id: 'p-1', period_start: '2026-01-01', period_end: '2026-01-31', status: 'closed', closed_at: '2026-02-01T10:00:00Z', locked_at: null },
    { id: 'p-2', period_start: '2026-02-01', period_end: '2026-02-28', status: 'open', closed_at: null, locked_at: null },
  ];
  function chain(): Record<string, unknown> {
    const c: Record<string, unknown> = {
      select: () => c, order: () => c, limit: () => c,
      then: (resolve: (v: { data: unknown; error: null }) => unknown) => resolve({ data: rows, error: null }),
    };
    return c;
  }
  return { supabase: { from: () => chain(), rpc: () => Promise.resolve({ data: null, error: null }) } };
});

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (c: string) => boolean; user: { role_code: string } }) => unknown) =>
    sel({ hasPermission: (c: string) => state.perms.includes(c), user: { role_code: state.role } }),
}));

function renderPage(): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/backoffice/finance/period-close']}>
        <SettingsAccountingPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { state.perms = []; state.role = 'MANAGER'; });

describe('Period close access (D4)', () => {
  it('a reader sees the periods, no action, and why', async () => {
    state.perms = ['accounting.read'];
    renderPage();
    expect(await screen.findByTestId('fp-table')).toBeInTheDocument();
    expect(screen.getByTestId('fp-readonly-note')).toHaveTextContent('cannot close or lock them');
    // Pas de code de permission brut sous les yeux du gérant (revue F4).
    expect(screen.getByTestId('fp-readonly-note')).not.toHaveTextContent('accounting.period.close');
    expect(screen.queryByTestId('fp-new-btn')).toBeNull();
    expect(screen.queryByTestId('ac-open-btn')).toBeNull();
    expect(screen.queryByTestId('fp-action-2026-02-01')).toBeNull();
    expect(screen.queryByTestId('fp-reopen-2026-01-01')).toBeNull();
  });

  it('a closer gets Close and Lock, but neither the annual close nor the reopen', async () => {
    state.perms = ['accounting.read', 'accounting.period.close'];
    renderPage();
    expect(await screen.findByTestId('fp-action-2026-02-01')).toHaveTextContent('Close');
    expect(screen.getByTestId('fp-action-2026-01-01')).toHaveTextContent('Lock');
    expect(screen.getByTestId('fp-new-btn')).toBeInTheDocument();
    expect(screen.queryByTestId('fp-readonly-note')).toBeNull();
    expect(screen.queryByTestId('ac-open-btn')).toBeNull();
    expect(screen.queryByTestId('fp-reopen-2026-01-01')).toBeNull();
  });

  it('the owner with the year-close permission gets annual close and reopen', async () => {
    state.perms = ['accounting.read', 'accounting.period.close', 'accounting.year.close'];
    state.role = 'SUPER_ADMIN';
    renderPage();
    expect(await screen.findByTestId('fp-reopen-2026-01-01')).toBeInTheDocument();
    expect(screen.getByTestId('ac-open-btn')).toBeInTheDocument();
  });

  it('derives its breadcrumb from the menu: Finance › Tax & closing › Period close', async () => {
    state.perms = ['accounting.read'];
    renderPage();
    const nav = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(nav).toHaveTextContent(/Finance.*Tax & closing.*Period close/);
    expect(screen.getByText('Period close', { selector: '[aria-current="page"]' })).toBeInTheDocument();
  });
});
