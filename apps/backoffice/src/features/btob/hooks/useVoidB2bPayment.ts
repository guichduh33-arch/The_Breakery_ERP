// apps/backoffice/src/features/btob/hooks/useVoidB2bPayment.ts
//
// Annulation d'un règlement B2B — void_b2b_payment_v1 (migration
// 20261216000002) : écriture d'extourne, factures rouvertes, solde client
// restitué (avoir rendu pour un règlement par avoir). Permission
// b2b.payment.void (SUPER_ADMIN), PIN manager, motif d'au moins 10 caractères.
// Refus si le règlement est rapproché ou en transit bancaire : il faut d'abord
// défaire le rapprochement. Refus aussi d'un règlement en espèces dont l'espèce a
// pu quitter le coffre non déposé (dépôt, transfert, retrait enregistré après). Un PIN faux est RETOURNÉ ({ok:false}) pour que le
// compteur de verrouillage soit commité côté serveur.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { B2B_DASHBOARD_QUERY_KEY } from './useB2bDashboard.js';
import { B2B_PAYMENTS_RECEIVED_QUERY_KEY } from './useB2bPaymentsReceived.js';
import { B2B_CUSTOMERS_QUERY_KEY } from './useB2bCustomers.js';
import { B2B_PAYMENT_RECONCILIATION_QUERY_KEY } from './useB2bPaymentReconciliation.js';
import { B2B_PAYMENT_DETAIL_QUERY_KEY } from './useB2bPaymentDetail.js';
import { storeCreditHistoryKey } from '../../customers/hooks/useStoreCreditHistory.js';

export type VoidB2bPaymentErrorCode =
  | 'not_authenticated'
  | 'permission_denied'
  | 'reason_required'
  | 'pin_required'
  | 'invalid_pin'
  | 'payment_not_found'
  | 'payment_already_voided'
  | 'payment_reconciled'
  | 'payment_in_transit'
  | 'cash_already_deposited'
  | 'bank_period_finalized'
  | 'journal_entry_not_posted'
  | 'no_journal_entry'
  | 'dedicated_workflow'
  | 'fiscal_period_closed'
  | 'idempotency_key_reused'
  | 'unknown';

export class VoidB2bPaymentError extends Error {
  constructor(public code: VoidB2bPaymentErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'VoidB2bPaymentError';
  }
}

export interface VoidB2bPaymentArgs {
  paymentId:      string;
  customerId:     string;
  reason:         string;
  managerPin:     string;
  idempotencyKey: string;
}

export interface VoidB2bPaymentResult {
  ok:                     true;
  payment_id:             string;
  payment_number:         string;
  customer_balance_after: number;
  reopened_invoice_ids:   string[];
  idempotent_replay:      boolean;
}

export function classifyVoidError(message: string): VoidB2bPaymentErrorCode {
  if (message.includes('payment_reconciled_unmatch_first'))      return 'payment_reconciled';
  if (message.includes('payment_in_bank_transit_unmark_first'))  return 'payment_in_transit';
  if (message.includes('cash_already_deposited'))                return 'cash_already_deposited';
  if (message.includes('bank_period_finalized'))                 return 'bank_period_finalized';
  if (message.includes('payment_already_voided'))                return 'payment_already_voided';
  if (message.includes('payment_not_found'))                     return 'payment_not_found';
  if (message.includes('payment_without_journal_entry'))         return 'no_journal_entry';
  if (message.includes('journal_entry_not_posted'))              return 'journal_entry_not_posted';
  if (message.includes('financial_import_requires_dedicated_workflow')) return 'dedicated_workflow';
  if (message.includes('idempotency_key_reused'))                return 'idempotency_key_reused';
  if (message.includes('reason_required'))                       return 'reason_required';
  if (message.includes('pin_required'))                          return 'pin_required';
  if (message.includes('invalid_pin'))                           return 'invalid_pin';
  if (message.includes('permission_denied'))                     return 'permission_denied';
  if (message.includes('not_authenticated'))                     return 'not_authenticated';
  if (message.includes('fiscal_period') || message.includes('period_undefined')
    || message.includes('no fiscal period'))                     return 'fiscal_period_closed';
  return 'unknown';
}

export function useVoidB2bPayment() {
  const qc = useQueryClient();
  return useMutation<VoidB2bPaymentResult, VoidB2bPaymentError, VoidB2bPaymentArgs>({
    retry: false,
    meta: { errorHandled: true },
    mutationFn: async (args) => {
      const { data, error } = await supabase.rpc('void_b2b_payment_v1', {
        p_payment_id:      args.paymentId,
        p_reason:          args.reason,
        p_manager_pin:     args.managerPin,
        p_idempotency_key: args.idempotencyKey,
      });
      if (error) throw new VoidB2bPaymentError(classifyVoidError(error.message), error.message);
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new VoidB2bPaymentError('unknown', 'The void response was empty. Check the payment before retrying.');
      }
      // Refus retourné (PIN faux) : le serveur a commité le compteur de tentatives.
      if (data.ok === false) {
        const code = typeof data.error === 'string' ? data.error : 'invalid_pin';
        throw new VoidB2bPaymentError(classifyVoidError(code), code);
      }
      if (data.payment_id !== args.paymentId) {
        throw new VoidB2bPaymentError('unknown', 'The void response does not match this payment. Check it before retrying.');
      }
      return data as unknown as VoidB2bPaymentResult;
    },
    onSuccess: async (_data, args) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: B2B_PAYMENTS_RECEIVED_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: B2B_PAYMENT_RECONCILIATION_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: B2B_PAYMENT_DETAIL_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: B2B_DASHBOARD_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: B2B_CUSTOMERS_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['customer-detail', args.customerId] }),
        qc.invalidateQueries({ queryKey: storeCreditHistoryKey(args.customerId) }),
        qc.invalidateQueries({ queryKey: ['b2b-invoices'] }),
      ]);
    },
  });
}
