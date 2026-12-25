// apps/backoffice/src/features/orders/hooks/useCreateBackofficeOrder.ts
//
// ADR-077 — commande saisie au back-office par le super admin, hors caisse.
// La famille `create_backoffice_order` fixe tout côté serveur : prix
// (négocié > catégorie > retail), PB1, stock, écriture de vente. La commande
// n'a pas de session : ni tiroir, ni rapport Z, ni clôture de shift.
// Deux issues : payée (QRIS, carte, EDC, virement avec référence, ou espèces
// au coffre) ou laissée en ardoise au nom d'un client (créance clients).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import type { OrderType, PaymentMethod } from '../statusMeta.js';

/** Moyens acceptés hors caisse par le serveur (l'avoir et les e-wallets en sont exclus). */
export const OFF_TILL_PAYMENT_METHODS: readonly PaymentMethod[] = ['transfer', 'qris', 'card', 'edc', 'cash'];

/** Types de commande proposés : le B2B a son propre circuit. */
export const BACKOFFICE_ORDER_TYPES: readonly OrderType[] = ['take_out', 'dine_in', 'delivery'];

export type CreateBackofficeOrderErrorCode =
  | 'permission_denied'
  | 'reference_required'
  | 'payments_total_mismatch'
  | 'outstanding_requires_customer'
  | 'customer_is_b2b'
  | 'combo_not_supported'
  | 'product_not_sellable'
  | 'invalid_quantity'
  | 'price_unresolved'
  | 'fiscal_period_closed'
  | 'idempotency_key_reused'
  | 'unknown';

export class CreateBackofficeOrderError extends Error {
  constructor(public code: CreateBackofficeOrderErrorCode, message?: string, public definitiveRejection = false) {
    super(message ?? code);
    this.name = 'CreateBackofficeOrderError';
  }
}

export interface BackofficeOrderItemInput {
  product_id: string;
  quantity:   number;
}

export interface BackofficeOrderPaymentInput {
  method:     PaymentMethod;
  amount:     number;
  reference?: string;
}

export interface CreateBackofficeOrderArgs {
  items:          BackofficeOrderItemInput[];
  /** Vide pour une ardoise. */
  payments:       BackofficeOrderPaymentInput[];
  idempotencyKey: string;
  customerId:     string | null;
  orderType:      OrderType;
  notes:          string | null;
  outstanding:    boolean;
}

export interface CreateBackofficeOrderResult {
  order_id:          string;
  order_number:      string;
  subtotal:          number;
  tax_amount:        number;
  total:             number;
  outstanding:       boolean;
  je_id:             string | null;
  idempotent_replay: boolean;
}

export function classifyBackofficeOrderError(message: string): CreateBackofficeOrderErrorCode {
  if (message.includes('idempotency_key_reused'))        return 'idempotency_key_reused';
  if (message.includes('permission_denied'))             return 'permission_denied';
  if (message.includes('reference_required'))            return 'reference_required';
  if (message.includes('payments_total_mismatch'))       return 'payments_total_mismatch';
  if (message.includes('outstanding_requires_customer')) return 'outstanding_requires_customer';
  if (message.includes('customer_is_b2b'))               return 'customer_is_b2b';
  if (message.includes('combo_not_supported'))           return 'combo_not_supported';
  if (message.includes('not sellable') || message.includes('not_sellable')) return 'product_not_sellable';
  if (message.includes('invalid_quantity'))              return 'invalid_quantity';
  if (message.includes('price_unresolved'))              return 'price_unresolved';
  if (message.includes('fiscal_period') || message.includes('period_undefined')
    || message.includes('no fiscal period'))             return 'fiscal_period_closed';
  return 'unknown';
}

export function useCreateBackofficeOrder() {
  const qc = useQueryClient();
  return useMutation<CreateBackofficeOrderResult, CreateBackofficeOrderError, CreateBackofficeOrderArgs>({
    mutationFn: async (args) => {
      const { data, error } = await supabase.rpc('create_backoffice_order_v1', {
        p_items:           args.items as unknown as never,
        p_payments:        (args.outstanding ? [] : args.payments) as unknown as never,
        p_idempotency_key: args.idempotencyKey,
        ...(args.customerId !== null ? { p_customer_id: args.customerId } : {}),
        p_order_type:      args.orderType,
        ...(args.notes !== null && args.notes.trim() !== '' ? { p_notes: args.notes.trim() } : {}),
        p_outstanding:     args.outstanding,
      });
      if (error) {
        const code = classifyBackofficeOrderError(error.message);
        const definitiveRejection = /^P000[1234]$/.test(error.code)
          && code !== 'unknown' && code !== 'idempotency_key_reused';
        throw new CreateBackofficeOrderError(code, error.message, definitiveRejection);
      }
      if (data === null) throw new CreateBackofficeOrderError('unknown', 'Empty RPC response');
      return data as unknown as CreateBackofficeOrderResult;
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['orders'] }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['customer-detail'] }),
      ]);
    },
  });
}
