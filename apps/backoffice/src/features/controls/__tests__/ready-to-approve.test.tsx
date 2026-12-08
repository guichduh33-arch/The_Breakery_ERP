// apps/backoffice/src/features/controls/__tests__/ready-to-approve.test.tsx
//
// ADR-061 — la section « Ready to approve » : groupes, sélection, appel de la
// RPC de validation déjà en service avec ses arguments, une clé d'idempotence
// par rapprochement (stable si l'on relance le même lot), arrêt du lot au
// premier PIN refusé, et résumé des échecs. `supabase.rpc` est le seul mock :
// les appelants réutilisés (`sendBankManage`, `useApproveExpense`) tournent
// pour de vrai.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

interface Reply { data: unknown; error: unknown }
const state = vi.hoisted(() => ({
  rpc: vi.fn((_fn: string, _args?: unknown): Promise<Reply> => Promise.resolve({ data: null, error: null })),
}));
vi.mock('@/lib/supabase.js', () => ({
  supabase: { rpc: (fn: string, args?: unknown) => state.rpc(fn, args) },
}));
vi.mock('@/stores/authStore.js', () => {
  const s = {
    user: { id: 'profile-1', role_code: 'SUPER_ADMIN' }, sessionToken: 'tok', isAuthenticated: true,
    isLoading: false, hasPermission: () => true,
  };
  const useAuthStore = (sel: (x: typeof s) => unknown) => sel(s);
  useAuthStore.getState = () => s;
  return { useAuthStore };
});

import { ReadyToApprove } from '../components/ReadyToApprove.js';

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const PAYLOAD = {
  bank: [
    { reconciliation_id: U(1), bank_line_ids: [U(11)], gl_line_ids: [U(21)], date: '2026-12-01', amount: 150000,
      bank_text: 'TRF SUPPLIER A', label: 'Supplier A (JE-1)', rule: 'exact' },
    { reconciliation_id: U(1), bank_line_ids: [U(12)], gl_line_ids: [U(22), U(23)], date: '2026-12-02', amount: 300000,
      bank_text: 'TRF SUPPLIER B', label: 'Supplier B (2 payments: JE-2, JE-3)', rule: 'grouped' },
  ],
  waste: [
    { declaration_id: U(31), product: 'Croissant', quantity: 2, waste_reason: 'burnt', value: 24000,
      declared_by: 'Baker', declared_at: '2026-12-07T08:00:00+08:00' },
  ],
  expenses: [
    { expense_id: U(41), expense_number: 'EXP-1', category: 'Gas', vendor: 'Pertamina', amount: 200000, usual_max: 250000,
      category_count_90d: 12, created_by: 'Manager', expense_date: '2026-12-06' },
    { expense_id: U(42), expense_number: 'EXP-2', category: 'Ice', vendor: null, amount: 50000, usual_max: 60000,
      category_count_90d: 8, created_by: 'Manager', expense_date: '2026-12-06' },
    { expense_id: U(43), expense_number: 'EXP-3', category: 'Ice', vendor: null, amount: 40000, usual_max: 60000,
      category_count_90d: 8, created_by: 'Manager', expense_date: '2026-12-07' },
  ],
};

let handlers: Record<string, (args: Record<string, unknown>) => Reply>;

beforeEach(() => {
  vi.clearAllMocks();
  handlers = {
    controls_conforming_v1: () => ({ data: PAYLOAD, error: null }),
    bank_reconciliation_match_v3: () => ({ data: { ok: true, match_id: U(99), amount: '150000' }, error: null }),
    approve_stock_declaration_v5: () => ({ data: { ok: true }, error: null }),
    approve_expense_v5: (a) => ({ data: { expense_id: a.p_expense_id, step: 1, of_total: 1, status: 'approved' }, error: null }),
  };
  state.rpc.mockImplementation((fn: string, args?: unknown) =>
    Promise.resolve(handlers[fn]?.((args ?? {}) as Record<string, unknown>) ?? { data: null, error: null }));
});
afterEach(cleanup);

function renderSection() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={qc}><ReadyToApprove /></QueryClientProvider>);
}
const callsOf = (fn: string) => state.rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a as Record<string, unknown>);

async function confirmBatch(kind: string, pin?: string) {
  fireEvent.click(await screen.findByTestId(`controls-ready-approve-${kind}`));
  const dialog = await screen.findByTestId('controls-batch-dialog');
  if (pin !== undefined) fireEvent.change(within(dialog).getByTestId('controls-batch-pin'), { target: { value: pin } });
  fireEvent.click(within(dialog).getByTestId('controls-batch-confirm'));
  return dialog;
}

describe('ReadyToApprove', () => {
  it('renders the three groups with what is needed to judge, all checked', async () => {
    renderSection();
    const bank = await screen.findByTestId('controls-ready-bank');
    expect(within(bank).getByText('Same day', { exact: false })).toBeInTheDocument();
    expect(within(bank).getByText('Grouped payments', { exact: false })).toBeInTheDocument();
    const expenses = screen.getByTestId('controls-ready-expenses');
    expect(within(expenses).getByText(/used 12 times in 90 days/)).toBeInTheDocument();
    expect(within(expenses).getAllByText(/Usual max/)).toHaveLength(3);
    expect(screen.getByTestId('controls-ready-waste')).toHaveTextContent('Croissant');
    expect(screen.getAllByRole('checkbox').every((c) => (c as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByTestId('controls-ready-approve-expenses')).toHaveTextContent('Approve 3 selected');
  });

  it('hides empty groups and says when there is nothing to approve', async () => {
    handlers.controls_conforming_v1 = () => ({ data: { bank: [], waste: [], expenses: [] }, error: null });
    renderSection();
    expect(await screen.findByTestId('controls-ready-empty')).toHaveTextContent('Nothing to approve');
    expect(screen.queryByTestId('controls-ready-bank')).toBeNull();
  });

  it('approves only the selected bank matches, one idempotency key each, stable on a re-run', async () => {
    renderSection();
    const bank = await screen.findByTestId('controls-ready-bank');
    // On décoche la seconde, puis on la recoche : la sélection suit.
    const boxes = within(bank).getAllByRole('checkbox');
    fireEvent.click(boxes[1]!);
    expect(screen.getByTestId('controls-ready-approve-bank')).toHaveTextContent('Approve 1 selected');
    fireEvent.click(boxes[1]!);

    // Le premier essai échoue sur la seconde ligne : on relance le même lot.
    handlers.bank_reconciliation_match_v3 = (a) => (a.p_bank_line_ids as string[])[0] === U(12)
      ? { data: null, error: { code: 'XX000', message: 'connection reset' } }
      : { data: { ok: true, match_id: U(99), amount: '150000' }, error: null };
    fireEvent.click(screen.getByTestId('controls-ready-approve-bank'));
    const dialog = await screen.findByTestId('controls-batch-dialog');
    // Récapitulatif avant exécution : nombre et total (150 000 + 300 000).
    expect(within(dialog).getByTestId('controls-batch-recap')).toHaveTextContent('2 items');
    expect(within(dialog).getByTestId('controls-batch-recap')).toHaveTextContent('450.000');
    expect(callsOf('bank_reconciliation_match_v3')).toHaveLength(0);
    fireEvent.click(within(dialog).getByTestId('controls-batch-confirm'));
    expect(await within(dialog).findByTestId('controls-batch-summary')).toHaveTextContent('1 approved, 1 failed.');
    const first = callsOf('bank_reconciliation_match_v3');
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({ p_reconciliation_id: U(1), p_bank_line_ids: [U(11)], p_gl_line_ids: [U(21)] });
    expect(first[1]).toMatchObject({ p_bank_line_ids: [U(12)], p_gl_line_ids: [U(22), U(23)] });
    expect(first[0]!.p_idempotency_key).not.toBe(first[1]!.p_idempotency_key);

    fireEvent.click(within(dialog).getByTestId('controls-batch-close'));
    await confirmBatch('bank');
    await waitFor(() => { expect(callsOf('bank_reconciliation_match_v3')).toHaveLength(4); });
    const second = callsOf('bank_reconciliation_match_v3').slice(2);
    expect(second.map((a) => a.p_idempotency_key)).toEqual(first.map((a) => a.p_idempotency_key));
    // La liste conforme est relue après chaque lot.
    expect(callsOf('controls_conforming_v1').length).toBeGreaterThan(1);
  });

  it('approves waste declarations with the existing RPC', async () => {
    renderSection();
    const dialog = await confirmBatch('waste');
    expect(await within(dialog).findByTestId('controls-batch-summary')).toHaveTextContent('1 approved, 0 failed.');
    expect(callsOf('approve_stock_declaration_v5')).toEqual([{ p_declaration_id: U(31) }]);
  });

  it('asks the PIN once and stops the batch at the first invalid_pin', async () => {
    handlers.approve_expense_v5 = () => ({ data: { ok: false, error: 'invalid_pin' }, error: null });
    renderSection();
    fireEvent.click(await screen.findByTestId('controls-ready-approve-expenses'));
    const dialog = await screen.findByTestId('controls-batch-dialog');
    expect(within(dialog).getByTestId('controls-batch-confirm')).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId('controls-batch-pin'), { target: { value: '123456' } });
    fireEvent.click(within(dialog).getByTestId('controls-batch-confirm'));

    expect(await within(dialog).findByTestId('controls-batch-summary'))
      .toHaveTextContent('0 approved, 1 failed, 2 not processed.');
    expect(within(dialog).getByTestId('controls-batch-stopped')).toHaveTextContent('Wrong PIN');
    expect(callsOf('approve_expense_v5')).toEqual([{ p_expense_id: U(41), p_manager_pin: '123456' }]);
  });

  it('runs expenses sequentially and lists each failure with an English reason', async () => {
    let inFlight = 0; let maxInFlight = 0;
    state.rpc.mockImplementation(async (fn: string, args?: unknown) => {
      const a = (args ?? {}) as Record<string, unknown>;
      if (fn !== 'approve_expense_v5') return handlers[fn]?.(a) ?? { data: null, error: null };
      inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return a.p_expense_id === U(42)
        ? { data: null, error: { code: 'P0001', message: 'approve_expense_v5: expense x is not submitted (current=approved)' } }
        : handlers.approve_expense_v5!(a);
    });
    renderSection();
    const dialog = await confirmBatch('expenses', '654321');
    expect(await within(dialog).findByTestId('controls-batch-summary')).toHaveTextContent('2 approved, 1 failed.');
    expect(within(dialog).getByTestId('controls-batch-failures'))
      .toHaveTextContent('EXP-2 · Ice — This expense is no longer waiting for approval.');
    expect(callsOf('approve_expense_v5').map((a) => a.p_expense_id)).toEqual([U(41), U(42), U(43)]);
    expect(maxInFlight).toBe(1);
  });

  it('maps super_admin_only on the list to an English message', async () => {
    handlers.controls_conforming_v1 = () => ({ data: null, error: { code: 'P0003', message: 'super_admin_only' } });
    renderSection();
    expect(await screen.findByTestId('controls-ready-error')).toHaveTextContent('Only the owner can approve');
  });
});
