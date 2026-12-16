// apps/backoffice/src/features/btob/hooks/useB2bOrderDetail.ts
//
// La fiche commande B2B (lot D, 2026-12-16) : la commande, le délai de
// paiement de son client (pour l'échéance) et les règlements imputés sur sa
// facture.
//
// Une commande annulée est exclue de `view_b2b_invoices` : la fiche la relit
// alors dans `orders` pour qu'un lien depuis le filtre « Voided » de la liste
// ouvre bien quelque chose, au lieu de « Order not found ».

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import {
  B2B_INVOICES_QUERY_KEY, B2B_ORDER_TYPE, B2B_VOIDED_STATUS, type B2bInvoiceRow,
} from './useB2bInvoices.js';
import { voidedOrderToRow } from './useB2bOrdersList.js';

export interface B2bOrderDetail {
  order: B2bInvoiceRow;
  /** Délai de paiement du client, `null` quand il n'est pas renseigné. */
  termsDays: number | null;
}

/** Lecture complète de la fiche — exportée pour tester les requêtes. */
export async function fetchB2bOrderDetail(orderId: string): Promise<B2bOrderDetail | null> {
  const { data, error } = await supabase
    .from('view_b2b_invoices')
    .select('*')
    .eq('invoice_id', orderId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  let order = data as B2bInvoiceRow | null;
  if (order === null) {
    const voided = await supabase
      .from('orders')
      .select(
        'id, order_number, invoice_number, customer_id, total, created_at, paid_at, status, '
          + 'pickup_date, b2b_delivered_at, voided_at, void_reason, customers(name, b2b_company_name)',
      )
      .eq('id', orderId)
      .eq('order_type', B2B_ORDER_TYPE)
      .eq('status', B2B_VOIDED_STATUS)
      .maybeSingle();
    if (voided.error) throw new Error(voided.error.message);
    if (voided.data === null) return null;
    order = voidedOrderToRow(voided.data as unknown as Parameters<typeof voidedOrderToRow>[0]);
  }

  // Le délai n'est pas porté par la vue. Son absence ne fait pas tomber la
  // fiche : l'échéance s'affiche alors « — ».
  let termsDays: number | null = null;
  if (order.customer_id !== '') {
    const cust = await supabase
      .from('customers')
      .select('b2b_payment_terms_days')
      .eq('id', order.customer_id)
      .maybeSingle();
    if (cust.error === null) {
      const raw = (cust.data as { b2b_payment_terms_days?: number | null } | null)?.b2b_payment_terms_days;
      termsDays = typeof raw === 'number' ? raw : null;
    }
  }
  return { order, termsDays };
}

export function useB2bOrderDetail(orderId: string | undefined) {
  return useQuery<B2bOrderDetail | null>({
    queryKey: [...B2B_INVOICES_QUERY_KEY, 'detail', orderId],
    enabled: Boolean(orderId),
    queryFn: () => fetchB2bOrderDetail(orderId ?? ''),
  });
}

export interface B2bOrderPaymentLine {
  allocationId: string;
  amount: number;
  /** `payment` pour un règlement, `adjustment` pour un ajustement de créance imputé. */
  kind: 'payment' | 'adjustment';
  number: string | null;
  date: string | null;
  method: string | null;
  /** Règlement annulé depuis (revue 2026-12-16 M9) : affiché barré, hors total. */
  voided: boolean;
}

interface RawAllocation {
  id: string;
  amount_applied: number | string;
  created_at: string;
  payment: { payment_number: string; method: string; paid_at: string } | null;
  adjustment: { created_at: string } | null;
}

export function toOrderPaymentLines(rows: readonly RawAllocation[]): B2bOrderPaymentLine[] {
  return rows.map((r) => ({
    allocationId: r.id,
    amount: Number(r.amount_applied),
    kind: r.payment !== null ? 'payment' : 'adjustment',
    number: r.payment?.payment_number ?? null,
    date: r.payment?.paid_at ?? r.adjustment?.created_at ?? r.created_at,
    method: r.payment?.method ?? null,
    voided: false,
  }));
}

interface RawVoidedPayment {
  id: string;
  payment_number: string;
  method: string;
  paid_at: string | null;
  created_at: string;
  allocation: unknown;
}

/**
 * Règlements annulés qui avaient imputé cette facture. L'annulation supprime
 * leurs imputations, mais `b2b_payments.allocation` (figé après annulation)
 * garde le montant appliqué à chaque facture.
 */
export function toVoidedOrderPaymentLines(
  rows: readonly RawVoidedPayment[],
  orderId: string,
): B2bOrderPaymentLine[] {
  return rows.flatMap((r) => {
    if (!Array.isArray(r.allocation)) return [];
    const amount = r.allocation.reduce<number>((acc, item: unknown) => {
      if (item === null || typeof item !== 'object') return acc;
      const it = item as { invoice_id?: unknown; amount_applied?: unknown };
      const n = Number(it.amount_applied);
      return it.invoice_id === orderId && Number.isFinite(n) ? acc + n : acc;
    }, 0);
    if (!(amount > 0)) return [];
    return [{
      allocationId: `voided-${r.id}`,
      amount,
      kind: 'payment' as const,
      number: r.payment_number,
      date: r.paid_at ?? r.created_at,
      method: r.method,
      voided: true,
    }];
  });
}

/**
 * Règlements imputés sur la facture de cette commande, du plus ancien au plus
 * récent. Un règlement annulé a libéré ses imputations ; il reste listé, marqué
 * annulé, à partir de son `allocation` figé (revue 2026-12-16 M9).
 */
export function useB2bOrderPayments(orderId: string | undefined, enabled = true) {
  return useQuery<B2bOrderPaymentLine[]>({
    queryKey: [...B2B_INVOICES_QUERY_KEY, 'order-payments', orderId],
    enabled: enabled && Boolean(orderId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('b2b_payment_allocations')
        .select(
          'id, amount_applied, created_at, '
            + 'payment:b2b_payments!b2b_payment_allocations_payment_id_fkey(payment_number, method, paid_at), '
            + 'adjustment:b2b_balance_adjustments(created_at)',
        )
        .eq('invoice_id', orderId ?? '')
        .order('created_at', { ascending: true })
        .limit(200);
      if (error) throw error;
      const voided = await supabase
        .from('b2b_payments')
        .select('id, payment_number, method, paid_at, created_at, allocation')
        .not('voided_at', 'is', null)
        .contains('allocation', [{ invoice_id: orderId ?? '' }])
        .order('paid_at', { ascending: true })
        .limit(200);
      if (voided.error) throw voided.error;
      const lines = [
        ...toOrderPaymentLines((data ?? []) as unknown as RawAllocation[]),
        ...toVoidedOrderPaymentLines(voided.data ?? [], orderId ?? ''),
      ];
      return lines.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
    },
  });
}
