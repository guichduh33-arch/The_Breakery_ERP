// Lot F5 (audit Finance 2026-11-30) — le hub Finance à valeurs.
//
// Ce que le lot promet, et que ces tests tiennent :
//   F5-01 chaque tuile lit le hook de SA page avec les MÊMES arguments, et
//         affiche le chiffre que la page affiche ;
//   F5-02 chaque tuile ouvre sa page avec le bon contexte (période, statut) ;
//   F5-03 une tuile sans droit disparaît, et ne lance aucune requête.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatCurrency } from '@breakery/utils';
import { FINANCE_ROUTES } from '@/layouts/financeAccess.js';
import {
  draftZReports, EXPENSE_COUNTERS_UNFILTERED, lastClosedPeriod, latestStatement, monthOf,
  periodMonthLabel, withQuery, zReportsQueueText,
} from '../utils/financeOverview.js';
import { overviewSections, visibleSections } from '../components/financeOverviewTiles.js';
import type { FiscalPeriodRow } from '../hooks/useFiscalPeriods.js';

// ── Hooks des pages cibles, espionnés ──────────────────────────────────────
const hooks = vi.hoisted(() => ({
  useCashWallets:      vi.fn(),
  useBankList:         vi.fn(),
  useArAging:          vi.fn(),
  useSupplierPayments: vi.fn(),
  useExpenseCounters:  vi.fn(),
  useProfitLoss:       vi.fn(),
  usePb1Report:        vi.fn(),
  useZReports:         vi.fn(),
  useFiscalPeriods:    vi.fn(),
  useTrialBalance:     vi.fn(),
  useJournalEntries:   vi.fn(),
  useChartOfAccounts:  vi.fn(),
}));
vi.mock('../hooks/useCashWallets.js', () => ({ useCashWallets: hooks.useCashWallets }));
vi.mock('../bank-reconciliation/useBankQueries.js', () => ({ useBankList: hooks.useBankList }));
vi.mock('@/features/reports/hooks/useArAging.js', () => ({ useArAging: hooks.useArAging }));
vi.mock('@/features/reports/hooks/useSupplierPayments.js', () => ({ useSupplierPayments: hooks.useSupplierPayments }));
vi.mock('@/features/expenses/hooks/useExpenseCounters.js', () => ({ useExpenseCounters: hooks.useExpenseCounters }));
vi.mock('@/features/reports/hooks/useProfitLoss.js', () => ({ useProfitLoss: hooks.useProfitLoss }));
vi.mock('@/features/reports/hooks/usePb1Report.js', () => ({ usePb1Report: hooks.usePb1Report }));
vi.mock('@/features/cash-register/hooks/useZReports.js', () => ({ useZReports: hooks.useZReports }));
vi.mock('../hooks/useFiscalPeriods.js', () => ({ useFiscalPeriods: hooks.useFiscalPeriods }));
vi.mock('../hooks/useTrialBalance.js', () => ({ useTrialBalance: hooks.useTrialBalance }));
vi.mock('../hooks/useJournalEntries.js', () => ({ useJournalEntries: hooks.useJournalEntries }));
vi.mock('../hooks/useChartOfAccounts.js', () => ({ useChartOfAccounts: hooks.useChartOfAccounts }));

let perms = new Set<string>();
let role = 'SUPER_ADMIN';
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({
    hasPermission: (p: string) => perms.has(p),
    user: { role_code: role },
  }),
}));

import AccountingIndexPage from '../pages/AccountingIndexPage.js';

const ok = <T,>(data: T) => ({ data, isLoading: false, isError: false });

function seedHooks(): void {
  hooks.useCashWallets.mockReturnValue(ok([
    { account_code: '1110', account_name: 'Cash to deposit', balance: 1_000_000 },
    { account_code: '11101', account_name: 'Safe', balance: 2_500_000 },
    { account_code: '1119', account_name: 'Cash drawer', balance: 999_999 },
  ]));
  // Ordre de la RPC = uuid : le relevé de novembre n'est pas en tête.
  hooks.useBankList.mockReturnValue(ok({ pages: [{ items: [
    { period_end: '2026-10-31', status: 'finalized' },
    { period_end: '2026-11-30', status: 'draft' },
  ], next: null }] }));
  hooks.useArAging.mockReturnValue(ok({ summary: { total_outstanding: 4_200_000, overdue_total: 1_200_000 } }));
  hooks.useSupplierPayments.mockReturnValue(ok({ summary: { outstanding_total: 900_000, open_po_count: 2 } }));
  hooks.useExpenseCounters.mockReturnValue(ok({
    all: { count: 9, amount: 5_000_000 }, draft: { count: 1, amount: 0 },
    submitted: { count: 3, amount: 750_000 }, approved: { count: 0, amount: 0 },
    rejected: { count: 0, amount: 0 }, paid: { count: 5, amount: 4_250_000 },
  }));
  hooks.useProfitLoss.mockReturnValue(ok({ net_profit: -12_400_000, gross_profit: 40_000_000, revenue: { total: 100_000_000 } }));
  hooks.usePb1Report.mockReturnValue(ok({ pb1_payable: 3_300_000 }));
  hooks.useZReports.mockReturnValue(ok({ rows: [{ status: 'draft' }, { status: 'signed' }, { status: 'draft' }], total: 3 }));
  hooks.useFiscalPeriods.mockReturnValue(ok([
    { id: 'a', period_start: '2026-11-01', period_end: '2026-11-30', status: 'open', closed_at: null, locked_at: null },
    { id: 'b', period_start: '2026-10-01', period_end: '2026-10-31', status: 'locked', closed_at: null, locked_at: null },
  ]));
  hooks.useTrialBalance.mockReturnValue(ok({ balanced: true, lines: [{}, {}], delta: 0 }));
  hooks.useJournalEntries.mockReturnValue(ok({ pages: [{ rows: [{ entry_number: 'JE-0042' }], total: 42 }] }));
  hooks.useChartOfAccounts.mockReturnValue(ok([{ is_active: true }, { is_active: false }]));
}

const ALL = [
  'accounting.read', 'accounting.cash.read', 'accounting.bank.read', 'reports.financial.read',
  'reports.statements.read', 'zreports.read', 'accounting.gl.read', 'accounting.tb.read',
  'accounting.coa.read', 'expenses.read', 'expenses.approve', 'expenses.pay',
];

function renderHub(): void {
  render(<MemoryRouter><AccountingIndexPage /></MemoryRouter>);
}
const tile = (id: string) => screen.getByTestId(`overview-tile-${id}`);

beforeEach(() => {
  vi.clearAllMocks();
  perms = new Set(ALL);
  role = 'SUPER_ADMIN';
  seedHooks();
});

describe('pure helpers', () => {
  it('builds a link without empty parameters', () => {
    expect(withQuery('/x', { start: '2026-12-01', end: '' })).toBe('/x?start=2026-12-01');
    expect(withQuery('/x', {})).toBe('/x');
  });

  it('finds the most recent closed or locked period', () => {
    const rows = [
      { id: '1', period_start: '2026-09-01', status: 'closed' },
      { id: '2', period_start: '2026-11-01', status: 'open' },
      { id: '3', period_start: '2026-10-01', status: 'locked' },
    ] as FiscalPeriodRow[];
    expect(lastClosedPeriod(rows)?.id).toBe('3');
    expect(lastClosedPeriod([])).toBeNull();
  });

  it('never claims every Z-report is signed on a capped read', () => {
    expect(zReportsQueueText(0, 3, 3)).toBe('All reports signed');
    expect(zReportsQueueText(2, 3, 3)).toBe('2 to sign');
    expect(zReportsQueueText(0, 200, 250)).toBe('None to sign in the 200 most recent');
    expect(zReportsQueueText(4, 200, 250)).toBe('At least 4 to sign');
  });

  it('takes the latest bank statement by period end, not by list order', () => {
    expect(latestStatement([
      { id: 'a', period_end: '2026-10-31' }, { id: 'b', period_end: '2026-11-30' }, { id: 'c', period_end: '2026-09-30' },
    ])?.id).toBe('b');
    expect(latestStatement([])).toBeNull();
  });

  it('reads month and labels', () => {
    expect(monthOf('2026-12-01')).toEqual({ year: 2026, month: 12 });
    expect(periodMonthLabel('2026-10-01')).toBe('Oct 2026');
    expect(draftZReports([{ status: 'draft' }, { status: 'voided' }])).toBe(1);
  });
});

describe('F5-01 — each tile reads its page hook, with the same arguments', () => {
  it('asks each hook what its page asks', () => {
    renderHub();
    const period = { start: expect.stringMatching(/^\d{4}-\d{2}-01$/) as string, end: expect.any(String) as string };
    expect(hooks.useProfitLoss).toHaveBeenCalledWith(period.start, period.end);
    expect(hooks.useSupplierPayments).toHaveBeenCalledWith(expect.objectContaining(period));
    // La page des dépenses ouverte sans filtre compte sous ces arguments exacts.
    expect(hooks.useExpenseCounters).toHaveBeenCalledWith(EXPENSE_COUNTERS_UNFILTERED);
    expect(hooks.useZReports).toHaveBeenCalledWith({});
    expect(hooks.useBankList).toHaveBeenCalledWith('');
    expect(hooks.useArAging).toHaveBeenCalledWith();
    // Balance et journal : la MÊME période que les liens, pas une seconde lecture de l'horloge.
    const [pnlStart, pnlEnd] = hooks.useProfitLoss.mock.calls[0] as [string, string];
    expect(hooks.useTrialBalance).toHaveBeenCalledWith(pnlStart, pnlEnd);
    expect(hooks.useJournalEntries).toHaveBeenCalledWith({ startDate: pnlStart, endDate: pnlEnd });
    const pb1Arg = hooks.usePb1Report.mock.calls[0]?.[0] as { year: number; month: number };
    expect(pb1Arg.month).toBeGreaterThanOrEqual(1);
    expect(Object.keys(pb1Arg).sort()).toEqual(['month', 'year']);
  });

  it('shows the figure the page shows', () => {
    renderHub();
    // Cash on hand : 1110 + 11101, le tiroir (1119) n'en fait pas partie.
    expect(tile('cash')).toHaveTextContent(formatCurrency(3_500_000));
    expect(tile('cash')).not.toHaveTextContent(formatCurrency(4_499_999));
    expect(tile('bank')).toHaveTextContent('in progress');
    expect(tile('bank')).toHaveTextContent('30');
    expect(tile('receivables')).toHaveTextContent(formatCurrency(4_200_000));
    expect(tile('receivables')).toHaveTextContent(`${formatCurrency(1_200_000)} overdue`);
    expect(tile('payables')).toHaveTextContent(`${formatCurrency(900_000)} on 2 POs`);
    expect(tile('expenses-to-approve')).toHaveTextContent(`3 · ${formatCurrency(750_000)}`);
    expect(tile('expenses-to-pay')).toHaveTextContent('Nothing to pay');
    expect(tile('net-profit')).toHaveTextContent(`${formatCurrency(-12_400_000)} · loss`);
    expect(tile('gross-margin')).toHaveTextContent('40');
    expect(tile('pb1')).toHaveTextContent(formatCurrency(3_300_000));
    expect(tile('z-reports')).toHaveTextContent('2 to sign');
    expect(tile('period-close')).toHaveTextContent('Oct 2026 locked');
    expect(tile('trial-balance')).toHaveTextContent('Balanced · 2 accounts');
    expect(tile('journal')).toHaveTextContent('42 this month · last JE-0042');
  });

  it('shows a dash, never a zero, when a figure fails to load', () => {
    hooks.useArAging.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    renderHub();
    expect(within(tile('receivables')).getByText('—')).toBeInTheDocument();
  });
});

describe('F5-02 — each tile opens its page with the right context', () => {
  const period = { start: '2026-12-01', end: '2026-12-15' };
  const byId = new Map(overviewSections(period).flatMap((s) => s.tiles).map((t) => [t.id, t.to]));

  it.each([
    ['payables',            `${FINANCE_ROUTES.payables}?start=2026-12-01&end=2026-12-15`],
    ['net-profit',          `${FINANCE_ROUTES.profitLoss}?start=2026-12-01&end=2026-12-15`],
    ['gross-margin',        `${FINANCE_ROUTES.profitLoss}?start=2026-12-01&end=2026-12-15`],
    ['pb1',                 `${FINANCE_ROUTES.pb1}?start=2026-12-01&end=2026-12-15`],
    ['trial-balance',       `${FINANCE_ROUTES.trialBalance}?start=2026-12-01&end=2026-12-15`],
    ['journal',             `${FINANCE_ROUTES.journal}?start=2026-12-01&end=2026-12-15`],
    ['expenses-to-approve', `${FINANCE_ROUTES.expenses}?status=submitted`],
    ['expenses-to-pay',     `${FINANCE_ROUTES.expenses}?status=approved`],
    ['z-reports',           `${FINANCE_ROUTES.zReports}?status=draft`],
    ['cash',                FINANCE_ROUTES.cash],
    ['period-close',        FINANCE_ROUTES.periodClose],
  ])('%s → %s', (id, to) => {
    expect(byId.get(id)).toBe(to);
  });

  it('renders each tile as a link to that address', () => {
    renderHub();
    expect(tile('expenses-to-approve')).toHaveAttribute('href', `${FINANCE_ROUTES.expenses}?status=submitted`);
  });
});

describe('F5-03 — a tile without the right disappears, like the menu entry', () => {
  const period = { start: '2026-12-01', end: '2026-12-15' };
  const ids = (p: string[], r = 'MANAGER') =>
    visibleSections(period, (c) => p.includes(c), r).flatMap((s) => s.tiles.map((t) => t.id));

  it('owner: every tile', () => {
    expect(ids(ALL, 'SUPER_ADMIN')).toHaveLength(15);
  });

  it('reader of all expenses: both expense queues', () => {
    expect(ids(['expenses.read'])).toEqual(['expenses-to-approve', 'expenses-to-pay']);
  });

  it('approver or payer without the read right: no queue — RLS would show only their own lines', () => {
    // `expenses_select_auth` : lecture générale réservée à expenses.read /
    // expenses.manage. Sinon la tuile dirait « Nothing to approve » sur une
    // file pleine.
    expect(ids(['expenses.approve'])).toEqual([]);
    expect(ids(['expenses.pay'])).toEqual([]);
  });

  it('accountant reading the books: ledger and statements, no cash', () => {
    const got = ids(['accounting.read', 'accounting.gl.read', 'accounting.tb.read', 'accounting.coa.read',
      'reports.statements.read', 'reports.financial.read']);
    expect(got).toEqual(expect.arrayContaining(['net-profit', 'trial-balance', 'journal', 'period-close', 'pb1']));
    expect(got).not.toContain('cash');
    expect(got).not.toContain('bank');
  });

  it('mounts no value, so sends no request, for a hidden tile', () => {
    perms = new Set(['expenses.read']);
    renderHub();
    expect(hooks.useProfitLoss).not.toHaveBeenCalled();
    expect(hooks.useCashWallets).not.toHaveBeenCalled();
    expect(screen.queryByTestId('overview-section-results')).toBeNull();
    expect(tile('expenses-to-approve')).toBeInTheDocument();
  });

  it('says so when nothing is visible', () => {
    perms = new Set();
    renderHub();
    expect(screen.getByText(/permission to view any finance area/)).toBeInTheDocument();
  });
});
