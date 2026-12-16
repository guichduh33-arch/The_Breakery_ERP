// apps/backoffice/src/features/customers/hooks/useUpdateB2bCreditTerms.ts
//
// Lot D (2026-12-16) — plafond de crédit B2B et délai de paiement depuis la
// fiche client, par la RPC existante `update_customer_credit_terms_v1`
// (ADR-020 déc. 1, seul chemin d'écriture des champs financiers d'une fiche).
// La RPC exige `customers.b2b.update` pour ces clés, verrouille la ligne et
// écrit `audit_logs` avec le diff avant/après.
//
// Le patch ne porte QUE les clés modifiées (la présence d'une clé vaut
// intention). `null` efface la valeur : plafond vide = pas de plafond B2B,
// délai vide = pas de délai (le retard retombe alors sur 30 j).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { B2B_CUSTOMERS_QUERY_KEY } from '@/features/btob/hooks/useB2bCustomers.js';
import { B2B_INVOICES_QUERY_KEY } from '@/features/btob/hooks/useB2bInvoices.js';
import { B2B_DASHBOARD_QUERY_KEY } from '@/features/btob/hooks/useB2bDashboard.js';
import { B2B_STATEMENT_QUERY_KEY } from '@/features/btob/hooks/useB2bStatement.js';

export interface B2bCreditTermsPatch {
  b2b_credit_limit?: number | null;
  b2b_payment_terms_days?: number | null;
}

/** Message lisible pour une erreur de la RPC. */
export function b2bCreditTermsErrorMessage(message: string): string {
  if (message.includes('customers.b2b.update')) return 'You do not have permission to change B2B credit terms.';
  if (message.includes('invalid_credit_limit')) return 'The credit limit must be zero or more.';
  if (message.includes('invalid_payment_terms')) return 'Payment terms must be zero or more days.';
  if (message.includes('empty_patch')) return 'Nothing to save.';
  if (message.includes('customer_not_found_or_inactive')) return 'This customer no longer exists or is inactive.';
  return 'The B2B credit terms could not be saved. Please try again.';
}

export function useUpdateB2bCreditTerms(customerId: string | undefined) {
  const qc = useQueryClient();
  return useMutation<void, Error, B2bCreditTermsPatch>({
    mutationFn: async (patch) => {
      if (customerId === undefined) throw new Error('id required');
      if (Object.keys(patch).length === 0) throw new Error('empty_patch');
      const { error } = await supabase.rpc('update_customer_credit_terms_v1', {
        p_customer_id: customerId,
        // Objet plat de nombres ou de null : une valeur JSON telle quelle.
        p_patch: { ...patch },
      });
      if (error !== null) throw new Error(b2bCreditTermsErrorMessage(error.message));
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['customer-detail', customerId] }),
        // Le délai fixe l'échéance et le retard ; le plafond, le crédit disponible.
        qc.invalidateQueries({ queryKey: B2B_CUSTOMERS_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: B2B_INVOICES_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: B2B_DASHBOARD_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: B2B_STATEMENT_QUERY_KEY }),
      ]);
    },
  });
}
