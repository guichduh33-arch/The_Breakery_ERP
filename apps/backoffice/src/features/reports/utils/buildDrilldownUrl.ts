/**
 * Session 31 — Reports Drill-Down navigation transverse.
 * Session 32 — Extended with `order_list` filter-only entity.
 * Session 59 — Extended with `b2b_invoices` / `cash_treasury` filter-only
 *   entities (Task 6a — JE drilldown to source).
 *
 * Pure helper mapping (entity, id, filter?) → URL string or null.
 * Used by <DrilldownLink> component to build navigation targets from report cells.
 *
 * Returns `null` when the combo has no viable target (empty id for detail/list-with-id
 * entities, unknown entity). Callers render plain text instead of <Link> in that case.
 *
 * `order_list`, `b2b_invoices`, `cash_treasury` are filter-only entities: pass
 * `id=''` and the URL is built from the base route (+ `filter` when relevant).
 *
 * S3-22 — `sales_by_product` et `purchase_items` : liens d'un rapport vers un
 * autre, filter-only eux aussi. Le filtre porte les clés que la page CIBLE lit
 * (`start` / `end` de `useReportPeriod`, `category_id` / `supplier_id`).
 *
 * Lot F2 (audit Finance) — `journal` (filter-only : période, compte, source,
 * avec les clés que le journal lit : `start` / `end` / `account` / `source`)
 * et `journal_entry` (une écriture ouverte dans le journal par `?entry=`, son
 * numéro ou son id). Un montant de rapport mène ainsi à ses écritures.
 */

import { FINANCE_ROUTES } from '@/layouts/financeAccess.js';

export type DrilldownEntity =
  | 'product'
  | 'category'
  | 'user'
  | 'customer'
  | 'order'
  | 'recipe'
  | 'account'
  | 'supplier'
  | 'expense'
  | 'purchase_order'
  | 'order_list'
  | 'b2b_invoices'
  | 'cash_treasury'
  | 'sales_by_product'
  | 'purchase_items'
  | 'journal'
  | 'journal_entry'
  | 'b2b_order'
  | 'fixed_asset'
  | 'profit_loss';

export interface DrilldownFilter {
  // S31 legacy filter keys
  date_from?:      string;
  date_to?:        string;
  category_id?:    string;
  payment_method?: string;
  movement_type?:  string;
  created_by?:     string;
  hour_from?:      number;
  hour_to?:        number;
  // S32 — order_list filter axes
  start?:          string;
  end?:            string;
  status?:         string;
  order_type?:     string;
  customer_id?:    string;
  served_by?:      string;
  total_min?:      number;
  total_max?:      number;
  customer_type?:  'retail' | 'b2b';
  refund_status?:  'none' | 'partial' | 'full';
  hour?:           number;
  has_modifiers?:  boolean;
  // S3-21 — filtre table de la liste des commandes (égalité stricte serveur).
  table_number?:   string;
  // S3-22 — filtre fournisseur de Purchase Items.
  supplier_id?:    string;
  [key: string]:   string | number | boolean | undefined;
}

const DETAIL_ROUTES: Partial<Record<DrilldownEntity, string>> = {
  product:        '/backoffice/products/',
  user:           '/backoffice/users/',
  supplier:       '/backoffice/suppliers/',
  expense:        '/backoffice/expenses/',
  purchase_order: '/backoffice/purchasing/purchase-orders/',
  customer:       '/backoffice/customers/',
  order:          '/backoffice/orders/',
  recipe:         '/backoffice/inventory/recipes/',
  // Lot F2 — pièces d'écriture : commande B2B (orders.id) et immobilisation.
  b2b_order:      '/backoffice/b2b/orders/',
  fixed_asset:    `${FINANCE_ROUTES.fixedAssets}/`,
};

const LIST_FILTERED: Partial<Record<DrilldownEntity, (id: string) => string>> = {
  category: (id) => `/backoffice/products?category_id=${encodeURIComponent(id)}`,
  // Lot F4-03 : un seul nom de paramètre de compte, `account`, dans le grand
  // livre comme dans le journal (l'ancien `account_id` reste lu par le grand livre).
  account: (id) =>
    `${FINANCE_ROUTES.generalLedger}?account=${encodeURIComponent(id)}`,
  journal_entry: (id) =>
    `${FINANCE_ROUTES.journal}?entry=${encodeURIComponent(id)}`,
};

// S32 — filter-only entities: URL built from filter alone, id ignored.
// S59 — b2b_invoices / cash_treasury added for the JE-source drilldown (Task 6a):
// these reference_types don't point at a single-record detail page, they point
// at a filtered list/tab, so id is unused just like order_list.
const LIST_FILTER_ONLY: Partial<Record<DrilldownEntity, string>> = {
  order_list:    '/backoffice/orders',
  b2b_invoices:  '/backoffice/b2b/payments?tab=invoices',
  cash_treasury: FINANCE_ROUTES.cash,
  sales_by_product: '/backoffice/reports/sales-by-product',
  purchase_items:   '/backoffice/reports/purchase-items',
  journal:          FINANCE_ROUTES.journal,
  // Lot F4-01 : le compte de résultat a déménagé dans le domaine Finance.
  profit_loss:      FINANCE_ROUTES.profitLoss,
};

function appendFilter(base: string, filter?: DrilldownFilter): string {
  if (!filter) return base;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) {
    if (v === undefined || v === null || v === '') continue;
    params.set(k, String(v));
  }
  const qs = params.toString();
  if (!qs) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}${qs}`;
}

export function buildDrilldownUrl(
  entity: DrilldownEntity,
  id: string,
  filter?: DrilldownFilter,
): string | null {
  // Filter-only entities: id is unused, URL comes from base + filter.
  const filterOnly = LIST_FILTER_ONLY[entity];
  if (filterOnly) {
    return appendFilter(filterOnly, filter);
  }
  // All other entities require a non-empty id.
  if (!id) return null;
  const detailPrefix = DETAIL_ROUTES[entity];
  if (detailPrefix) {
    return appendFilter(`${detailPrefix}${encodeURIComponent(id)}`, filter);
  }
  const listFn = LIST_FILTERED[entity];
  if (listFn) {
    return appendFilter(listFn(id), filter);
  }
  return null;
}
