// apps/backoffice/src/features/btob/recordB2bPaymentErrors.ts
//
// Textes affichés pour les refus de record_b2b_payment_v8 (classify du hook).
// Sortis de la modale pour la garder sous 500 lignes ; `null` = le message
// brut du serveur est affiché tel quel.

import type { RecordB2bPaymentErrorCode } from './hooks/useRecordB2bPayment.js';

const RECORD_PAYMENT_ERROR_COPY: Partial<Record<RecordB2bPaymentErrorCode, string>> = {
  overpayment_not_allowed:     'Amount exceeds the customer outstanding balance. Adjust and retry.',
  payment_not_fully_allocated: "The amount exceeds what the customer's open invoices can absorb. Reduce it or select more invoices — unallocated payments are refused.",
  customer_not_b2b:            'Selected customer is not a B2B account.',
  permission_denied:           'You do not have permission to record B2B payments (needs b2b.payment.record).',
  fiscal_period_closed:        'The current fiscal period is closed.',
  invalid_method:              'Choose a payment method.',
  reference_required:          'Enter the payment reference (bank or terminal reference) for this payment method.',
  paid_at_required:            'Enter the date the customer paid.',
  paid_at_in_future:           'The payment date cannot be in the future.',
  backdate_confirmation_required: 'This payment is dated more than 30 days ago. Confirm the date below, then record it again.',
  proof_invalid:               'The payment proof is invalid or already used. Upload a new proof.',
  proof_not_found:             'The payment proof could not be uploaded. Select the file again and retry.',
  proof_already_used:          'The payment proof is invalid or already used. Upload a new proof.',
  idempotency_key_reused:      'This attempt was already used for a different payment. Close this form and start again.',
};

export function recordB2bPaymentErrorMessage(code: RecordB2bPaymentErrorCode, fallback: string): string {
  return RECORD_PAYMENT_ERROR_COPY[code] ?? fallback;
}
