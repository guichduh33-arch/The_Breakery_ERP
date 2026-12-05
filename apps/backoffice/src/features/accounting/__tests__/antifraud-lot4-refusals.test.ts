// apps/backoffice/src/features/accounting/__tests__/antifraud-lot4-refusals.test.ts
//
// Lot antifraude 4, comptabilité et B2B (2026-12-05) — ADR-055 règles 7, 8 et 9,
// ADR-056. Chaque refus serveur nommé donne une phrase anglaise, jamais le code brut.

import { describe, it, expect } from 'vitest';
import { classify as classifyCancel } from '@/features/btob/hooks/useCancelB2bOrder.js';
import {
  classifyPaymentError,
  paymentErrorMessage,
  PAYER_IS_PO_CREATOR_MESSAGE,
} from '@/features/purchasing/hooks/useRecordPoPayment.js';
import { supplierPaymentErrorMessage } from '@/features/suppliers/hooks/useRecordSupplierPayment.js';
import { PERIOD_CLOSE_ERRORS } from '@/features/accounting/utils/rpcErrorCopy.js';

describe('refus du lot antifraude 4', () => {
  it('règle 7 : une commande livrée est réservée au propriétaire', () => {
    expect(classifyCancel('delivered_b2b_cancel_super_admin_only')).toBe('delivered_owner_only');
  });

  it('règle 8 : le créateur d’un bon ne le paie pas', () => {
    const code = classifyPaymentError('payer_is_po_creator');
    expect(code).toBe('payer_is_po_creator');
    expect(paymentErrorMessage(code, 'payer_is_po_creator')).toBe(PAYER_IS_PO_CREATOR_MESSAGE);
    expect(supplierPaymentErrorMessage('payer_is_po_creator: PO-0001')).toBe(PAYER_IS_PO_CREATOR_MESSAGE);
  });

  it('règle 9 : le verrouillage de période a sa phrase', () => {
    expect(PERIOD_CLOSE_ERRORS.fiscal_lock_super_admin_only).toMatch(/only the business owner/i);
  });
});
