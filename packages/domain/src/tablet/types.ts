import type { CartItem } from '../types/cart.js';
import type { SelectedModifiers } from '../modifiers/types.js';

export type { CartItem };

/**
 * ADR-074 — extras ajoutés à un article DÉJÀ envoyé en cuisine (mode ajout).
 * `modifiers` ne porte que les options ajoutées, une entrée par unité ; le
 * serveur (`add_order_item_extras_v1`) relit leur prix et les fusionne dans
 * la ligne existante.
 */
export interface TabletExtraAdd {
  /** `order_items.id` de la ligne envoyée. Une seule entrée par ligne. */
  order_item_id: string;
  product_id: string;
  name: string;
  /** Quantité de la ligne : chaque extra s'applique à chaque article. */
  quantity: number;
  modifiers: SelectedModifiers;
}

export interface TabletCart {
  items: CartItem[];
  tableNumber: string | null;
  orderType: 'dine_in' | 'take_out';
  /**
   * Session 59 (17 D1.1) — order-level free-text note (allergy, "no gluten"...).
   * Optional so existing cart literals (tests, preview-only call-sites) don't
   * need to be touched; `buildSubmitPayload` treats a missing note as null.
   */
  notes?: string | null;
  /** ADR-074 — extras sur des articles déjà envoyés (mode ajout seulement). */
  extras?: TabletExtraAdd[];
}

export interface TabletOrderEntry {
  id: string;
  order_number: string;
  table_number: string | null;
  order_type: 'dine_in' | 'take_out';
  waiter_id: string;
  waiter_name: string;
  sent_to_kitchen_at: string;
  items_count: number;
  /** Lignes NON annulées. À 0, la commande a été vidée par le flux cancel-item
   *  (manager + perte, ADR-010) et n'attend plus qu'une clôture — elle ne doit
   *  surtout pas être encaissée. */
  active_items_count: number;
  items_total: number;
  /** Session 59 (17 D1.1) — order-level note surfaced on the pickup/inbox row. */
  notes: string | null;
}
