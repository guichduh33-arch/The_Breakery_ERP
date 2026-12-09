import { describe, it, expect } from 'vitest';
import { validateRedeem } from '../validateRedeem';

describe('validateRedeem (ADR-064 — vouchers of 10 points)', () => {
  it('returns empty array when points is 0 (no redemption)', () => {
    expect(validateRedeem(0, 1000, 50000, false)).toEqual([]);
    expect(validateRedeem(0, 0, 0, false)).toEqual([]);
  });

  it('accepts whole vouchers within balance and total', () => {
    expect(validateRedeem(10, 10, 30_000, true)).toEqual([]);
    expect(validateRedeem(20, 35, 100_000, true)).toEqual([]);
  });

  it('requires a customer', () => {
    const errors = validateRedeem(10, 50, 100_000, false);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.code).toBe('customer_required');
  });

  it('refuses points that are not a multiple of the voucher, with the server wording', () => {
    const errors = validateRedeem(15, 50, 100_000, true);
    const err = errors.find((e) => e.code === 'not_multiple_of_voucher');
    expect(err?.message).toBe('Points must be a multiple of 10.');
  });

  it('follows the configured voucher size', () => {
    const config = { trancheAmount: 50_000, pointsPerVoucher: 5, voucherValue: 20_000 };
    expect(validateRedeem(15, 50, 100_000, true, config)).toEqual([]);
    expect(validateRedeem(12, 50, 100_000, true, config)[0]!.message).toBe('Points must be a multiple of 5.');
  });

  it('refuses negative points', () => {
    expect(validateRedeem(-10, 50, 100_000, true).some((e) => e.code === 'not_multiple_of_voucher')).toBe(true);
  });

  it('returns insufficient_balance when points > balance', () => {
    expect(validateRedeem(20, 15, 100_000, true).some((e) => e.code === 'insufficient_balance')).toBe(true);
  });

  it('returns exceeds_order_total when the voucher value exceeds items_total', () => {
    // 1 bon = 30 000 IDR > 25 000 IDR
    expect(validateRedeem(10, 50, 25_000, true).some((e) => e.code === 'exceeds_order_total')).toBe(true);
  });

  it('allows a voucher equal to items_total', () => {
    expect(validateRedeem(10, 50, 30_000, true)).toEqual([]);
  });

  it('accumulates multiple errors, each with a message', () => {
    const errors = validateRedeem(15, 5, 1_000, true);
    const codes = errors.map((e) => e.code);
    expect(codes).toContain('not_multiple_of_voucher');
    expect(codes).toContain('insufficient_balance');
    for (const err of errors) expect(err.message.length).toBeGreaterThan(0);
  });
});
