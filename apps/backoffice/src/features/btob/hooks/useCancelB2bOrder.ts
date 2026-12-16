// apps/backoffice/src/features/btob/hooks/useCancelB2bOrder.ts
//
// Session 52 / P1.2 — call cancel_b2b_order (migration _068).
// 2026-09-08 — audit b2b-credit finding n°3 — bumped to `cancel_b2b_order_v3` :
// la v1 recopiait la logique de stock et ne rendait pas le stock vitrine. La v2
// passe par le helper partagé `_restore_sale_stock`, miroir de la vente.
//
// Cancels an UNPAID b2b invoice: the RPC reverses the creation JE
// (DR revenue / CR AR), restores collected stock only, decrements the customer's
// cached balance and sets the order status='voided'. It is BLOCKED when any
// allocation exists (order_has_payments) — the user must handle the payment
// first. Revue 2026-12-16 : une imputation venant d'un ajustement d'encours
// est signalée à part (order_has_adjustments). Idempotent via p_idempotency_key. Gate b2b.order.cancel.
// 2026-12-16 — v7 : PIN manager obligatoire et motif d'au moins 10 caractères
// contenant une lettre. Un PIN faux est RETOURNÉ ({ok:false}) pour que le
// compteur de verrouillage soit commité côté serveur.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { B2B_DASHBOARD_QUERY_KEY } from './useB2bDashboard.js';

export type CancelB2bOrderErrorCode =
  | 'not_authenticated'
  | 'permission_denied'
  | 'order_not_found'
  | 'not_a_b2b_order'
  | 'order_not_cancellable'
  | 'order_has_payments'
  | 'order_has_adjustments'
  | 'delivered_owner_only'
  | 'reason_required'
  | 'pin_required'
  | 'invalid_pin'
  | 'fiscal_period_closed'
  | 'dedicated_workflow'
  | 'stock_tracking_changed'
  | 'unknown';

export class CancelB2bOrderError extends Error {
  constructor(public code: CancelB2bOrderErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'CancelB2bOrderError';
  }
}

export interface CancelB2bOrderArgs {
  orderId:        string;
  reason:         string;
  managerPin:     string;
  idempotencyKey: string;
}

export interface CancelB2bOrderResult {
  order_id:          string;
  order_number:      string;
  reversed_je_id:    string;
  balance_after:     number;
  idempotent_replay: boolean;
}

export function classify(message: string): CancelB2bOrderErrorCode {
  if (message.includes('financial_import_requires_dedicated_workflow')) return 'dedicated_workflow';
  if (message.includes('b2b_stock_tracking_changed')) return 'stock_tracking_changed';
  // ADR-055 règle 7 (2026-12-05) : commande livrée → SUPER_ADMIN seul.
  if (message.includes('delivered_b2b_cancel_super_admin_only')) return 'delivered_owner_only';
  if (message.includes('order_has_payments'))     return 'order_has_payments';
  if (message.includes('order_has_adjustments'))  return 'order_has_adjustments';
  if (message.includes('order_not_cancellable'))  return 'order_not_cancellable';
  if (message.includes('not_a_b2b_order'))        return 'not_a_b2b_order';
  if (message.includes('order_not_found'))        return 'order_not_found';
  if (message.includes('reason_required'))        return 'reason_required';
  if (message.includes('pin_required'))           return 'pin_required';
  if (message.includes('invalid_pin'))            return 'invalid_pin';
  if (message.includes('permission_denied'))      return 'permission_denied';
  if (message.includes('not_authenticated'))      return 'not_authenticated';
  if (message.includes('fiscal_period'))          return 'fiscal_period_closed';
  // S54 fail-closed guard: 'period_undefined: no fiscal period covers <date>'
  if (message.includes('period_undefined') || message.includes('no fiscal period')) {
    return 'fiscal_period_closed';
  }
  return 'unknown';
}

export function useCancelB2bOrder() {
  const qc = useQueryClient();
  return useMutation<CancelB2bOrderResult, CancelB2bOrderError, CancelB2bOrderArgs>({
    mutationFn: async (args) => {
      const { data, error } = await supabase.rpc('cancel_b2b_order_v7', {
        p_order_id:        args.orderId,
        p_reason:          args.reason,
        p_manager_pin:     args.managerPin,
        p_idempotency_key: args.idempotencyKey,
      });
      if (error) throw new CancelB2bOrderError(classify(error.message), error.message);
      // Refus retourné (PIN faux) : le serveur a commité le compteur de tentatives.
      if (data && typeof data === 'object' && !Array.isArray(data) && data.ok === false) {
        const code = typeof data.error === 'string' ? data.error : 'invalid_pin';
        throw new CancelB2bOrderError(classify(code), code);
      }
      if (data === null) throw new CancelB2bOrderError('unknown', 'Empty RPC response');
      return data as unknown as CancelB2bOrderResult;
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: B2B_DASHBOARD_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['b2b-invoices'] }),
        ...['stock-levels', 'stock-movements', 'stock-movements-feed', 'products', 'products-typeahead',
          'inventory-dashboard', 'b2b-stock-availability'].map((key) => qc.invalidateQueries({ queryKey: [key] })),
      ]);
    },
  });
}
