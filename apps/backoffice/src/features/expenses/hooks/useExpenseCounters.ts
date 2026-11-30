// apps/backoffice/src/features/expenses/hooks/useExpenseCounters.ts
//
// Les compteurs de la liste des dépenses — comptés PAR LE SERVEUR (lot F7-01).
//
// Ils dérivaient des 200 lignes chargées et se présentaient comme le tout. Ils
// suivent désormais le prédicat exact de la table (`applyExpenseFilters`), sans
// le statut : un compteur qui se recalcule sur son propre filtre ne compte plus
// que lui-même (ADR-025 D2, même règle que la liste des commandes).
//
// Le MONTANT par statut (infobulle) n'a pas d'agrégat serveur : les agrégats
// PostgREST sont désactivés sur le projet. On lit donc `status, amount` — deux
// colonnes — jusqu'à `AMOUNT_SCAN_LIMIT` lignes, avec le compte exact. Si tout
// est arrivé, comptes et montants sont exacts. Sinon, les comptes repassent par
// des HEAD par statut et le montant devient `null` : l'infobulle dit qu'il n'a
// pas été totalisé, plutôt que de rendre une somme partielle.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import {
  applyExpenseFilters,
  EXPENSES_QUERY_KEY,
  type ExpensesListFilters,
  type ExpenseStatus,
} from './useExpensesList.js';

/** Plafond de lecture des montants — sous le `max_rows` PostgREST (1 000). */
export const AMOUNT_SCAN_LIMIT = 1000;

export type ExpenseCounterKey = ExpenseStatus | 'all';

export interface ExpenseCounterBucket {
  count: number;
  /** `null` = non totalisé (trop de lignes pour une lecture complète). */
  amount: number | null;
}

export type ExpenseCounters = Record<ExpenseCounterKey, ExpenseCounterBucket>;

const STATUSES: readonly ExpenseStatus[] = ['draft', 'submitted', 'approved', 'rejected', 'paid'];

/** Agrège des lignes COMPLÈTES. Exporté pour les tests. */
export function bucketExpenses(rows: readonly { status: string; amount: number | null }[]): ExpenseCounters {
  const acc = Object.fromEntries(
    (['all', ...STATUSES] as const).map((k) => [k, { count: 0, amount: 0 }]),
  ) as Record<ExpenseCounterKey, { count: number; amount: number }>;
  for (const r of rows) {
    const amount = Number(r.amount ?? 0);
    acc.all.count += 1;
    acc.all.amount += amount;
    const bucket = (acc as Record<string, { count: number; amount: number } | undefined>)[r.status];
    if (bucket === undefined) continue;
    bucket.count += 1;
    bucket.amount += amount;
  }
  return acc;
}

export function useExpenseCounters(filters: Omit<ExpensesListFilters, 'status'>) {
  return useQuery<ExpenseCounters>({
    queryKey: [...EXPENSES_QUERY_KEY, 'counters', filters] as const,
    staleTime: 15_000,
    queryFn: async () => {
      const scoped: ExpensesListFilters = { ...filters, status: 'all' };
      const base = supabase.from('expenses').select('status, amount', { count: 'exact' });
      const { data, count, error } = await applyExpenseFilters(base, scoped)
        .range(0, AMOUNT_SCAN_LIMIT - 1);
      if (error) throw error;
      const rows = data ?? [];
      if (count === null || rows.length >= count) return bucketExpenses(rows);

      // Lecture incomplète : des comptes exacts, sans montant.
      const counts = await Promise.all(STATUSES.map(async (s) => {
        const head = supabase.from('expenses').select('id', { count: 'exact', head: true });
        const res = await applyExpenseFilters(head, { ...filters, status: s });
        if (res.error) throw res.error;
        return [s, { count: res.count ?? 0, amount: null }] as const;
      }));
      return {
        all: { count, amount: null },
        ...Object.fromEntries(counts),
      } as ExpenseCounters;
    },
  });
}
