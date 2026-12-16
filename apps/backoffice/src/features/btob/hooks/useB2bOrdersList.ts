// apps/backoffice/src/features/btob/hooks/useB2bOrdersList.ts
//
// La liste des commandes B2B — régime FENÊTRÉ, filtres et tri SERVEUR.
//
// ── Pourquoi un hook NEUF, et pas un argument de plus sur `useB2bInvoices` ───
//
// `useB2bInvoices` a trois appelants. Deux d'entre eux — `RecordB2bPaymentModal`
// et `B2bInvoicesTab` — dépendent de son ordre `invoice_date` ASCENDANT, qui est
// l'ordre d'IMPUTATION FIFO des règlements côté serveur. Y greffer un tri ou une
// tranche mettrait un écran d'argent à la merci d'un défaut d'appel : un
// paramètre oublié, et la modale de règlement proposerait d'imputer sur les
// factures dans le mauvais ordre. Les deux régimes de lecture sont donc deux
// fonctions, et `useB2bInvoices` n'est pas touché.
//
// ── Pourquoi fenêtré, alors qu'il y a onze factures aujourd'hui ─────────────
//
// L'ancien écran lisait `.limit(500)` et affichait « N of N » calculé sur ce
// qu'il avait reçu. Ce n'est pas un défaut de présentation : au-delà de 500
// commandes le pied MENT sur le total, et les quatre compteurs de la bande
// comptent 500 lignes en se présentant comme le tout. À vingt commandes B2B par
// mois, le plafond tombe en deux ans — et il tombe SANS RIEN DIRE.
//
// Le régime retenu est celui d'`OrdersListPage` : progression par fenêtres, pied
// qui déclare le CHARGÉ contre l'EXISTANT. Pas de pages numérotées : « page 7 »
// d'un flux qui bouge n'est pas une adresse stable — une commande créée pendant
// la lecture décale tout ce qui suit.
//
// ── Ce que la base fournit déjà ─────────────────────────────────────────────
//
// `view_b2b_invoices` est une vue
// `security_invoker` lue par PostgREST : `.range()`, `{ count: 'exact' }`,
// `.or(…ilike…)` et `.order()` sont des capacités de l'existant. La RLS suit
// l'appelant, comme avant.

import { useInfiniteQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import {
  B2B_INVOICES_QUERY_KEY, B2B_ORDER_TYPE, B2B_VOIDED_STATUS, type B2bInvoiceRow,
} from './useB2bInvoices.js';
import { B2B_OVERDUE_ORDER_STATUS } from '../b2bOverdue.js';

/** Colonnes triables — celles que la VUE porte telles qu'on les AFFICHE. */
export type B2bOrdersSortColumn = 'invoice_date' | 'pickup_date' | 'order_number' | 'invoice_total';
export type B2bOrdersSortDir = 'asc' | 'desc';
/**
 * Filtres de la liste. `partial` = réglée en partie (reste dû ET déjà payé) ;
 * `overdue` = en retard selon `b2bOverdue.ts` ; `voided` = commandes annulées,
 * que la vue exclut et qui se lisent donc dans `orders`.
 */
export type B2bPaymentFilter = 'all' | 'unpaid' | 'partial' | 'overdue' | 'paid' | 'voided';

export const B2B_ORDERS_SORT_COLUMNS: readonly B2bOrdersSortColumn[] =
  ['invoice_date', 'pickup_date', 'order_number', 'invoice_total'];

/**
 * Taille de fenêtre. 50, comme `useOrdersList` : assez pour que le premier
 * chargement couvre la lecture ordinaire, assez peu pour qu'il reste court.
 */
export const B2B_ORDERS_PAGE_SIZE = 50;

const COLS =
  'invoice_id, order_number, invoice_number, customer_id, b2b_company_name, ' +
  'customer_name, invoice_total, invoice_date, paid_at, order_status, age_days, ' +
  'is_unpaid, amount_paid, outstanding, pickup_date, b2b_delivered_at';

/**
 * Une recherche part dans une chaîne de filtre PostgREST où la virgule sépare
 * les termes et la parenthèse groupe. Un client nommé « Ayu, Warung (Bali) »
 * casserait donc le filtre — au mieux une erreur, au pire un prédicat autre que
 * celui qu'on croit poser. On retire les caractères STRUCTURELS et les jokers,
 * plutôt que d'espérer un échappement correct à travers deux couches.
 */
export function sanitizeB2bSearch(raw: string): string {
  return raw.replace(/[,()*%\\."']/g, ' ').trim().slice(0, 64);
}

export interface B2bOrdersListParams {
  payment: B2bPaymentFilter;
  /**
   * Filtre PostgREST du retard (`b2bOverdueOrFilter`). Obligatoire pour
   * `payment = 'overdue'` : tant qu'il est `null` (délais des clients pas
   * encore lus), la requête ne part pas.
   */
  overdueFilter?: string | null;
  search:  string;
  sort:    B2bOrdersSortColumn;
  dir:     B2bOrdersSortDir;
}

export interface B2bOrdersListPage {
  rows: B2bInvoiceRow[];
  /** Nombre de lignes qui EXISTENT sous ces filtres, tout serveur confondu. */
  total: number;
}

// Commandes annulées : colonnes de `orders` ramenées à la forme d'une ligne de
// la vue. Une annulation exige qu'aucun règlement ne soit imputé (cancel v7) :
// payé et reste dû valent donc zéro.
const VOIDED_COLS =
  'id, order_number, invoice_number, customer_id, total, created_at, paid_at, status, ' +
  'pickup_date, b2b_delivered_at, voided_at, void_reason, customers(name, b2b_company_name)';

const VOIDED_SORT: Record<B2bOrdersSortColumn, string> = {
  invoice_date: 'created_at',
  pickup_date: 'pickup_date',
  order_number: 'order_number',
  invoice_total: 'total',
};

interface RawVoidedOrder {
  id: string; order_number: string; invoice_number: string | null; customer_id: string | null;
  total: number | string | null; created_at: string; paid_at: string | null; status: string;
  pickup_date: string | null; b2b_delivered_at: string | null;
  voided_at: string | null; void_reason: string | null;
  customers: { name: string | null; b2b_company_name: string | null } | null;
}

/** Une commande annulée lue dans `orders`, à la forme d'une ligne de la vue. */
export function voidedOrderToRow(r: RawVoidedOrder): B2bInvoiceRow {
  return {
    invoice_id: r.id,
    order_number: r.order_number,
    invoice_number: r.invoice_number,
    customer_id: r.customer_id ?? '',
    b2b_company_name: r.customers?.b2b_company_name ?? null,
    customer_name: r.customers?.name ?? null,
    invoice_total: Number(r.total ?? 0),
    invoice_date: r.created_at,
    paid_at: r.paid_at,
    order_status: r.status,
    age_days: 0,
    is_unpaid: false,
    amount_paid: 0,
    outstanding: 0,
    pickup_date: r.pickup_date,
    b2b_delivered_at: r.b2b_delivered_at,
    voided_at: r.voided_at,
    void_reason: r.void_reason,
  };
}

async function fetchVoidedPage(params: B2bOrdersListParams, offset: number): Promise<B2bOrdersListPage> {
  let q = supabase
    .from('orders')
    .select(VOIDED_COLS, { count: 'exact' })
    .eq('order_type', B2B_ORDER_TYPE)
    .eq('status', B2B_VOIDED_STATUS)
    .order(VOIDED_SORT[params.sort], { ascending: params.dir === 'asc', nullsFirst: false })
    .order('id', { ascending: true })
    .range(offset, offset + B2B_ORDERS_PAGE_SIZE - 1);
  const needle = sanitizeB2bSearch(params.search);
  if (needle !== '') {
    // Les noms de client vivent dans la table embarquée : la recherche des
    // annulées porte sur les numéros de commande et de facture.
    q = q.or(`order_number.ilike.%${needle}%,invoice_number.ilike.%${needle}%`);
  }
  const { data, error, count } = await q;
  if (error) throw error as Error;
  return {
    rows: ((data ?? []) as unknown as RawVoidedOrder[]).map(voidedOrderToRow),
    total: count ?? 0,
  };
}

export function useB2bOrdersList(params: B2bOrdersListParams) {
  return useInfiniteQuery<B2bOrdersListPage, Error>({
    queryKey: [...B2B_INVOICES_QUERY_KEY, 'orders-list', params],
    staleTime: 15_000,
    initialPageParam: 0,
    enabled: params.payment !== 'overdue' || (params.overdueFilter ?? null) !== null,
    queryFn: async ({ pageParam }) => {
      const offset = pageParam as number;
      if (params.payment === 'voided') return fetchVoidedPage(params, offset);
      let q = supabase
        .from('view_b2b_invoices')
        .select(COLS, { count: 'exact' })
        .order(params.sort, { ascending: params.dir === 'asc', nullsFirst: false })
        // Départage STABLE : à `invoice_date` égal (deux commandes du même
        // instant, ou tri par montant), l'ordre serait sinon libre côté
        // Postgres — et une fenêtre suivante pourrait rendre une ligne déjà
        // affichée ou en sauter une.
        .order('invoice_id', { ascending: true })
        .range(offset, offset + B2B_ORDERS_PAGE_SIZE - 1);

      if (params.payment === 'unpaid') q = q.gt('outstanding', 0);
      else if (params.payment === 'paid') q = q.lte('outstanding', 0);
      else if (params.payment === 'partial') q = q.gt('outstanding', 0).gt('amount_paid', 0);
      // Même population que get_ar_aging_v2 : statut b2b_pending (revue 2026-12-16 M13).
      else if (params.payment === 'overdue') {
        q = q.gt('outstanding', 0).eq('order_status', B2B_OVERDUE_ORDER_STATUS).or(params.overdueFilter ?? '');
      }

      const needle = sanitizeB2bSearch(params.search);
      if (needle !== '') {
        // Par CLIENT et par NUMÉRO DE COMMANDE : c'est l'écran où l'on poursuit
        // un impayé nommé. Le numéro de facture suit, c'est la même poursuite
        // depuis le document plutôt que depuis la commande.
        q = q.or(
          `order_number.ilike.%${needle}%,` +
          `invoice_number.ilike.%${needle}%,` +
          `b2b_company_name.ilike.%${needle}%,` +
          `customer_name.ilike.%${needle}%`,
        );
      }

      const { data, error, count } = await q;
      if (error) throw error as Error;
      return {
        rows: (data ?? []) as unknown as B2bInvoiceRow[],
        total: count ?? 0,
      };
    },
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((n, p) => n + p.rows.length, 0);
      return loaded >= lastPage.total ? undefined : loaded;
    },
  });
}
