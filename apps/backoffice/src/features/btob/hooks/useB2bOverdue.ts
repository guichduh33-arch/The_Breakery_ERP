// apps/backoffice/src/features/btob/hooks/useB2bOverdue.ts
//
// Le retard B2B lu par le SERVEUR, selon la définition unique de
// `b2bOverdue.ts` (échéance = jour de facture + délai du client, 30 j par
// défaut). Deux consommateurs : le filtre « Overdue » de la liste des
// commandes, et les tuiles « Overdue » (liste des commandes, page Payments).

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { todayIsoDate } from '@breakery/utils';
import { supabase } from '@/lib/supabase.js';
import { B2B_OVERDUE_ORDER_STATUS, b2bOverdueOrFilter } from '../b2bOverdue.js';
import { useB2bCustomers } from './useB2bCustomers.js';
import { B2B_INVOICES_QUERY_KEY } from './useB2bInvoices.js';

export interface B2bOverdueFilterState {
  /** Filtre PostgREST prêt à poser, `null` tant que les délais ne sont pas connus. */
  filter: string | null;
  /** Délai de paiement par client — l'échéance affichée en dépend. */
  termsByCustomer: ReadonlyMap<string, number | null>;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

/** Délais des clients B2B et filtre de retard qui en découle. */
export function useB2bOverdueFilter(): B2bOverdueFilterState {
  const customers = useB2bCustomers();
  const today = todayIsoDate();
  const { data, isLoading, isError, refetch } = customers;
  return useMemo(() => {
    const rows = data ?? [];
    return {
      filter: data === undefined ? null : b2bOverdueOrFilter(rows, today),
      termsByCustomer: new Map(rows.map((c) => [c.id, c.b2b_payment_terms_days ?? null])),
      isLoading,
      isError,
      refetch: () => { void refetch(); },
    };
  }, [data, isLoading, isError, refetch, today]);
}

/**
 * Nombre de factures en retard, compté serveur (`head: true`, aucune ligne
 * transportée). `filter === null` = délais inconnus : la requête ne part pas
 * et la tuile rend un tiret plutôt qu'un zéro faux.
 */
export function useB2bOverdueCount(filter: string | null) {
  return useQuery<number>({
    queryKey: [...B2B_INVOICES_QUERY_KEY, 'overdue-count', filter],
    enabled: filter !== null,
    staleTime: 15_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('view_b2b_invoices')
        .select('invoice_id', { count: 'exact', head: true })
        .gt('outstanding', 0)
        // Même population que get_ar_aging_v2 (revue 2026-12-16 M13).
        .eq('order_status', B2B_OVERDUE_ORDER_STATUS)
        .or(filter ?? '');
      if (error) throw error;
      return count ?? 0;
    },
  });
}
