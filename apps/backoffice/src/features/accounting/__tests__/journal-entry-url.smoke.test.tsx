// apps/backoffice/src/features/accounting/__tests__/journal-entry-url.smoke.test.tsx
//
// Lot F2 (audit Finance) — l'écriture ouverte vit dans l'URL (`?entry=`).
//   T1 — un lien `?entry=<numéro>` rouvre le tiroir depuis la liste chargée.
//   T2 — une écriture HORS de la liste chargée est lue seule, et s'ouvre.
//   T3 — une écriture introuvable se dit ; aucun tiroir vide.
//   T4 — ouvrir une ligne écrit `entry=` ; fermer le retire.
//   T5 — le tiroir rend un statut lisible, la date formatée, et chaque compte
//        ouvre son grand livre borné au jour de l'écriture.
//   T8 — ADR-052 : le tiroir d'une écriture manuelle lue avec ses liens porte
//        « Reverse entry » ; une écriture dont les liens ne sont pas lus, non.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { JSX } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import JournalEntriesPage from '@/features/accounting/pages/JournalEntriesPage.js';

const LISTED = {
  id: '11111111-1111-4111-8111-111111111111', entry_number: 'JE-20261120-0001',
  entry_date: '2026-11-20', description: 'Listed sale', reference_type: 'sale',
  reference_id: 'o1', status: 'posted', total_debit: 50000, total_credit: 50000,
  created_at: '2026-11-20T10:00:00Z',
};
const OUTSIDE = {
  ...LISTED, id: '22222222-2222-4222-8222-222222222222', entry_number: 'JE-20250105-0007',
  entry_date: '2025-01-05', description: 'Old rent', reference_type: 'manual', reference_id: null,
  status: 'locked',
};
// ADR-052 : une écriture manuelle lue AVEC ses liens de contre-passation.
const MANUAL = {
  ...OUTSIDE, id: '77777777-7777-4777-8777-777777777777', entry_number: 'JE-20261125-0002',
  entry_date: '2026-11-25', status: 'posted', reverses: null, reversed_by: null,
};
const LINES = [
  { id: 'l1', account_id: 'acc-cash', debit: 50000, credit: 0, description: null, accounts: { code: '1110', name: 'Cash' } },
  { id: 'l2', account_id: 'acc-rev', debit: 0, credit: 50000, description: null, accounts: { code: '4110', name: 'Sales' } },
];

// Deux remboursements : `reference_id` est un refunds.id, jamais un orders.id.
const REFUND_OK = {
  ...LISTED, id: '55555555-5555-4555-8555-555555555555', entry_number: 'JE-20261121-0003',
  reference_type: 'sale_refund', reference_id: 'rf-ok',
};
const REFUND_DENIED = {
  ...LISTED, id: '66666666-6666-4666-8666-666666666666', entry_number: 'JE-20261121-0004',
  reference_type: 'sale_refund', reference_id: 'rf-denied',
};

const state = vi.hoisted(() => ({
  singles: [] as { column: string; value: unknown }[],
  lookups: [] as { table: string; cols: string; column: string; value: unknown }[],
}));

vi.mock('@/lib/supabase.js', () => {
  function chainFor(table: string) {
    let eqCol = '';
    let eqVal: unknown = null;
    let cols = '';
    const chain: Record<string, unknown> = {
      select: (c: string) => { cols = c; return chain; },
      is: () => chain, gte: () => chain, lte: () => chain,
      or: () => chain, in: () => chain, order: () => chain, limit: () => chain,
      eq: (column: string, value: unknown) => { eqCol = column; eqVal = value; return chain; },
      maybeSingle: () => {
        if (table === 'refunds') {
          state.lookups.push({ table, cols, column: eqCol, value: eqVal });
          // Un refus RLS : l'écran doit rendre le libellé, sans lien.
          if (eqVal === 'rf-denied') return Promise.resolve({ data: null, error: { message: 'permission denied' } });
          return Promise.resolve({ data: { order_id: 'ord-9' }, error: null });
        }
        state.singles.push({ column: eqCol, value: eqVal });
        const all = [LISTED, OUTSIDE, REFUND_OK, REFUND_DENIED, MANUAL];
        const hit = all.find((e) => (eqCol === 'id' ? e.id : e.entry_number) === eqVal) ?? null;
        return Promise.resolve({ data: hit, error: null });
      },
      then: (resolve: (v: unknown) => unknown) => {
        if (table === 'journal_entries') return resolve({ data: [LISTED], error: null, count: 1 });
        if (table === 'journal_entry_lines') return resolve({ data: LINES, error: null, count: null });
        return resolve({ data: [], error: null, count: null });
      },
    };
    return chain;
  }
  return { supabase: { from: (t: string) => chainFor(t), rpc: vi.fn() } };
});

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: () => true }),
}));

function Probe(): JSX.Element {
  return <span data-testid="probe-search">{useLocation().search}</span>;
}

function renderAt(url: string): void {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <JournalEntriesPage />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('JournalEntriesPage — entry in the URL (lot F2)', () => {
  beforeEach(() => { state.singles.length = 0; state.lookups.length = 0; });

  it('T1 — ?entry=<number> reopens the drawer from the loaded list', async () => {
    renderAt('/?entry=JE-20261120-0001');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('JE-20261120-0001')).toBeInTheDocument();
  });

  it('T2 — an entry outside the loaded list is read on its own and opens', async () => {
    renderAt('/?entry=JE-20250105-0007');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('JE-20250105-0007')).toBeInTheDocument();
    expect(state.singles).toContainEqual({ column: 'entry_number', value: 'JE-20250105-0007' });
    expect(within(dialog).getByTestId('je-drawer-status')).toHaveTextContent('Locked (period closed)');
  });

  it('T2b — an entry id works too', async () => {
    renderAt(`/?entry=${OUTSIDE.id}`);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('JE-20250105-0007')).toBeInTheDocument();
    expect(state.singles).toContainEqual({ column: 'id', value: OUTSIDE.id });
  });

  it('T3 — an unknown entry says so, and opens no drawer', async () => {
    renderAt('/?entry=JE-29990101-0001');
    expect(await screen.findByTestId('je-entry-not-found')).toHaveTextContent('JE-29990101-0001');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('T4 — opening a row writes entry=, closing removes it', async () => {
    renderAt('/?start=2026-11-01&end=2026-11-30');
    fireEvent.click(await screen.findByTestId('je-open-JE-20261120-0001'));
    await waitFor(() => expect(screen.getByTestId('probe-search')).toHaveTextContent('entry=JE-20261120-0001'));
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('probe-search').textContent).not.toContain('entry='));
    expect(screen.getByTestId('probe-search')).toHaveTextContent('start=2026-11-01');
  });

  it('T5 — drawer: readable status and date, accounts open their ledger on the entry day', async () => {
    renderAt('/?entry=JE-20261120-0001');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('je-drawer-status')).toHaveTextContent('Posted');
    expect(within(dialog).getByText('20 Nov 2026')).toBeInTheDocument();
    const cash = await within(dialog).findByRole('link', { name: /1110/ });
    expect(cash).toHaveAttribute(
      'href',
      '/backoffice/accounting/general-ledger?account=acc-cash&start=2026-11-20&end=2026-11-20',
    );
    // La source d'une vente mène à sa commande, libellé lisible.
    expect(within(dialog).getByRole('link', { name: 'Sale' })).toHaveAttribute('href', '/backoffice/orders/o1');
  });

  it('T6 — a refund entry reads refunds.order_id and links the ORDER, never /orders/<refund id>', async () => {
    renderAt('/?entry=JE-20261121-0003');
    const dialog = await screen.findByRole('dialog');
    const link = await within(dialog).findByRole('link', { name: 'Sale refund' });
    expect(link).toHaveAttribute('href', '/backoffice/orders/ord-9');
    expect(state.lookups).toEqual([{ table: 'refunds', cols: 'order_id', column: 'id', value: 'rf-ok' }]);
  });

  it('T7 — a refused lookup leaves the source as plain text, no link', async () => {
    renderAt('/?entry=JE-20261121-0004');
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(state.lookups).toHaveLength(1));
    expect(within(dialog).getByText('Sale refund')).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: 'Sale refund' })).toBeNull();
    expect(within(dialog).queryByRole('link', { name: /rf-denied/ })).toBeNull();
  });

  it('T8 — a manual entry read with its links offers "Reverse entry"; one without, not', async () => {
    renderAt('/?entry=JE-20261125-0002');
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByTestId('je-reverse-open')).toHaveTextContent('Reverse entry');
  });

  it('T8b — links not read (undefined) close the gesture', async () => {
    renderAt('/?entry=JE-20250105-0007');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByTestId('je-lines-table');
    expect(within(dialog).queryByTestId('je-reverse-open')).toBeNull();
  });
});
