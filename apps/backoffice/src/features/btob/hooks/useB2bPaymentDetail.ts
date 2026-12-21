// apps/backoffice/src/features/btob/hooks/useB2bPaymentDetail.ts
//
// Détail d'un règlement B2B, lu à l'ouverture de sa ligne : référence,
// justificatif, factures imputées (numéro de facture), auteur, annulation.
// Un règlement annulé n'a plus d'allocation (void_b2b_payment_v1 les libère) :
// la liste vide se dit, elle ne se déduit pas.
// Le justificatif s'ouvre par une URL signée courte du bucket privé
// b2b-payment-proofs (policy de lecture b2b.read), jamais par une URL publique.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { B2B_PAYMENT_PROOF_BUCKET } from '../b2bPaymentProof.js';

export const B2B_PAYMENT_DETAIL_QUERY_KEY = ['b2b-payment-detail'] as const;

/** Durée de validité de l'URL signée d'un justificatif, en secondes. */
export const B2B_PAYMENT_PROOF_URL_TTL = 60;

export interface B2bPaymentDetail {
  id:             string;
  payment_number: string;
  reference:      string | null;
  notes:          string | null;
  proof_path:     string | null;
  created_at:     string;
  voided_at:      string | null;
  void_reason:    string | null;
  creator:        { full_name: string } | null;
  voider:         { full_name: string } | null;
  allocations: {
    id:             string;
    amount_applied: number;
    invoice: { invoice_number: string | null; order_number: string } | null;
  }[];
}

export function useB2bPaymentDetail(paymentId: string | null) {
  return useQuery<B2bPaymentDetail | null>({
    queryKey: [...B2B_PAYMENT_DETAIL_QUERY_KEY, paymentId],
    enabled: paymentId !== null,
    staleTime: 30_000,
    queryFn: async () => {
      if (paymentId === null) return null;
      const { data, error } = await supabase
        .from('b2b_payments')
        .select('id, payment_number, reference, notes, proof_path, created_at, voided_at, void_reason, '
          + 'creator:user_profiles!b2b_payments_created_by_fkey(full_name), '
          + 'voider:user_profiles!b2b_payments_voided_by_fkey(full_name), '
          + 'allocations:b2b_payment_allocations!b2b_payment_allocations_payment_id_fkey(id, amount_applied, '
          + 'invoice:orders!b2b_payment_allocations_invoice_id_fkey(invoice_number, order_number))')
        .eq('id', paymentId)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as unknown as B2bPaymentDetail | null;
    },
  });
}

/** URL signée à courte durée : demandée au clic, jamais conservée. */
export async function openB2bPaymentProof(path: string): Promise<void> {
  const { data, error } = await supabase.storage
    .from(B2B_PAYMENT_PROOF_BUCKET)
    .createSignedUrl(path, B2B_PAYMENT_PROOF_URL_TTL);
  if (error || !data?.signedUrl) throw new Error(error?.message ?? 'The proof file could not be opened.');
  window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
}
