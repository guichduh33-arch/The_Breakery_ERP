// ADR-055 règle 6 (2026-12-05) : les refus du second profil se lisent en
// anglais clair, et le seuil est strict (1 000 000 IDR exactement ne déclenche rien).
import { describe, it, expect } from 'vitest';
import { needsSecondApprover, SECOND_APPROVER_THRESHOLD } from '@/lib/secondApprover.js';
import { CASH_MOVEMENT_ERRORS, MANUAL_ENTRY_ERRORS, rpcErrorCopy } from '../utils/rpcErrorCopy.js';

describe('second approver (ADR-055 rule 6)', () => {
  it('triggers strictly above IDR 1,000,000', () => {
    expect(SECOND_APPROVER_THRESHOLD).toBe(1_000_000);
    expect(needsSecondApprover(1_000_000)).toBe(false);
    expect(needsSecondApprover(1_000_001)).toBe(true);
    expect(needsSecondApprover(Number.NaN)).toBe(false);
  });

  it.each([
    ['second_approver_required', /second person must approve/],
    ['second_approver_same_profile', /someone other than you/],
    ['second_approver_not_allowed', /cannot approve this action/],
    ['invalid_approver_pin', /second person's PIN is wrong/],
  ])('translates %s for the manual entry and the cash movement screens', (code, copy) => {
    expect(rpcErrorCopy(code, MANUAL_ENTRY_ERRORS)).toMatch(copy);
    expect(rpcErrorCopy(code, CASH_MOVEMENT_ERRORS)).toMatch(copy);
  });

  it('keeps the caller PIN refusal distinct from the approver PIN refusal', () => {
    expect(rpcErrorCopy('invalid_pin', CASH_MOVEMENT_ERRORS)).toBe('Invalid PIN.');
  });
});
