// apps/backoffice/src/features/controls/__tests__/conforming-contract.test.ts
//
// ADR-061 — rétrécissement du payload des éléments conformes et règles d'arrêt
// d'un lot. Un élément dont les identifiants sont illisibles n'est jamais
// proposé à la validation en un clic.
import { describe, expect, it } from 'vitest';
import { conformingErrorText, isStopError, parseConformingPayload, runSequential } from '../conformingContract.js';

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('parseConformingPayload', () => {
  it('keeps well-formed items and counts the unreadable ones', () => {
    const r = parseConformingPayload({
      bank: [
        { reconciliation_id: U(1), bank_line_ids: [U(2)], gl_line_ids: [U(3)], date: '2026-12-01', amount: '1500.00', rule: 'date_shift' },
        { reconciliation_id: U(1), bank_line_ids: ['not-a-uuid'], gl_line_ids: [U(3)], date: '2026-12-01', amount: 1, rule: 'exact' },
        { reconciliation_id: U(1), bank_line_ids: [U(2)], gl_line_ids: [], date: '2026-12-01', amount: 1, rule: 'exact' },
        { reconciliation_id: U(1), bank_line_ids: [U(2)], gl_line_ids: [U(3)], date: '2026-12-01', amount: 1, rule: 'rounding' },
      ],
      waste: [{ declaration_id: U(4), quantity: 1, value: 1000, declared_at: '2026-12-01T00:00:00Z' }, { declaration_id: U(5) }],
      expenses: [{ expense_id: U(6), amount: 10, category_count_90d: 5, usual_max: null }],
    });
    expect(r.bank).toHaveLength(1);
    expect(r.bank[0]).toMatchObject({ amount: 1500, rule: 'date_shift', bankLineIds: [U(2)], glLineIds: [U(3)] });
    expect(r.waste).toHaveLength(1);
    expect(r.expenses[0]).toMatchObject({ expenseId: U(6), usualMax: null, categoryCount90d: 5 });
    expect(r.rejected).toBe(4);
  });

  it('throws on a malformed envelope and tolerates missing groups', () => {
    expect(() => parseConformingPayload(null)).toThrow();
    expect(parseConformingPayload({})).toEqual({ bank: [], waste: [], expenses: [], rejected: 0 });
  });
});

describe('batch rules', () => {
  it('stops on PIN and access refusals only', () => {
    expect(isStopError('invalid_pin')).toBe(true);
    expect(isStopError('approve_expense_v5: pin_required')).toBe(true);
    expect(isStopError('account_locked')).toBe(true);
    expect(isStopError('super_admin_only')).toBe(true);
    expect(isStopError('approve_expense_v5: expense x not found')).toBe(false);
  });

  it('runs one item at a time and leaves the rest unprocessed after a stop', async () => {
    const seen: number[] = [];
    const progress: number[] = [];
    const result = await runSequential(
      [1, 2, 3, 4],
      (n) => ({ id: String(n), label: `#${n}` }),
      (n) => { seen.push(n); return n === 2 ? Promise.reject(new Error('invalid_pin')) : Promise.resolve(); },
      (d) => progress.push(d),
    );
    expect(seen).toEqual([1, 2]);
    expect(progress).toEqual([1, 2]);
    expect(result.outcomes.map((o) => o.ok)).toEqual([true, false]);
    expect(result.stopped).toBe('Wrong PIN. The remaining items were not processed.');
  });

  it('never shows a raw server token', () => {
    expect(conformingErrorText({ code: 'P0001', message: 'approve_stock_declaration_v6: something odd' }))
      .toBe('The server refused this approval. Open it in its usual screen.');
    expect(conformingErrorText({ code: 'P0001', message: 'weird_token' })).not.toContain('weird_token');
  });

  // Refus réel observé sur dev : la perte dépasse le stock courant à la validation.
  it('explains a waste refused for lack of stock', () => {
    expect(conformingErrorText({ code: 'P0002', message: 'insufficient_stock' }))
      .toBe('Not enough stock for this quantity. Review it in its usual screen.');
  });

  // Circuit de dépense à plusieurs étapes : refus clairs, et le lot continue.
  it('explains multi-step expense refusals without stopping the batch', () => {
    const already = 'approve_expense_v5: sod_already_approved — caller already approved this expense';
    const role = 'approve_expense_v5: missing_role — step 2 requires one of {ADMIN}';
    expect(conformingErrorText({ message: already })).toContain('already approved a step');
    expect(conformingErrorText({ message: role })).toContain('needs another role');
    expect(isStopError(already)).toBe(false);
    expect(isStopError(role)).toBe(false);
    expect(isStopError('reconciliation locked by another session')).toBe(false);
    expect(isStopError('pin_locked')).toBe(true);
  });
});
