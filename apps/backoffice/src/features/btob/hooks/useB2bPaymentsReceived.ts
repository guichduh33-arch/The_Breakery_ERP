// apps/backoffice/src/features/btob/hooks/useB2bPaymentsReceived.ts
//
// Session 24 / Phase 2.A.4 — list rows from the b2b_payments ledger (S24
// migration _010). Joined with `customers` for display name. Period filter
// drives a paid_at lower bound on the server.
//
// 2026-12-16 (lot A) : `status` sépare les règlements actifs (défaut, seuls
// comptés dans les totaux) des règlements annulés, consultables à part avec
// leur badge « Voided » au lieu de disparaître.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

export type B2bPaymentsPeriod = 'all' | '7d' | '30d' | 'mtd';

/** Règlements actifs (encaissés) ou annulés (void_b2b_payment_v1). */
export type B2bPaymentsStatus = 'active' | 'voided';

export interface B2bPaymentReceivedRow {
  id:             string;
  payment_number: string;
  customer_id:    string;
  customer_name:  string | null;
  company_name:   string | null;
  amount:         number;
  method:         string;
  reference:      string | null;
  paid_at:        string;
  notes:          string | null;
  proof_path:     string | null;
  voided_at:      string | null;
  void_reason:    string | null;
}

export const B2B_PAYMENTS_RECEIVED_QUERY_KEY = ['b2b-payments-received'] as const;

/** Lignes lues au plus. La page additionne côté client : au-delà, elle le DIT. */
export const B2B_PAYMENTS_RECEIVED_CAP = 500;

export interface B2bPaymentsReceived {
  rows:   B2bPaymentReceivedRow[];
  /** Vrai quand des paiements plus anciens existent au-delà du plafond. */
  capped: boolean;
}

function periodLowerBound(period: B2bPaymentsPeriod): string | null {
  const now = new Date();
  switch (period) {
    case '7d': {
      const d = new Date(now); d.setDate(d.getDate() - 7); return d.toISOString();
    }
    case '30d': {
      const d = new Date(now); d.setDate(d.getDate() - 30); return d.toISOString();
    }
    case 'mtd': {
      const d = new Date(now.getFullYear(), now.getMonth(), 1); return d.toISOString();
    }
    default: return null;
  }
}

export function useB2bPaymentsReceived(
  period: B2bPaymentsPeriod = 'all',
  status: B2bPaymentsStatus = 'active',
  enabled = true,
) {
  return useQuery<B2bPaymentsReceived>({
    queryKey: [...B2B_PAYMENTS_RECEIVED_QUERY_KEY, period, status],
    staleTime: 60_000,
    enabled,
    queryFn: async () => {
      // CAP + 1 : la ligne de trop prouve la troncature, sans compter `exact`.
      const base = supabase
        .from('b2b_payments')
        .select('id, payment_number, customer_id, amount, method, reference, paid_at, notes, proof_path, voided_at, void_reason, customers!inner(name, b2b_company_name)');
      // Règlements annulés exclus des actifs : ils ne sont plus encaissés (void_b2b_payment_v1).
      let q = (status === 'voided' ? base.not('voided_at', 'is', null) : base.is('voided_at', null))
        .order('paid_at', { ascending: false })
        .limit(B2B_PAYMENTS_RECEIVED_CAP + 1);

      const lb = periodLowerBound(period);
      if (lb !== null) q = q.gte('paid_at', lb);

      const { data, error } = await q;
      if (error) throw error;

      const rows = (data ?? []) as unknown as {
        id: string; payment_number: string; customer_id: string;
        amount: number; method: string; reference: string | null;
        paid_at: string; notes: string | null;
        proof_path: string | null; voided_at: string | null; void_reason: string | null;
        customers: { name: string | null; b2b_company_name: string | null } | null;
      }[];
      const capped = rows.length > B2B_PAYMENTS_RECEIVED_CAP;
      return { capped, rows: rows.slice(0, B2B_PAYMENTS_RECEIVED_CAP).map((r) => ({
        id:             r.id,
        payment_number: r.payment_number,
        customer_id:    r.customer_id,
        customer_name:  r.customers?.name ?? null,
        company_name:   r.customers?.b2b_company_name ?? null,
        amount:         Number(r.amount),
        method:         r.method,
        reference:      r.reference,
        paid_at:        r.paid_at,
        notes:          r.notes,
        proof_path:     r.proof_path ?? null,
        voided_at:      r.voided_at ?? null,
        void_reason:    r.void_reason ?? null,
      })) };
    },
  });
}
