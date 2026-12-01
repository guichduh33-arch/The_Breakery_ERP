// Lot F8 (audit Finance 2026-11-30) — page des périodes fiscales.
//   F8-04 : un échec de lecture est un bandeau, jamais une table vide.
//   F8-03 : « closed » et « locked » sont des fins normales, en ton neutre.
//   F8-06 : le pied du tableau est toujours rendu, avec son décompte.
//   ADR-052 : qui a clôturé, qui a verrouillé, et le motif du verrouillage ;
//             un nom illisible s'écrit en tiret.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import SettingsAccountingPage from '@/features/accounting/pages/SettingsAccountingPage.js';

const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  error: null as { message: string } | null,
}));

interface Result { data: unknown; error: { message: string } | null }

vi.mock('@/lib/supabase.js', () => {
  function buildChain() {
    const chain: Record<string, unknown> = {
      select: () => chain,
      order:  () => chain,
      limit:  () => chain,
      then:   (resolve: (v: Result) => unknown) =>
        resolve(state.error === null ? { data: state.rows, error: null } : { data: null, error: state.error }),
    };
    return chain;
  }
  return { supabase: { from: () => buildChain(), rpc: () => Promise.resolve({ data: null, error: null }) } };
});

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: () => boolean; user: { role_code: string } }) => unknown) =>
    sel({ hasPermission: () => true, user: { role_code: 'MANAGER' } }),
}));

function renderPage(): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Lot F4-02 : le fil d'Ariane dérivé du menu lit l'adresse courante.
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/backoffice/finance/period-close']}><SettingsAccountingPage /></MemoryRouter>
    </QueryClientProvider>,
  );
}

const period = (mm: string, status: string) => ({
  id: `p-${mm}`, period_start: `2026-${mm}-01`, period_end: `2026-${mm}-28`, status,
  closed_at: status === 'open' ? null : '2026-12-31T10:00:00Z',
  locked_at: status === 'locked' ? '2026-12-31T11:00:00Z' : null,
});

beforeEach(() => { state.rows = []; state.error = null; });

describe('SettingsAccountingPage states (lot F8)', () => {
  it('a load failure shows the error banner, never the table nor the empty state', async () => {
    state.error = { message: 'permission denied for table fiscal_periods' };
    renderPage();
    expect(await screen.findByTestId('fp-error')).toHaveAttribute('role', 'alert');
    expect(screen.queryByTestId('fp-empty')).toBeNull();
    expect(screen.queryByTestId('fp-table')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('an answered empty list shows the empty state and the footer count', async () => {
    renderPage();
    expect(await screen.findByTestId('fp-empty')).toHaveTextContent('No fiscal period yet.');
    expect(screen.getByTestId('fp-count')).toHaveTextContent('0 periods');
    expect(screen.queryByTestId('fp-error')).toBeNull();
  });

  it('closed and locked periods read in a neutral tone, the open one does not', async () => {
    state.rows = [period('01', 'locked'), period('02', 'closed'), period('03', 'open')];
    renderPage();
    const locked = await screen.findByTestId('fp-status-2026-01-01');
    const closed = screen.getByTestId('fp-status-2026-02-01');
    const open = screen.getByTestId('fp-status-2026-03-01');
    for (const chip of [locked, closed]) {
      expect(chip.className).toContain('text-text-secondary');
      expect(chip.className).not.toMatch(/text-red|text-warning|bg-red|bg-warning/);
    }
    expect(open.className).toContain('text-success');
    expect(screen.getByTestId('fp-count')).toHaveTextContent('3 periods');
  });

  it('says who closed and locked each period, and why it was locked (ADR-052)', async () => {
    state.rows = [
      // Embeds sous les deux formes que PostgREST peut rendre : objet et tableau.
      { ...period('01', 'locked'), lock_reason: 'Tax return filed',
        closer: { full_name: 'Ana Putri' }, locker: [{ full_name: 'Budi Santoso' }] },
      // Profil supprimé : l'embed revient vide, on n'invente pas de nom.
      { ...period('02', 'locked'), lock_reason: null, closer: null, locker: null },
      { ...period('03', 'closed'), closer: { full_name: 'Ana Putri' }, locker: null },
      { ...period('04', 'open') },
    ];
    renderPage();
    expect(await screen.findByTestId('fp-closed-by-2026-01-01')).toHaveTextContent('by Ana Putri');
    expect(screen.getByTestId('fp-locked-by-2026-01-01')).toHaveTextContent('by Budi Santoso');
    expect(screen.getByTestId('fp-lock-reason-2026-01-01')).toHaveTextContent('Tax return filed');

    expect(screen.getByTestId('fp-closed-by-2026-02-01')).toHaveTextContent('by —');
    expect(screen.getByTestId('fp-locked-by-2026-02-01')).toHaveTextContent('by —');
    expect(screen.getByTestId('fp-lock-reason-2026-02-01')).toHaveTextContent('—');

    expect(screen.getByTestId('fp-closed-by-2026-03-01')).toHaveTextContent('by Ana Putri');
    expect(screen.queryByTestId('fp-locked-by-2026-03-01')).toBeNull();
    expect(screen.queryByTestId('fp-closed-by-2026-04-01')).toBeNull();

    for (const label of ['Closed', 'Locked', 'Lock reason']) {
      expect(screen.getByRole('columnheader', { name: label })).toBeInTheDocument();
    }
  });
});
