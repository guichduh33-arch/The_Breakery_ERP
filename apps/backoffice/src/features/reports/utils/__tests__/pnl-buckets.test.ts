// Lot F2 (audit Finance) — fige le miroir des prédicats de get_profit_loss_v5
// (corps live relu le 2026-11-30). Si la RPC change ses bornes, ce test doit
// tomber avec le miroir, pas après.

import { describe, expect, it } from 'vitest';
import { inPnlBucket, pnlBucketLines } from '../pnlBuckets.js';
import type { PnlLine } from '../../hooks/useProfitLoss.js';

const line = (code: string, account_class: number): PnlLine => ({
  account_id: `id-${code}`, code, name: code, debit: 0, credit: 0, balance: 0, account_class,
});

describe('pnlBuckets', () => {
  it('revenue buckets follow the server prefixes, 4190 included twice like the server', () => {
    expect(inPnlBucket('revenue.sales', line('4110', 4))).toBe(true);
    expect(inPnlBucket('revenue.sales', line('4190', 4))).toBe(true);
    expect(inPnlBucket('revenue.discounts', line('4190', 4))).toBe(true);
    expect(inPnlBucket('revenue.discounts', line('4900', 4))).toBe(true);
    expect(inPnlBucket('revenue.adjustments', line('4500', 4))).toBe(true);
    expect(inPnlBucket('revenue.adjustments', line('4910', 4))).toBe(true);
    expect(inPnlBucket('revenue.adjustments', line('4900', 4))).toBe(false);
  });

  it('cogs and opex buckets', () => {
    expect(inPnlBucket('cogs.production', line('5110', 5))).toBe(true);
    expect(inPnlBucket('cogs.waste', line('5200', 5))).toBe(true);
    expect(inPnlBucket('cogs.other', line('5300', 5))).toBe(true);
    expect(inPnlBucket('cogs.other', line('5110', 5))).toBe(false);
    expect(inPnlBucket('opex.salary', line('6111', 6))).toBe(true);
    expect(inPnlBucket('opex.maintenance', line('6116', 6))).toBe(true);
    expect(inPnlBucket('opex.other', line('6200', 6))).toBe(true);
    expect(inPnlBucket('opex.other', line('6111', 6))).toBe(false);
  });

  it('the class guards the prefix: a class-6 code never lands in revenue', () => {
    expect(inPnlBucket('revenue.sales', line('4110', 6))).toBe(false);
  });

  it('pnlBucketLines keeps the matching accounts, sorted by code', () => {
    const lines = [line('6200', 6), line('6111', 6), line('6150', 6), line('4110', 4)];
    expect(pnlBucketLines('opex.other', lines).map((l) => l.code)).toEqual(['6150', '6200']);
  });
});
