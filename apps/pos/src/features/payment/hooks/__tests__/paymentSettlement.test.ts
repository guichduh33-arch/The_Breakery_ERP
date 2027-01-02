import { describe, expect, it } from 'vitest';
import { classifyCheckoutError } from '@breakery/domain';
import type { PaymentAttempt } from '@/stores/paymentAttempt';
import { settlementOf, stillUnknown } from '../paymentSettlement';

const attempt = (state: PaymentAttempt['state'], context: Partial<PaymentAttempt['context']> = {}) =>
  ({ state, context: { pickedUpOrderId: null, ...context } }) as PaymentAttempt;
const failure = (message: string, status?: number) =>
  Object.assign(new Error(message), { ...(status ? { status } : {}), details: { error: message } });
const settle = (snapshot: PaymentAttempt, err: Error) => settlementOf(snapshot, err, classifyCheckoutError(err));

describe('settlementOf', () => {
  it('a first refusal frees the payment', () => {
    expect(settle(attempt('pending'), failure('wrong_pin', 401))).toBe('refused');
  });
  it.each([['not_authenticated', 401], ['missing_manager_pin', 400], ['permission_denied', 403], ['no_auth_session', undefined],
    ['cloud_session_not_validated', undefined]])('%s on a retry does not prove the first attempt failed', (code, status) => {
    expect(settle(attempt('unknown'), failure(code, status))).toBe('unknown');
  });
  it('a business refusal on a retry goes to a manager: the first request may still land', () => {
    expect(settle(attempt('unknown'), failure('promo_cap_exceeded', 409))).toBe('reconcile');
  });
  it('a refusal on an existing order goes to a manager, an expired login does not', () => {
    const saved = attempt('unknown', { pickedUpOrderId: 'o1' });
    expect(settle(saved, failure('P0014', 400))).toBe('reconcile');
    expect(settle(saved, failure('jwt expired', 401))).toBe('unknown');
  });
  it('an unresolved refusal stays displayed as a payment to resume', () => {
    expect(stillUnknown({ kind: 'fatal', userMessage: 'Wrong PIN.' })).toMatchObject({ kind: 'retryable', userMessage: expect.stringContaining('Do not charge again') as string });
  });
});
