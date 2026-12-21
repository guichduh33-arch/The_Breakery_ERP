// Revue 2026-12-16 M12 : la date de paiement se juge sur le jour métier
// Asia/Makassar (UTC+8), comme record_b2b_payment_v8, quel que soit le fuseau
// du navigateur. 2026-12-16T17:30Z est déjà le 17 décembre à Makassar.
import { describe, it, expect } from 'vitest';
import {
  b2bPaymentBusinessToday,
  b2bPaymentMaxPaidAt,
  isB2bPaymentBackdated,
  isB2bPaymentInFuture,
} from '../b2bPaymentBackdate.js';

const LATE_UTC_EVENING = new Date('2026-12-16T17:30:00Z'); // 2026-12-17 01:30 WITA
const MORNING_UTC = new Date('2026-12-16T02:00:00Z');      // 2026-12-16 10:00 WITA

describe('B2B payment date bounds (Asia/Makassar business day)', () => {
  it('takes today from the Makassar clock', () => {
    expect(b2bPaymentBusinessToday(LATE_UTC_EVENING)).toBe('2026-12-17');
    expect(b2bPaymentBusinessToday(MORNING_UTC)).toBe('2026-12-16');
  });

  it('caps the date picker at the end of the Makassar day', () => {
    expect(b2bPaymentMaxPaidAt(LATE_UTC_EVENING)).toBe('2026-12-17T23:59');
  });

  it('flags a date after the Makassar day as future', () => {
    expect(isB2bPaymentInFuture('2026-12-17T08:00', LATE_UTC_EVENING)).toBe(false);
    expect(isB2bPaymentInFuture('2026-12-18T00:00', LATE_UTC_EVENING)).toBe(true);
    expect(isB2bPaymentInFuture('2026-12-17T08:00', MORNING_UTC)).toBe(true);
    expect(isB2bPaymentInFuture('not a date', MORNING_UTC)).toBe(false);
  });

  it('counts the 30 days back from the Makassar day', () => {
    // Jour métier 2026-12-17 : la limite sans confirmation est le 2026-11-17.
    expect(isB2bPaymentBackdated('2026-11-17T09:00', LATE_UTC_EVENING)).toBe(false);
    expect(isB2bPaymentBackdated('2026-11-16T09:00', LATE_UTC_EVENING)).toBe(true);
    // Jour métier 2026-12-16 : le 2026-11-16 est encore dans la fenêtre.
    expect(isB2bPaymentBackdated('2026-11-16T09:00', MORNING_UTC)).toBe(false);
    expect(isB2bPaymentBackdated('', MORNING_UTC)).toBe(false);
  });
});
