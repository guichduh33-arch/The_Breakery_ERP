// Lot F7-01/02 (audit Finance 2026-11-30) — la liste des dépenses fenêtrée et
// rangée par urgence. On prouve le planificateur pur, les tranches, l'agrégat
// des compteurs et l'identité du prédicat entre table et compteurs.

import { describe, expect, it } from 'vitest';
import {
  EXPENSES_PAGE_SIZE,
  expensePhases,
  planExpenseWindow,
} from '../hooks/useExpensesWindow.js';
import { bucketExpenses } from '../hooks/useExpenseCounters.js';
import { applyExpenseFilters } from '../hooks/useExpensesList.js';

describe('expensePhases', () => {
  it('reads submitted, then approved, then everything else under "all"', () => {
    expect(expensePhases('all')).toEqual([
      { kind: 'status', status: 'submitted' },
      { kind: 'status', status: 'approved' },
      { kind: 'rest', excluded: ['submitted', 'approved'] },
    ]);
    expect(expensePhases(undefined)).toHaveLength(3);
  });

  it('keeps a single slice when a status is filtered', () => {
    expect(expensePhases('paid')).toEqual([{ kind: 'status', status: 'paid' }]);
  });
});

describe('planExpenseWindow', () => {
  it('fills a window across slices, urgent ones first', () => {
    const plan = planExpenseWindow([3, 2, 100], { phase: 0, offset: 0 }, 50);
    expect(plan.slices).toEqual([
      { phase: 0, offset: 0, limit: 3 },
      { phase: 1, offset: 0, limit: 2 },
      { phase: 2, offset: 0, limit: 45 },
    ]);
    expect(plan.next).toEqual({ phase: 2, offset: 45 });
  });

  it('resumes where the previous window stopped, and ends with null', () => {
    const plan = planExpenseWindow([3, 2, 100], { phase: 2, offset: 45 }, 50);
    expect(plan.slices).toEqual([{ phase: 2, offset: 45, limit: 50 }]);
    expect(plan.next).toEqual({ phase: 2, offset: 95 });
    const last = planExpenseWindow([3, 2, 100], { phase: 2, offset: 95 }, 50);
    expect(last.slices).toEqual([{ phase: 2, offset: 95, limit: 5 }]);
    expect(last.next).toBeNull();
  });

  it('skips empty slices without reading them', () => {
    const plan = planExpenseWindow([0, 0, 7], { phase: 0, offset: 0 }, EXPENSES_PAGE_SIZE);
    expect(plan.slices).toEqual([{ phase: 2, offset: 0, limit: 7 }]);
    expect(plan.next).toBeNull();
  });

  it('says there is more when a window ends exactly on a slice boundary', () => {
    const plan = planExpenseWindow([50, 1, 0], { phase: 0, offset: 0 }, 50);
    expect(plan.slices).toEqual([{ phase: 0, offset: 0, limit: 50 }]);
    expect(plan.next).toEqual({ phase: 1, offset: 0 });
  });

  it('reads nothing when nothing exists', () => {
    expect(planExpenseWindow([0, 0, 0], { phase: 0, offset: 0 }, 50)).toEqual({ slices: [], next: null });
  });
});

describe('bucketExpenses', () => {
  it('counts and totals per status, with the grand total under "all"', () => {
    const b = bucketExpenses([
      { status: 'submitted', amount: 100 },
      { status: 'submitted', amount: 50 },
      { status: 'paid', amount: 1000 },
      { status: 'mystery', amount: 7 },
    ]);
    expect(b.all).toEqual({ count: 4, amount: 1157 });
    expect(b.submitted).toEqual({ count: 2, amount: 150 });
    expect(b.paid).toEqual({ count: 1, amount: 1000 });
    expect(b.draft).toEqual({ count: 0, amount: 0 });
  });
});

describe('applyExpenseFilters', () => {
  /** Faux constructeur qui enregistre chaque prédicat posé. */
  function recorder() {
    const calls: string[] = [];
    const chain = {
      is: (c: string, v: null) => { calls.push(`is ${c} ${String(v)}`); return chain; },
      eq: (c: string, v: string) => { calls.push(`eq ${c} ${v}`); return chain; },
      gte: (c: string, v: string) => { calls.push(`gte ${c} ${v}`); return chain; },
      lte: (c: string, v: string) => { calls.push(`lte ${c} ${v}`); return chain; },
      or: (f: string) => { calls.push(`or ${f}`); return chain; },
    };
    return { chain, calls };
  }

  it('poses the same predicate for the table and the counters', () => {
    const filters = { categoryId: 'cat-1', paymentMethod: 'cash' as const, dateFrom: '2026-11-01', dateTo: '2026-11-30' };
    const a = recorder();
    const b = recorder();
    applyExpenseFilters(a.chain, { ...filters, status: 'all' });
    applyExpenseFilters(b.chain, filters);
    expect(a.calls).toEqual(b.calls);
    expect(a.calls).toEqual([
      'is deleted_at null',
      'eq category_id cat-1',
      'eq payment_method cash',
      'gte expense_date 2026-11-01',
      'lte expense_date 2026-11-30',
    ]);
  });

  it('adds the status only when one is chosen', () => {
    const r = recorder();
    applyExpenseFilters(r.chain, { status: 'approved' });
    expect(r.calls).toContain('eq status approved');
  });
});
