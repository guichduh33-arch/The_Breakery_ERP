// apps/backoffice/src/features/btob/hooks/useB2bInvoiceLabels.ts
//
// Numéros lisibles d'un lot de factures B2B (invoice_number, à défaut
// order_number) : l'écran de succès d'un règlement et le détail d'un paiement
// nomment les factures soldées au lieu d'afficher des fragments d'UUID.
// Lecture par id : une facture soldée a quitté la liste des factures ouvertes.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { B2B_INVOICES_QUERY_KEY } from './useB2bInvoices.js';

export interface B2bInvoiceLabelRow {
  invoice_id:     string;
  invoice_number: string | null;
  order_number:   string | null;
}

/** Libellé affiché : le numéro de facture, sinon le numéro de commande. */
export function b2bInvoiceLabel(row: { invoice_number: string | null; order_number: string | null } | undefined): string | null {
  if (row === undefined) return null;
  return row.invoice_number ?? row.order_number ?? null;
}

export function useB2bInvoiceLabels(invoiceIds: readonly string[], enabled = true) {
  const ids = [...new Set(invoiceIds)].sort();
  return useQuery<Map<string, string>>({
    queryKey: [...B2B_INVOICES_QUERY_KEY, 'labels', ids],
    enabled: enabled && ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('view_b2b_invoices')
        .select('invoice_id, invoice_number, order_number')
        .in('invoice_id', ids);
      if (error) throw error;
      const labels = new Map<string, string>();
      for (const row of (data ?? []) as B2bInvoiceLabelRow[]) {
        const label = b2bInvoiceLabel(row);
        if (row.invoice_id !== null && label !== null) labels.set(row.invoice_id, label);
      }
      return labels;
    },
  });
}
