// apps/backoffice/src/features/accounting/__tests__/finance-labels.test.ts
//
// Lot F3 (audit Finance du 2026-11-30) — le dictionnaire de la Finance et la
// traduction des refus de RPC : aucune valeur, connue ou non, ne doit
// atteindre l'écran sous sa forme d'enum brut.

import { describe, expect, it } from 'vitest';
import {
  expensePaymentMethodLabel,
  expenseStatusLabel,
  fiscalPeriodStatusLabel,
  formatAccountLabel,
  humanizeCode,
  journalSourceLabel,
  paymentMethodLabel,
  roleLabel,
  zReportStatusLabel,
} from '@/features/accounting/utils/financeLabels.js';
import { WALLET_LABELS } from '@/features/accounting/utils/accountRefs.js';
import { JOURNAL_SOURCE_OPTIONS } from '@/features/accounting/utils/journalSources.js';
import {
  ACCOUNT_TOGGLE_ERRORS,
  MANUAL_ENTRY_ERRORS,
  PERIOD_CLOSE_ERRORS,
  rpcErrorCopy,
} from '@/features/accounting/utils/rpcErrorCopy.js';

describe('financeLabels', () => {
  it('humanizes an unknown code instead of showing it raw', () => {
    expect(humanizeCode('purchase_return')).toBe('Purchase return');
    expect(humanizeCode('SUPER_ADMIN')).toBe('Super admin');
    expect(humanizeCode('')).toBe('—');
  });

  it('labels journal sources, including the two added families and unknown ones', () => {
    const values = JOURNAL_SOURCE_OPTIONS.map((o) => o.value);
    expect(values).toContain('purchase_return');
    expect(values).toContain('b2b_order_cancel');
    expect(journalSourceLabel('b2b_order_cancel')).toBe('B2B order cancellation');
    expect(journalSourceLabel('manual')).toBe('Manual entry');
    expect(journalSourceLabel('store_credit_expiry')).toBe('Store credit expiry');
  });

  it('labels statuses, roles and payment methods', () => {
    expect(fiscalPeriodStatusLabel('closed')).toBe('Closed');
    expect(fiscalPeriodStatusLabel('archived')).toBe('Archived');
    expect(expenseStatusLabel('submitted')).toBe('Submitted');
    expect(zReportStatusLabel('signed')).toBe('Signed');
    expect(roleLabel('SUPER_ADMIN')).toBe('Super admin');
    expect(paymentMethodLabel('edc')).toBe('Card terminal (EDC)');
    expect(expensePaymentMethodLabel('transfer')).toBe('Bank transfer');
    expect(expensePaymentMethodLabel('crypto')).toBe('Crypto');
  });

  it('names the cash wallets per decision D2, never "Undeposited"', () => {
    expect(WALLET_LABELS['1110']).toBe('Cash to deposit');
    expect(WALLET_LABELS['11101']).toBe('Safe');
    expect(Object.values(WALLET_LABELS).join(' ')).not.toMatch(/undeposited/i);
  });

  it('formats an account as "code · name"', () => {
    expect(formatAccountLabel('1112', 'Bank Mandiri')).toBe('1112 · Bank Mandiri');
    expect(formatAccountLabel(null, 'Bank account')).toBe('Bank account');
    expect(formatAccountLabel('1112', null)).toBe('1112');
    expect(formatAccountLabel(undefined, undefined)).toBe('—');
  });
});

describe('rpcErrorCopy', () => {
  it('turns a known refusal into a sentence', () => {
    expect(rpcErrorCopy('je_unbalanced', MANUAL_ENTRY_ERRORS)).toBe('Debits and credits do not add up to the same total.');
    expect(rpcErrorCopy('invalid_pin', PERIOD_CLOSE_ERRORS)).toBe('Invalid PIN.');
    expect(rpcErrorCopy('forbidden', ACCOUNT_TOGGLE_ERRORS)).toBe('You do not have the permission to change accounts.');
  });

  it('reads the code at the head of a message carrying details', () => {
    expect(rpcErrorCopy('period_locked: date 2026-10-03 falls in locked period', MANUAL_ENTRY_ERRORS))
      .toBe('This date falls in a closed or locked period. Pick a date in an open period.');
  });

  it('keeps the longest code when one code contains another', () => {
    expect(rpcErrorCopy('ERROR: line_must_be_debit_xor_credit', MANUAL_ENTRY_ERRORS))
      .toBe('Each line takes one amount: a debit or a credit.');
  });

  it('falls back to a generic sentence that keeps the code as detail', () => {
    const text = rpcErrorCopy('weird_failure_42', MANUAL_ENTRY_ERRORS);
    expect(text).toContain('The server refused this action.');
    expect(text).toContain('weird_failure_42');
  });
});
