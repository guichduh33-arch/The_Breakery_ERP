// Lot F2 (audit Finance) — le lien d'écriture ne montre jamais un UUID.
//   T1 — avec le numéro : lien vers le journal, tiroir ouvert.
//   T2 — avec l'id seul : le numéro est lu, puis affiché.
//   T3 — id introuvable : « not found », aucun lien.
//   T4 — sans le droit de lire le journal : texte, aucun lien.
//   T5 — un code de compte imputable ouvre son grand livre ; un compte de
//        regroupement reste du texte.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { JournalEntryLink } from '../components/JournalEntryLink.js';
import { AccountLedgerLink } from '../components/AccountLedgerLink.js';

const KNOWN_ID = '33333333-3333-4333-8333-333333333333';
const MISSING_ID = '44444444-4444-4444-8444-444444444444';

const perms = vi.hoisted(() => ({ canRead: true }));

vi.mock('@/lib/supabase.js', () => ({
  supabase: {
    from: () => {
      let ids: readonly string[] = [];
      const chain: Record<string, unknown> = {
        select: () => chain,
        in: (_c: string, v: readonly string[]) => { ids = v; return chain; },
        then: (resolve: (v: unknown) => unknown) => resolve({
          data: ids.includes(KNOWN_ID) ? [{ id: KNOWN_ID, entry_number: 'JE-20261130-0042' }] : [],
          error: null,
        }),
      };
      return chain;
    },
  },
}));

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: () => perms.canRead }),
}));

function wrap(ui: ReactElement): ReactElement {
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('JournalEntryLink', () => {
  beforeEach(() => { perms.canRead = true; });

  it('T1 — with a number: a link to the journal with the entry open', () => {
    render(wrap(<JournalEntryLink entryNumber="JE-20261130-0001" />));
    expect(screen.getByRole('link', { name: 'Open journal entry JE-20261130-0001' }))
      .toHaveAttribute('href', '/backoffice/accounting/journal-entries?entry=JE-20261130-0001');
  });

  it('T2 — with an id only: the number is read, then shown — never the UUID', async () => {
    render(wrap(<JournalEntryLink entryId={KNOWN_ID} />));
    const link = await screen.findByRole('link', { name: 'Open journal entry JE-20261130-0042' });
    expect(link).toHaveTextContent('JE-20261130-0042');
    expect(link).toHaveAttribute('href', '/backoffice/accounting/journal-entries?entry=JE-20261130-0042');
    expect(screen.queryByText(KNOWN_ID)).toBeNull();
  });

  it('T3 — an id that cannot be read says not found, with no link', async () => {
    render(wrap(<JournalEntryLink entryId={MISSING_ID} />));
    expect(await screen.findByText('Journal entry not found')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('T4 — without accounting.gl.read the number stays text', () => {
    perms.canRead = false;
    render(wrap(<JournalEntryLink entryNumber="JE-20261130-0001" />));
    expect(screen.getByText('JE-20261130-0001')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('AccountLedgerLink', () => {
  beforeEach(() => { perms.canRead = true; });

  it('T5 — a postable account opens its ledger; a header account stays text', () => {
    render(wrap(<>
      <AccountLedgerLink code="1110" accountId="acc-1" />
      <AccountLedgerLink code="1100" accountId="acc-h" postable={false} />
    </>));
    expect(screen.getByRole('link', { name: '1110' }))
      .toHaveAttribute('href', '/backoffice/accounting/general-ledger?account_id=acc-1');
    expect(screen.getByText('1100').closest('a')).toBeNull();
  });
});
