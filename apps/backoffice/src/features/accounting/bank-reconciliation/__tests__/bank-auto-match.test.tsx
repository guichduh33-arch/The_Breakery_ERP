import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';
const mockRpc = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: { code: string; message: string } | null }>>());
vi.mock('@/lib/supabase.js',() => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));
vi.mock('@/stores/authStore.js',async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));
import { parseDetail, parseSuggestions, type GlLine } from '../contracts.js';
import { sortLines } from '../lineSort.js';
import { BankLedgerGaps, ledgerGaps } from '../BankLedgerGaps.js';
import { BankSuggestions } from '../BankSuggestions.js';

const rec = '11111111-1111-4111-8111-111111111111';
const b1 = '22222222-2222-4222-8222-222222222221';
const b2 = '22222222-2222-4222-8222-222222222222';
const g1 = '44444444-4444-4444-8444-444444444441';
const g2 = '44444444-4444-4444-8444-444444444442';
const g3 = '44444444-4444-4444-8444-444444444443';
const m1 = '55555555-5555-4555-8555-555555555551';
const gl = (id: string, date: string, amount: string, extra: Partial<GlLine> = {}): GlLine => ({ id, entry_date: date, entry_number: `JE-${id.slice(-1)}`, amount,
  description: 'Payment', reference_type: 'purchase_payment', match_id: null, account_code: '1112', counterparty: null, counterparty_kind: null, ...extra });
const suggestionPage = { items: [
  { bank_line_id: b1, bank_ordinal: 1, gl_line_ids: [g1], bank_date: '2026-10-03', bank_amount: -500000, bank_description: '"TRF SUPPLIER"', label: 'PT Tepung (JE-1)', rule: 'date_shift' },
  { bank_line_id: b2, bank_ordinal: 2, gl_line_ids: [g3, g2], bank_date: '2026-10-05', bank_amount: -900000, bank_description: 'TRF BATCH', label: 'CV Gula (2 payments: JE-2, JE-3)', rule: 'grouped' },
], next_after: null };
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

describe('bank reconciliation: sorting, counterparty, gaps and match all',() => {
  beforeEach(() => { mockRpc.mockReset(); resetFinancialSession(); });

  it('sorts by amount size on either sign, and by counterparty name before the label',() => {
    const lines = [{ date: '2026-10-02', label: 'zeta', amount: '-300.00', party: null }, { date: '2026-10-01', label: 'beta', amount: '50.00', party: 'Alpha Co' },
      { date: '2026-10-03', label: 'gamma', amount: '1200.00', party: null }];
    expect(sortLines(lines,'amount_desc').map((l) => l.amount)).toEqual(['1200.00','-300.00','50.00']);
    expect(sortLines(lines,'amount_asc').map((l) => l.amount)).toEqual(['50.00','-300.00','1200.00']);
    expect(sortLines(lines,'name').map((l) => l.party ?? l.label)).toEqual(['Alpha Co','gamma','zeta']);
    expect(sortLines(lines,'date').map((l) => l.date)).toEqual(['2026-10-01','2026-10-02','2026-10-03']);
  });

  it('parses the ledger counterparty and the suggestion rule, and refuses an unknown rule',() => {
    const detail = parseDetail({ reconciliation: { id: rec,account_id: b1,period_start: '2026-10-01',period_end: '2026-10-31',status: 'draft',opening_balance: null,closing_balance: null },
      bank_lines: [],gl_lines: [{ id: g1,entry_date: '2026-10-02',entry_number: 'JE-1',amount: -500000,match_id: null,counterparty: 'PT Tepung',counterparty_kind: 'supplier' }],
      matches: [],imports: [],entries: [],balances: { bank_opening: null,bank_closing: null,gl_opening: 0,gl_closing: 0,bank_total: 0 },
      next_bank_after: null,next_gl_after: null,match_history_truncated: false });
    expect(detail.gl_lines[0]).toMatchObject({ counterparty: 'PT Tepung',counterparty_kind: 'supplier' });
    expect(parseSuggestions(suggestionPage).items[1]).toMatchObject({ gl_line_ids: [g3,g2],rule: 'grouped' });
    expect(() => parseSuggestions({ items: [{ ...suggestionPage.items[0],rule: 'fuzzy' }],next_after: null })).toThrow('Invalid suggestion rule.');
  });

  it('flags ledger entries with no bank line once they are older than the clearing window',() => {
    const gaps = ledgerGaps([gl(g1,'2026-10-20','-100.00'), gl(g2,'2026-10-29','-200.00'), gl(g3,'2026-10-01','-50.00',{ match_id: m1 }),
      gl(m1,'2026-09-25','-70.00',{ outside_period: true })],'2026-10-31');
    expect(gaps.map((g) => [g.line.id,g.age,g.overdue])).toEqual([[g1,11,true],[g2,2,false]]);
    expect(ledgerGaps([gl(g1,'2026-10-20','-100.00')],'2026-10-31',new Set([g1]))[0]).toMatchObject({ overdue: false,suggested: true });
    render(<BankLedgerGaps gl={[gl(g1,'2026-10-20','-100.00',{ counterparty: 'PT Tepung',counterparty_kind: 'supplier' }), gl(g2,'2026-10-29','-200.00'),
      gl(g3,'2026-10-02','300.00'), gl(m1,'2026-10-03','-40.00')]} statementEnd="2026-10-31" allLoaded suggested={new Set([m1])} />);
    expect(screen.getByRole('status')).toHaveTextContent('2 to check (paid out -Rp 100, received Rp 300) · 1 with a suggested match · 1 recent, may still clear.');
    expect(screen.getByText('Match suggested')).toBeInTheDocument();
    expect(screen.getByText('PT Tepung')).toBeInTheDocument();
    expect(screen.getByText('No bank line after 11 days')).toBeInTheDocument();
    expect(screen.getAllByText('Supplier payment')).toHaveLength(4);
  });

  it('matches every loaded suggestion after one confirmation, one call per suggestion',async () => {
    mockRpc.mockImplementation((name: unknown) => Promise.resolve(name === 'bank_reconciliation_suggestions_v2'
      ? { data: suggestionPage,error: null } : { data: { ok: true,match_id: m1,amount: -500000 },error: null }));
    render(<BankSuggestions reconciliationId={rec} editable onReview={vi.fn()} />,{ wrapper });
    expect(await screen.findByText('Date shifted')).toBeInTheDocument();
    expect(screen.getByText('CV Gula (2 payments: JE-2, JE-3)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{ name: 'Match all 2' }));
    expect(mockRpc.mock.calls.filter(([n]) => n === 'bank_reconciliation_match_v3')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button',{ name: 'Confirm 2 matches' }));
    await waitFor(() => expect(screen.getByText('2 of 2 matched.')).toBeInTheDocument());
    const calls = mockRpc.mock.calls.filter(([n]) => n === 'bank_reconciliation_match_v3').map(([,args]) => args as Record<string, unknown>);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ p_reconciliation_id: rec,p_bank_line_ids: [b2],p_gl_line_ids: [g2,g3] });
    expect(new Set(calls.map((c) => c.p_idempotency_key)).size).toBe(2);
  });

  it('stops at the first refusal and says how many were linked',async () => {
    mockRpc.mockImplementation((name: unknown, args: unknown) => {
      if (name === 'bank_reconciliation_suggestions_v2') return Promise.resolve({ data: suggestionPage,error: null });
      return Promise.resolve((args as { p_bank_line_ids: string[] }).p_bank_line_ids[0] === b1
        ? { data: null,error: { code: '22023',message: 'gl_line_unavailable' } } : { data: { ok: true,match_id: m1,amount: 1 },error: null });
    });
    render(<BankSuggestions reconciliationId={rec} editable onReview={vi.fn()} />,{ wrapper });
    fireEvent.click(await screen.findByRole('button',{ name: 'Match all 2' }));
    fireEvent.click(screen.getByRole('button',{ name: 'Confirm 2 matches' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('0 of 2 matched. Stopped: gl_line_unavailable');
    expect(mockRpc.mock.calls.filter(([n]) => n === 'bank_reconciliation_match_v3')).toHaveLength(1);
  });

  it('offers no match button when the statement cannot be edited',async () => {
    mockRpc.mockResolvedValue({ data: suggestionPage,error: null });
    render(<BankSuggestions reconciliationId={rec} editable={false} onReview={vi.fn()} />,{ wrapper });
    expect(await screen.findByRole('button',{ name: 'Match all 2' })).toBeDisabled();
  });
});
