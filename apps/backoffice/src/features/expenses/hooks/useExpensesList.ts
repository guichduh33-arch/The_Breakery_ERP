// apps/backoffice/src/features/expenses/hooks/useExpensesList.ts
//
// BO expenses list. Filterable by status, category, payment_method, date range,
// free-text search on description / vendor_name / expense_number.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { ilikeAnyFilter } from '@/lib/postgrestSearch.js';
import type { Database } from '@breakery/supabase';

export type ExpenseRow = Database['public']['Tables']['expenses']['Row'] & { invoice_exempt?: boolean };
export type ExpenseCategoryRow = Database['public']['Tables']['expense_categories']['Row'];

export type ExpenseStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'paid';

export interface ExpensesListFilters {
  status?: ExpenseStatus | 'all';
  categoryId?: string;
  paymentMethod?: 'cash' | 'transfer' | 'card' | 'credit' | 'all';
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

export const EXPENSES_QUERY_KEY = ['expenses-bo'] as const;

/** Filtre `.or()` de la recherche dépenses (S1-13), `null` si rien à chercher. */
export function expenseSearchFilter(raw: string): string | null {
  return ilikeAnyFilter(['description', 'vendor_name', 'remarks', 'expense_number'], raw);
}

/**
 * La part du constructeur PostgREST dont les filtres ont besoin — type
 * structurel, même geste que `applyPoFilters` : la liste fenêtrée, ses
 * compteurs et l'historique d'une catégorie posent ainsi le MÊME prédicat.
 * Une tuile qui compterait sous un autre prédicat que la table qu'elle filtre
 * mentirait sans que rien ne le montre.
 */
interface ExpenseFilterChain {
  is(column: string, value: null): ExpenseFilterChain;
  eq(column: string, value: string): ExpenseFilterChain;
  gte(column: string, value: string): ExpenseFilterChain;
  lte(column: string, value: string): ExpenseFilterChain;
  or(filter: string): ExpenseFilterChain;
}

/** Filtres communs (hors tri et tranche). Exporté pour les tests. */
export function applyExpenseFilters<Q>(q: Q, filters: ExpensesListFilters): Q {
  let r = (q as unknown as ExpenseFilterChain).is('deleted_at', null);
  if (filters.status !== undefined && filters.status !== 'all') r = r.eq('status', filters.status);
  if (filters.categoryId !== undefined && filters.categoryId !== 'all') r = r.eq('category_id', filters.categoryId);
  if (filters.paymentMethod !== undefined && filters.paymentMethod !== 'all') {
    r = r.eq('payment_method', filters.paymentMethod);
  }
  if (filters.dateFrom !== undefined && filters.dateFrom !== '') r = r.gte('expense_date', filters.dateFrom);
  if (filters.dateTo !== undefined && filters.dateTo !== '') r = r.lte('expense_date', filters.dateTo);
  const search = expenseSearchFilter(filters.search ?? '');
  if (search !== null) r = r.or(search);
  return r as unknown as Q;
}

/**
 * Les 200 dépenses les plus récentes sous ces filtres. Réservé aux vues
 * bornées (historique d'une catégorie) : la liste des dépenses passe par
 * `useExpensesWindow`, qui ne tronque rien en silence (lot F7-01).
 */
export function useExpensesList(filters: ExpensesListFilters = {}) {
  return useQuery<ExpenseRow[]>({
    queryKey: [...EXPENSES_QUERY_KEY, filters] as const,
    queryFn: async () => {
      const base = supabase.from('expenses').select('*');
      const { data, error } = await applyExpenseFilters(base, filters)
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useExpenseCategories(includeInactive = false) {
  return useQuery<ExpenseCategoryRow[]>({
    queryKey: ['expense-categories', { includeInactive }] as const,
    queryFn: async () => {
      let query = supabase
        .from('expense_categories')
        .select('*');
      if (!includeInactive) query = query.eq('is_active', true);
      const { data, error } = await query.order('name', { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 5 * 60 * 1000, // 5 min — categories rarely change.
  });
}
