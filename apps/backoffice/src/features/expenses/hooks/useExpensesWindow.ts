// apps/backoffice/src/features/expenses/hooks/useExpensesWindow.ts
//
// La liste des dépenses — régime FENÊTRÉ, ordre d'URGENCE (lot F7-01/02, audit
// Finance du 2026-11-30).
//
// ── Pourquoi fenêtré ────────────────────────────────────────────────────────
//
// L'ancienne requête lisait `.limit(200)` et les compteurs comptaient ces 200
// lignes en se présentant comme le tout. Le plafond n'apparaissait que dans une
// infobulle : au-delà, la liste mentait en silence. Le régime retenu est celui
// d'`OrdersListPage` et des commandes B2B : fenêtres de 50, pied qui déclare le
// CHARGÉ contre l'EXISTANT, pas de pages numérotées.
//
// ── Pourquoi un ordre d'urgence, et comment sans colonne calculée ───────────
//
// Trier par date enterrait les dépenses qui attendent une décision sous les
// dépenses déjà réglées. Sous « All expenses », la liste lit donc trois
// TRANCHES l'une après l'autre : soumises (à approuver), approuvées (à payer),
// puis tout le reste — chacune par date décroissante. PostgREST ne sait pas
// trier sur une expression `CASE` ; trois tranches filtrées par statut donnent
// le même ordre sans toucher au schéma.
//
// Les comptes des tranches sont lus UNE fois, au premier chargement (trois
// HEAD, aucune ligne transportée), et voyagent dans le curseur. Le planificateur
// `planExpenseWindow` est pur : il dit quelles tranches lire pour remplir une
// fenêtre, et s'il en reste après. Un statut filtré ne garde qu'une tranche.
//
// Limite assumée, commune à toute pagination par décalage : une dépense qui
// change de statut entre deux fenêtres peut apparaître deux fois (la page
// dédoublonne) ou être sautée jusqu'au prochain rechargement (15 s de
// fraîcheur). Les comptes figés dans le curseur ne la rattrapent pas.

import { useInfiniteQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import {
  applyExpenseFilters,
  EXPENSES_QUERY_KEY,
  type ExpenseRow,
  type ExpensesListFilters,
  type ExpenseStatus,
} from './useExpensesList.js';

export const EXPENSES_PAGE_SIZE = 50;

/** Une tranche : un statut précis, ou « tout sauf les statuts urgents ». */
export type ExpensePhase =
  | { kind: 'status'; status: ExpenseStatus }
  | { kind: 'rest'; excluded: readonly ExpenseStatus[] };

/** Ordre d'urgence : ce qui attend une décision, ce qui attend un paiement. */
export const URGENT_STATUSES: readonly ExpenseStatus[] = ['submitted', 'approved'];

export function expensePhases(status: ExpensesListFilters['status']): ExpensePhase[] {
  if (status !== undefined && status !== 'all') return [{ kind: 'status', status }];
  return [
    ...URGENT_STATUSES.map((s): ExpensePhase => ({ kind: 'status', status: s })),
    { kind: 'rest', excluded: URGENT_STATUSES },
  ];
}

export interface ExpenseWindowCursor {
  /** Comptes des tranches, lus au premier chargement. `null` = à lire. */
  counts: number[] | null;
  phase: number;
  offset: number;
}

export interface ExpenseSlice { phase: number; offset: number; limit: number }

/**
 * Planificateur PUR : quelles tranches lire pour remplir une fenêtre de `size`
 * lignes à partir de `(phase, offset)`, et où reprendre ensuite. `next` est
 * `null` quand plus aucune tranche n'a de ligne à rendre.
 */
export function planExpenseWindow(
  counts: readonly number[],
  start: { phase: number; offset: number },
  size: number,
): { slices: ExpenseSlice[]; next: { phase: number; offset: number } | null } {
  const slices: ExpenseSlice[] = [];
  let phase = start.phase;
  let offset = start.offset;
  let left = size;
  while (left > 0 && phase < counts.length) {
    const available = (counts[phase] ?? 0) - offset;
    if (available <= 0) { phase += 1; offset = 0; continue; }
    const take = Math.min(available, left);
    slices.push({ phase, offset, limit: take });
    left -= take;
    offset += take;
    if (offset >= (counts[phase] ?? 0)) { phase += 1; offset = 0; }
  }
  let remaining = 0;
  for (let p = phase; p < counts.length; p += 1) {
    remaining += (counts[p] ?? 0) - (p === phase ? offset : 0);
  }
  return { slices, next: remaining > 0 ? { phase, offset } : null };
}

/** Pose le prédicat d'une tranche sur un constructeur déjà filtré. */
interface PhaseChain {
  eq(column: string, value: string): PhaseChain;
  not(column: string, operator: string, value: string): PhaseChain;
}
function applyPhase<Q>(q: Q, phase: ExpensePhase): Q {
  const chain = q as unknown as PhaseChain;
  const out = phase.kind === 'status'
    ? chain.eq('status', phase.status)
    : chain.not('status', 'in', `(${phase.excluded.join(',')})`);
  return out as unknown as Q;
}

/** Les filtres de la page SANS le statut : la tranche porte le statut. */
function withoutStatus(filters: ExpensesListFilters): ExpensesListFilters {
  return { ...filters, status: 'all' };
}

async function countPhase(filters: ExpensesListFilters, phase: ExpensePhase): Promise<number> {
  const base = supabase.from('expenses').select('id', { count: 'exact', head: true });
  const { count, error } = await applyPhase(applyExpenseFilters(base, withoutStatus(filters)), phase);
  if (error) throw error;
  return count ?? 0;
}

async function readSlice(
  filters: ExpensesListFilters,
  phase: ExpensePhase,
  offset: number,
  limit: number,
): Promise<ExpenseRow[]> {
  const base = supabase.from('expenses').select('*');
  const { data, error } = await applyPhase(applyExpenseFilters(base, withoutStatus(filters)), phase)
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false })
    // Départage STABLE : deux dépenses du même instant n'ont sinon pas d'ordre
    // garanti, et une fenêtre suivante pourrait rendre une ligne déjà vue.
    .order('id', { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  return data ?? [];
}

export interface ExpensesWindowPage {
  rows: ExpenseRow[];
  /** Lignes qui EXISTENT sous ces filtres (somme des tranches). */
  total: number;
  next: ExpenseWindowCursor | null;
}

export function useExpensesWindow(filters: ExpensesListFilters) {
  return useInfiniteQuery<ExpensesWindowPage, Error>({
    queryKey: [...EXPENSES_QUERY_KEY, 'window', filters] as const,
    staleTime: 15_000,
    initialPageParam: { counts: null, phase: 0, offset: 0 } satisfies ExpenseWindowCursor,
    queryFn: async ({ pageParam }) => {
      const cursor = pageParam as ExpenseWindowCursor;
      const phases = expensePhases(filters.status);
      const counts = cursor.counts
        ?? await Promise.all(phases.map((p) => countPhase(filters, p)));
      const plan = planExpenseWindow(counts, cursor, EXPENSES_PAGE_SIZE);
      const parts = await Promise.all(plan.slices.map((s) => {
        const phase = phases[s.phase];
        return phase === undefined ? Promise.resolve([]) : readSlice(filters, phase, s.offset, s.limit);
      }));
      return {
        rows: parts.flat(),
        total: counts.reduce((a, b) => a + b, 0),
        next: plan.next === null ? null : { counts, ...plan.next },
      };
    },
    getNextPageParam: (lastPage) => lastPage.next ?? undefined,
  });
}
