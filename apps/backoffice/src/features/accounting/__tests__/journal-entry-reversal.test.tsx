// ADR-052, décisions 1 à 3 — contre-passation d'une écriture manuelle depuis
// le tiroir du journal.
//   V — l'action n'est proposée qu'à une écriture manuelle, postée ou
//       verrouillée, sans lien de contre-passation, à un profil qui a le droit.
//   L — le lien se lit dans les deux sens, numéro résolu par id.
//   D — le dialogue : motif requis, conséquence lisible, appel RPC exact,
//       PIN faux, refus traduit, réponse illisible.
//   K — la clé d'idempotence survit à un refus et se renouvelle après un succès.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PropsWithChildren } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { formatDateMediumWita, todayIsoDate } from '@breakery/utils';
import { JournalEntryReversalSection } from '@/features/accounting/components/JournalEntryReversalSection.js';
import { canReverseEntry } from '@/features/accounting/utils/journalReversal.js';
import {
  parseReverseResult,
  useReverseManualJournalEntry,
} from '@/features/accounting/hooks/useReverseManualJournalEntry.js';
import { GENERAL_LEDGER_KEY } from '@/features/accounting/hooks/useGeneralLedger.js';
import { TRIAL_BALANCE_KEY } from '@/features/accounting/hooks/useTrialBalance.js';
import { JOURNAL_ENTRIES_KEY } from '@/features/accounting/hooks/useJournalEntries.js';
import { JOURNAL_ENTRY_KEY } from '@/features/accounting/hooks/useJournalEntry.js';
import { JE_LINES_KEY } from '@/features/accounting/hooks/useJournalEntryLines.js';
import type { JournalEntryRow } from '@/features/accounting/hooks/useJournalEntries.js';
import type { JournalEntryLineRow } from '@/features/accounting/hooks/useJournalEntryLines.js';

const ORIGINAL_ID = '11111111-1111-4111-8111-111111111111';
const REVERSAL_ID = '22222222-2222-4222-8222-222222222222';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const state = vi.hoisted(() => ({
  perms: [] as string[],
  numbers: [] as { id: string; entry_number: string }[],
}));

const { rpc } = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(),
}));

vi.mock('@/lib/supabase.js', () => {
  function chain(): Record<string, unknown> {
    const c: Record<string, unknown> = {
      select: () => c,
      in: () => c,
      then: (resolve: (v: unknown) => unknown) => resolve({ data: state.numbers, error: null }),
    };
    return c;
  }
  return { supabase: { from: () => chain(), rpc } };
});

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (c: string) => boolean }) => unknown) =>
    sel({ hasPermission: (c: string) => state.perms.includes(c) }),
}));

const BASE: JournalEntryRow = {
  id: ORIGINAL_ID, entry_number: 'JE-20261115-0004', entry_date: '2026-11-15',
  description: 'Rent accrual', reference_type: 'manual', reference_id: null,
  status: 'posted', total_debit: 750000, total_credit: 750000,
  created_at: '2026-11-15T09:00:00Z', reverses: null, reversed_by: null,
};

const LINES: JournalEntryLineRow[] = [
  { id: 'l1', account_id: 'a-rent', account_code: '6100', account_name: 'Rent expense', debit: 750000, credit: 0, description: null },
  { id: 'l2', account_id: 'a-bank', account_code: '1120', account_name: 'Bank BCA', debit: 0, credit: 750000, description: null },
];

const SUCCESS = {
  data: {
    ok: true, je_id: REVERSAL_ID, entry_number: 'JE-20261201-0009',
    entry_date: '2026-12-01', reverses: ORIGINAL_ID, replayed: false,
  },
  error: null,
};

function newClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

// `'unloaded'` et non `undefined` : un paramètre par défaut avalerait `undefined`.
function renderSection(entry: JournalEntryRow, lines: JournalEntryLineRow[] | 'unloaded' = LINES): QueryClient {
  const client = newClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <JournalEntryReversalSection entry={entry} lines={lines === 'unloaded' ? undefined : lines} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

function openDialog(): HTMLElement {
  fireEvent.click(screen.getByTestId('je-reverse-open'));
  return screen.getByRole('dialog');
}

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue(SUCCESS);
  state.perms = ['accounting.je.create_manual', 'accounting.gl.read'];
  state.numbers = [];
});

describe('canReverseEntry (V)', () => {
  it('admits a posted or locked manual entry without link, with the right', () => {
    expect(canReverseEntry(BASE, true)).toBe(true);
    expect(canReverseEntry({ ...BASE, status: 'locked' }, true)).toBe(true);
  });

  it('refuses every other case', () => {
    expect(canReverseEntry(BASE, false)).toBe(false);
    expect(canReverseEntry({ ...BASE, reference_type: 'sale' }, true)).toBe(false);
    expect(canReverseEntry({ ...BASE, status: 'draft' }, true)).toBe(false);
    expect(canReverseEntry({ ...BASE, reverses: REVERSAL_ID }, true)).toBe(false);
    expect(canReverseEntry({ ...BASE, reversed_by: REVERSAL_ID }, true)).toBe(false);
    // Lien non lu : on ne propose pas ce qu'on ne sait pas autorisé.
    const unread: JournalEntryRow = { ...BASE };
    delete unread.reverses;
    delete unread.reversed_by;
    expect(canReverseEntry(unread, true)).toBe(false);
  });
});

describe('JournalEntryReversalSection — visibility (V)', () => {
  it('shows "Reverse entry" on a reversible manual entry', () => {
    renderSection(BASE);
    expect(screen.getByTestId('je-reverse-open')).toHaveTextContent('Reverse entry');
  });

  it('hides it without the manual-entry right', () => {
    state.perms = ['accounting.gl.read'];
    renderSection(BASE);
    expect(screen.queryByTestId('je-reverse-open')).toBeNull();
  });

  it('hides it on an entry posted by a business flow', () => {
    renderSection({ ...BASE, reference_type: 'expense' });
    expect(screen.queryByTestId('je-reversal-section')).toBeNull();
  });

  it('hides it while the lines are not loaded', () => {
    renderSection(BASE, 'unloaded');
    expect(screen.queryByTestId('je-reverse-open')).toBeNull();
  });
});

describe('JournalEntryReversalSection — links (L)', () => {
  it('a reversal links back to its original, by number, and offers no action', async () => {
    state.numbers = [{ id: ORIGINAL_ID, entry_number: 'JE-20261115-0004' }];
    renderSection({ ...BASE, id: REVERSAL_ID, entry_number: 'JE-20261201-0009', reverses: ORIGINAL_ID });
    const line = screen.getByTestId('je-drawer-reverses');
    expect(line).toHaveTextContent(/^Reverses/);
    const link = await within(line).findByRole('link', { name: 'Open journal entry JE-20261115-0004' });
    expect(link).toHaveAttribute('href', expect.stringContaining('?entry=JE-20261115-0004'));
    expect(screen.queryByTestId('je-reverse-open')).toBeNull();
  });

  it('a reversed original links to its reversal, and offers no action', async () => {
    state.numbers = [{ id: REVERSAL_ID, entry_number: 'JE-20261201-0009' }];
    renderSection({ ...BASE, reversed_by: REVERSAL_ID });
    const line = screen.getByTestId('je-drawer-reversed-by');
    expect(line).toHaveTextContent(/^Reversed by/);
    const link = await within(line).findByRole('link', { name: 'Open journal entry JE-20261201-0009' });
    expect(link).toHaveAttribute('href', expect.stringContaining('?entry=JE-20261201-0009'));
    expect(screen.queryByTestId('je-reverse-open')).toBeNull();
  });
});

describe('ReverseJournalEntryDialog (D)', () => {
  it('shows the swapped lines, today, and the irreversibility', () => {
    renderSection(BASE);
    const dialog = openDialog();
    const panel = within(dialog).getByTestId('je-reverse-consequence');
    // Le débit de loyer part au crédit, le crédit de banque part au débit.
    expect(panel).toHaveTextContent(/Credit\s*Rent expense · 6100/);
    expect(panel).toHaveTextContent(/Debit\s*Bank BCA · 1120/);
    expect(within(dialog).getByTestId('je-reverse-date')).toHaveTextContent(formatDateMediumWita(todayIsoDate()));
    expect(panel).toHaveTextContent(/cannot be undone/);
  });

  it('keeps the button disabled, and says why, until a reason of 3+ characters is given', () => {
    renderSection(BASE);
    const dialog = openDialog();
    const submit = within(dialog).getByTestId('je-reverse-submit');
    fireEvent.change(within(dialog).getByTestId('je-reverse-pin'), { target: { value: '285741' } });
    expect(submit).toBeDisabled();
    expect(submit).toHaveAttribute('aria-describedby', 'je-reverse-blocker');
    expect(within(dialog).getByTestId('je-reverse-blocker')).toHaveTextContent(/reason of 3 to 500 characters/);
    fireEvent.change(within(dialog).getByTestId('je-reverse-reason'), { target: { value: '  ab ' } });
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByTestId('je-reverse-reason'), { target: { value: 'Wrong account' } });
    expect(submit).toBeEnabled();
    expect(within(dialog).queryByTestId('je-reverse-blocker')).toBeNull();
  });

  it('calls the RPC with the entry, the trimmed reason, the PIN and a UUID key, then links the reversal', async () => {
    renderSection(BASE);
    const dialog = openDialog();
    fireEvent.change(within(dialog).getByTestId('je-reverse-reason'), { target: { value: '  Wrong account  ' } });
    fireEvent.change(within(dialog).getByTestId('je-reverse-pin'), { target: { value: '285741' } });
    fireEvent.click(within(dialog).getByTestId('je-reverse-submit'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, args] = rpc.mock.calls[0]!;
    expect(name).toBe('reverse_manual_je_v1');
    const { p_idempotency_key: key, ...rest } = args;
    expect(rest).toEqual({ p_je_id: ORIGINAL_ID, p_reason: 'Wrong account', p_manager_pin: '285741' });
    expect(key).toMatch(UUID_RE);
    // Le lien paraît sans attendre la liste, avec le numéro rendu par le serveur.
    const line = screen.getByTestId('je-drawer-reversed-by');
    expect(within(line).getByRole('link', { name: 'Open journal entry JE-20261201-0009' })).toBeInTheDocument();
    expect(screen.queryByTestId('je-reverse-open')).toBeNull();
  });

  it('a wrong PIN is said in plain words, clears the PIN only, and keeps the dialog', async () => {
    rpc.mockResolvedValue({ data: { ok: false, error: 'invalid_pin' }, error: null });
    renderSection(BASE);
    const dialog = openDialog();
    fireEvent.change(within(dialog).getByTestId('je-reverse-reason'), { target: { value: 'Wrong account' } });
    fireEvent.change(within(dialog).getByTestId('je-reverse-pin'), { target: { value: '111111' } });
    fireEvent.click(within(dialog).getByTestId('je-reverse-submit'));

    expect(await within(dialog).findByTestId('je-reverse-error')).toHaveTextContent('Invalid PIN.');
    expect(within(dialog).getByTestId('je-reverse-pin')).toHaveValue('');
    expect(within(dialog).getByTestId('je-reverse-reason')).toHaveValue('Wrong account');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a server refusal is translated, never shown as a raw code', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: 'period_locked: date 2026-12-01 falls in closed period' },
    });
    renderSection(BASE);
    const dialog = openDialog();
    fireEvent.change(within(dialog).getByTestId('je-reverse-reason'), { target: { value: 'Wrong account' } });
    fireEvent.change(within(dialog).getByTestId('je-reverse-pin'), { target: { value: '285741' } });
    fireEvent.click(within(dialog).getByTestId('je-reverse-submit'));

    const error = await within(dialog).findByTestId('je-reverse-error');
    expect(error).toHaveTextContent(/Today falls in a closed or locked period/);
    expect(error).not.toHaveTextContent('period_locked');
  });

  it('an answer that breaks the contract is refused, not trusted', async () => {
    rpc.mockResolvedValue({ data: { ok: true, je_id: REVERSAL_ID }, error: null });
    renderSection(BASE);
    const dialog = openDialog();
    fireEvent.change(within(dialog).getByTestId('je-reverse-reason'), { target: { value: 'Wrong account' } });
    fireEvent.change(within(dialog).getByTestId('je-reverse-pin'), { target: { value: '285741' } });
    fireEvent.click(within(dialog).getByTestId('je-reverse-submit'));

    expect(await within(dialog).findByTestId('je-reverse-error')).toHaveTextContent(/could not be read/);
    expect(screen.queryByTestId('je-drawer-reversed-by')).toBeNull();
  });
});

describe('parseReverseResult', () => {
  it('accepts the contract and rejects a foreign or partial answer', () => {
    expect(parseReverseResult(SUCCESS.data, ORIGINAL_ID)).toEqual({
      je_id: REVERSAL_ID, entry_number: 'JE-20261201-0009', entry_date: '2026-12-01',
      reverses: ORIGINAL_ID, replayed: false,
    });
    expect(parseReverseResult(SUCCESS.data, REVERSAL_ID)).toBeNull();
    expect(parseReverseResult({ ...SUCCESS.data, entry_date: 'today' }, ORIGINAL_ID)).toBeNull();
    expect(parseReverseResult('ok', ORIGINAL_ID)).toBeNull();
    expect(parseReverseResult(null, ORIGINAL_ID)).toBeNull();
  });
});

describe('useReverseManualJournalEntry — idempotency key (K)', () => {
  function setup() {
    const client = newClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    function Wrapper({ children }: PropsWithChildren) {
      return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    }
    const hook = renderHook(() => useReverseManualJournalEntry(), { wrapper: Wrapper });
    return { hook, invalidate };
  }
  const input = { entryId: ORIGINAL_ID, reason: 'Wrong account', managerPin: '285741' };
  const keyOf = (i: number): unknown => rpc.mock.calls[i]?.[1]?.p_idempotency_key;

  it('keeps the key after a refusal, renews it after a success, and invalidates the ledgers', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: false, error: 'invalid_pin' }, error: null });
    const { hook, invalidate } = setup();
    await act(async () => { await expect(hook.result.current.mutateAsync(input)).rejects.toThrow('invalid_pin'); });
    expect(invalidate).not.toHaveBeenCalled();
    await act(async () => { await hook.result.current.mutateAsync(input); });
    await act(async () => { await hook.result.current.mutateAsync(input); });

    expect(keyOf(0)).toBe(keyOf(1));
    expect(keyOf(2)).not.toBe(keyOf(1));
    for (const key of [JOURNAL_ENTRIES_KEY, JOURNAL_ENTRY_KEY, JE_LINES_KEY, GENERAL_LEDGER_KEY, TRIAL_BALANCE_KEY]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: key });
    }
  });
});
