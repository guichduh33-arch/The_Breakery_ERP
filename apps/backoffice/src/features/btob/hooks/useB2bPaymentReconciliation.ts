// apps/backoffice/src/features/btob/hooks/useB2bPaymentReconciliation.ts
//
// État bancaire des règlements B2B lus (get_b2b_payment_reconciliation_v1,
// migration 20261216000002) : rapproché, en transit, ou pas encore rapproché.
// La RPC refuse plus de 500 ids ; la liste des règlements reçus en lit 500 au
// plus (B2B_PAYMENTS_RECEIVED_CAP), le découpage reste une ceinture.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

export const B2B_PAYMENT_RECONCILIATION_QUERY_KEY = ['b2b-payment-reconciliation'] as const;
const RPC_MAX_IDS = 500;

export type B2bBankMatch = 'matched' | 'not_matched' | 'not_applicable';

export interface B2bPaymentReconciliation {
  payment_id:            string;
  reconciled:            boolean;
  in_transit:            boolean;
  voided:                boolean;
  method:                string;
  bank_transaction_date: string | null;
  bank_reference:        string | null;
}

/**
 * Espèces et avoir ne passent pas par la banque : « n/a ». Un règlement annulé
 * n'a plus rien à rapprocher. Le reste est rapproché ou non (un règlement
 * marqué en transit reste « non rapproché »).
 */
export function b2bBankMatch(method: string, row: B2bPaymentReconciliation | undefined): B2bBankMatch | null {
  if (method === 'cash' || method === 'store_credit') return 'not_applicable';
  if (row === undefined) return null;
  if (row.voided) return 'not_applicable';
  return row.reconciled ? 'matched' : 'not_matched';
}

export const B2B_BANK_MATCH_LABEL: Record<B2bBankMatch, string> = {
  matched:        'Matched',
  not_matched:    'Not matched',
  not_applicable: 'n/a',
};

export function useB2bPaymentReconciliation(paymentIds: readonly string[], enabled = true) {
  const ids = [...new Set(paymentIds)].sort();
  return useQuery<Map<string, B2bPaymentReconciliation>>({
    queryKey: [...B2B_PAYMENT_RECONCILIATION_QUERY_KEY, ids],
    enabled: enabled && ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const out = new Map<string, B2bPaymentReconciliation>();
      for (let i = 0; i < ids.length; i += RPC_MAX_IDS) {
        const { data, error } = await supabase.rpc('get_b2b_payment_reconciliation_v1', {
          p_payment_ids: ids.slice(i, i + RPC_MAX_IDS),
        });
        if (error) throw error;
        for (const row of data ?? []) {
          out.set(row.payment_id, {
            payment_id:            row.payment_id,
            reconciled:            row.reconciled === true,
            in_transit:            row.in_transit === true,
            voided:                row.voided === true,
            method:                row.method,
            bank_transaction_date: row.bank_transaction_date ?? null,
            bank_reference:        row.bank_reference ?? null,
          });
        }
      }
      return out;
    },
  });
}
