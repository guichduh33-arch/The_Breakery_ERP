import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { bankCatalogFixture, bankDetailFixture, fixtureAccount, fixtureGl, fixtureMatch, fixtureRec } from './fixtures.js';
import { financialTestAuth, installFinancialBrowser, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';
const state = vi.hoisted<{ hasNextPage: boolean; isFetching: boolean; detail: unknown }>(() => ({ hasNextPage: false,isFetching: false,detail: null }));
vi.mock('@/stores/authStore.js',async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));
vi.mock('../useBankQueries.js',() => ({
  useBankDetail: () => ({ data: { pages: [state.detail] },isFetching: state.isFetching,isError: false,error: null,hasNextPage: state.hasNextPage,refetch: vi.fn() }),
  useBankSuggestions: () => ({ data: { pages: [{ items: [] }] },isLoading: false,error: null,hasNextPage: false }),
  useBankClearing: () => ({ data: { pages: [] },isLoading: false,error: null,hasNextPage: false }),
  useBankClearingDays: () => ({ data: [],isLoading: false,error: null }),
}));
vi.mock('@/lib/supabase.js',() => ({ supabase: { rpc: () => { throw new Error('Unexpected mutation'); } } }));
import { BankWorkspace } from '../BankWorkspace.js';
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient()}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
describe('bank workspace',() => {
  beforeEach(() => { installFinancialBrowser(); resetFinancialSession(); state.detail = structuredClone(bankDetailFixture); state.hasNextPage = false; state.isFetching = false; });
  it('offers a grouped exact match and keeps fractional amounts visible',() => {
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    const button = screen.getByRole('button',{ name: 'Review match' }); expect(button).toBeDisabled();
    const checks = screen.getAllByRole('checkbox').filter((node) => node.getAttribute('aria-label')?.startsWith('Select'));
    expect(checks).toHaveLength(2); checks.forEach((node) => fireEvent.click(node));
    expect(button).toBeEnabled(); fireEvent.click(button);
    expect(screen.getByText(/Match 1 bank movements with 1 ledger lines/)).toBeInTheDocument();
    expect(screen.getAllByText('Rp 1.379.998,62').length).toBeGreaterThan(0);
  });
  it('refuses a one-cent mismatch',() => {
    const value = structuredClone(bankDetailFixture); value.gl_lines[0]!.amount = '1379998.61'; state.detail = value;
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    screen.getAllByRole('checkbox').filter((node) => node.getAttribute('aria-label')?.startsWith('Select')).forEach((node) => fireEvent.click(node));
    expect(screen.getByRole('button',{ name: 'Review match' })).toBeDisabled(); expect(screen.getByText('Rp 0,01')).toBeInTheDocument();
  });
  it('turns a selection that differs by a bank fee into a prefilled fee entry',() => {
    const value = structuredClone(bankDetailFixture); value.bank_lines[0]!.amount = '1377498.62'; state.detail = value;
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    screen.getAllByRole('checkbox').filter((node) => node.getAttribute('aria-label')?.startsWith('Select')).forEach((node) => fireEvent.click(node));
    expect(screen.getByRole('button',{ name: 'Review match' })).toBeDisabled();
    expect(screen.getByText(/The bank kept Rp 2.500 as a fee/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{ name: 'Match with fee Rp 2.500' }));
    expect(screen.getByLabelText('Entry type')).toHaveValue('net_fee');
    expect(screen.getByText('Amounts check out')).toBeInTheDocument();
  });
  it('shows progress and the remaining amount to explain',() => {
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    expect(screen.getByRole('progressbar',{ name: 'Bank lines explained' })).toHaveAttribute('aria-valuenow','0');
    expect(screen.getByText(/^1 bank line open/)).toBeInTheDocument();
  });
  it('keeps finalization blocked until all pages and all bank lines are resolved',() => {
    state.hasNextPage = true;
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    expect(screen.getByRole('button',{ name: 'Finalize' })).toBeDisabled();
  });
  it('locks finalized snapshots and shows source drift without replacing the frozen balances',() => {
    const value = structuredClone(bankDetailFixture); value.reconciliation.status = 'finalized';
    value.bank_lines[0]!.match_id = fixtureMatch; value.gl_lines[0]!.match_id = fixtureMatch;
    value.source_integrity = { state: 'changed',recorded_gl_closing: '1379998.62',current_gl_closing: '1379998.63' }; state.detail = value;
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    expect(screen.getByRole('alert')).toHaveTextContent('ledger changed');
    expect(screen.getByRole('button',{ name: 'Finalize' })).toBeDisabled();
    expect(screen.queryByRole('button',{ name: 'Settlement / fees' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox',{ name: 'Unmatched only' }));
    expect(screen.getAllByRole('checkbox').filter((node) => node.getAttribute('aria-label')?.startsWith('Select'))).toHaveLength(2);
    screen.getAllByRole('checkbox').filter((node) => node.getAttribute('aria-label')?.startsWith('Select')).forEach((node) => expect(node).toBeDisabled());
  });
  it('marks a bank line held by a posted entry and offers to reverse that entry (ADR-057)',() => {
    const value = structuredClone(bankDetailFixture);
    value.entries = [{ id: fixtureMatch,kind: 'net_fee',journal_entry_id: fixtureGl,fee_amount: '99900.00',bank_line_ids: [value.bank_lines[0]!.id],
      reversed_at: null,reversal_reason: '',reversal_journal_entry_id: null,reversal_match_id: null }];
    state.detail = value;
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    expect(screen.getByText(/Held by a posted bank entry/)).toBeInTheDocument();
    const bankCheck = screen.getAllByRole('checkbox').find((node) => node.getAttribute('aria-label')?.startsWith('Select Bank statement'));
    expect(bankCheck).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{ name: 'Reverse' }));
    const review = screen.getByRole('button',{ name: 'Review reversal' }); expect(review).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reason for reversal'),{ target: { value: 'Fee posted by mistake' } });
    fireEvent.click(review);
    expect(screen.getByRole('heading',{ name: 'Reverse bank entry' })).toBeInTheDocument();
    expect(screen.getByText('Reason: Fee posted by mistake')).toBeInTheDocument();
    expect(screen.getByLabelText('Manager PIN')).toBeInTheDocument();
  });
  it('frees the line and hides the action once the entry is reversed',() => {
    const value = structuredClone(bankDetailFixture);
    value.entries = [{ id: fixtureMatch,kind: 'net_fee',journal_entry_id: fixtureGl,fee_amount: '99900.00',bank_line_ids: [value.bank_lines[0]!.id],
      reversed_at: '2026-12-06T10:00:00+08:00',reversal_reason: 'Fee posted by mistake',reversal_journal_entry_id: fixtureAccount,reversal_match_id: fixtureMatch }];
    value.gl_lines[0]!.match_id = fixtureMatch;
    state.detail = value;
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    fireEvent.click(screen.getByRole('checkbox',{ name: 'Unmatched only' }));
    expect(screen.getByText('Reversed entry')).toBeInTheDocument();
    expect(screen.queryByRole('button',{ name: 'Remove match' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Held by a posted bank entry/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button',{ name: 'Reverse' })).not.toBeInTheDocument();
    expect(screen.getByText(/Reversed: Fee posted by mistake/)).toBeInTheDocument();
    expect(screen.getByText('Bank fees posted').nextElementSibling).toHaveTextContent('Rp 0');
  });
  it('hides monetary actions for read-only users',() => {
    financialTestAuth.setState({ hasPermission: (permission) => permission === 'accounting.bank.read' });
    render(<BankWorkspace reconciliationId={fixtureRec} catalog={bankCatalogFixture} />,{ wrapper });
    for (const name of ['Finalize','Statement balances','Add statement file','Settlement / fees','Review match']) expect(screen.queryByRole('button',{ name })).not.toBeInTheDocument();
  });
});
