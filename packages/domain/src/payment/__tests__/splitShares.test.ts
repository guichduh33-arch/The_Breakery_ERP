import { describe, expect, it } from 'vitest';
import { buildSplitTenders, splitByWeight } from '../splitShares.js';
import { validateTenders } from '../splitTender.js';

describe('splitByWeight', () => {
  it('spreads a reduction over the payers and still sums to the total', () => {
    expect(splitByWeight(90_000, [60_000, 40_000])).toEqual([54_000, 36_000]);
    const parts = splitByWeight(100_000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(100_000);
  });
  it('a payer without items owes nothing, even in last position', () => {
    expect(splitByWeight(10_001, [1, 1, 0])).toEqual([5_000, 5_001, 0]);
  });
  it('never divides by zero', () => expect(splitByWeight(10, [0, 0])).toEqual([0, 0]));
});

describe('buildSplitTenders', () => {
  it('puts the payer who gets change last, whatever the order', () => {
    const tenders = buildSplitTenders([
      { method: 'cash', amount: 30_000, received: 50_000 },
      { method: 'card', amount: 20_000 },
    ]);
    expect(tenders).toEqual([
      { method: 'card', amount: 20_000 },
      { method: 'cash', amount: 30_000, cash_received: 50_000, change_given: 20_000 },
    ]);
    expect(validateTenders(50_000, tenders).ok).toBe(true);
  });
  it('two payers getting change still make a valid sale with the right drawer amount', () => {
    const tenders = buildSplitTenders([
      { method: 'cash', amount: 30_000, received: 50_000 },
      { method: 'cash', amount: 20_000, received: 100_000 },
      { method: 'qris', amount: 0 },
    ]);
    expect(validateTenders(50_000, tenders).ok).toBe(true);
    expect(tenders.reduce((s, t) => s + (t.cash_received ?? 0) - (t.change_given ?? 0), 0)).toBe(50_000);
  });
});
