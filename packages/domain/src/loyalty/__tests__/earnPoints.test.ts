import { describe, it, expect } from 'vitest';
import { pointsFor, amountToNextPoint } from '../earnPoints';
import { DEFAULT_LOYALTY_CONFIG, normalizeLoyaltyConfig } from '../config';

describe('pointsFor (ADR-064 — 1 point per full tranche)', () => {
  it('gives no point below one tranche (30 000 / 35 000 IDR tickets)', () => {
    expect(pointsFor(30_000)).toBe(0);
    expect(pointsFor(35_000)).toBe(0);
    expect(pointsFor(49_999)).toBe(0);
  });

  it('counts full tranches only', () => {
    expect(pointsFor(50_000)).toBe(1);
    expect(pointsFor(99_999)).toBe(1);
    expect(pointsFor(149_999)).toBe(2);
    expect(pointsFor(150_000)).toBe(3);
  });

  it('returns 0 for zero, negative or non-finite amounts', () => {
    expect(pointsFor(0)).toBe(0);
    expect(pointsFor(-50_000)).toBe(0);
    expect(pointsFor(NaN)).toBe(0);
    expect(pointsFor(Infinity)).toBe(0);
  });

  it('follows the configured tranche', () => {
    expect(pointsFor(100_000, { ...DEFAULT_LOYALTY_CONFIG, trancheAmount: 25_000 })).toBe(4);
  });

  it('returns 0 when the tranche is invalid', () => {
    expect(pointsFor(100_000, { ...DEFAULT_LOYALTY_CONFIG, trancheAmount: 0 })).toBe(0);
  });
});

describe('amountToNextPoint', () => {
  it('is the whole tranche for an empty ticket', () => {
    expect(amountToNextPoint(0)).toBe(50_000);
  });

  it('is what is missing to the next full tranche', () => {
    expect(amountToNextPoint(35_000)).toBe(15_000);
    expect(amountToNextPoint(60_000)).toBe(40_000);
  });

  it('asks for a whole tranche when exactly on a boundary', () => {
    expect(amountToNextPoint(100_000)).toBe(50_000);
  });
});

describe('normalizeLoyaltyConfig', () => {
  it('reads the three business_config columns, numeric strings included', () => {
    expect(normalizeLoyaltyConfig({
      loyalty_tranche_amount: '60000',
      loyalty_points_per_voucher: 8,
      loyalty_voucher_value: 25000,
    })).toEqual({ trancheAmount: 60_000, pointsPerVoucher: 8, voucherValue: 25_000 });
  });

  it('falls back to the ADR values field by field', () => {
    expect(normalizeLoyaltyConfig(null)).toEqual(DEFAULT_LOYALTY_CONFIG);
    expect(normalizeLoyaltyConfig({ loyalty_tranche_amount: 0, loyalty_points_per_voucher: 2.5, loyalty_voucher_value: -1 }))
      .toEqual(DEFAULT_LOYALTY_CONFIG);
  });

  it('defaults to 50 000 IDR per point and 10 points for a 30 000 IDR voucher', () => {
    expect(DEFAULT_LOYALTY_CONFIG).toEqual({ trancheAmount: 50_000, pointsPerVoucher: 10, voucherValue: 30_000 });
  });
});
