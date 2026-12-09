import { describe, it, expect } from 'vitest';
import { maxRedeemableVouchers, pointsToValue, vouchersFromPoints, vouchersToPoints } from '../redeemValue';

describe('pointsToValue (ADR-064 — 10 pts = 30 000 IDR voucher)', () => {
  it('returns 0 for 0 points', () => {
    expect(pointsToValue(0)).toBe(0);
  });

  it('values whole vouchers', () => {
    expect(pointsToValue(10)).toBe(30_000);
    expect(pointsToValue(30)).toBe(90_000);
  });

  it('ignores a partial voucher', () => {
    expect(pointsToValue(9)).toBe(0);
    expect(pointsToValue(19)).toBe(30_000);
  });

  it('follows the configured voucher', () => {
    expect(pointsToValue(10, { trancheAmount: 50_000, pointsPerVoucher: 5, voucherValue: 20_000 })).toBe(40_000);
  });
});

describe('vouchers ↔ points', () => {
  it('converts both ways', () => {
    expect(vouchersFromPoints(27)).toBe(2);
    expect(vouchersToPoints(3)).toBe(30);
    expect(vouchersToPoints(-1)).toBe(0);
  });
});

describe('maxRedeemableVouchers', () => {
  it('is bounded by the balance', () => {
    expect(maxRedeemableVouchers(25, 500_000)).toBe(2);
  });

  it('is bounded by the items total', () => {
    expect(maxRedeemableVouchers(100, 65_000)).toBe(2);
    expect(maxRedeemableVouchers(100, 29_999)).toBe(0);
  });

  it('is 0 for an empty ticket', () => {
    expect(maxRedeemableVouchers(100, 0)).toBe(0);
  });
});
