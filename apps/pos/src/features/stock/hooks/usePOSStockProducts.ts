// apps/pos/src/features/stock/hooks/usePOSStockProducts.ts
//
// Session 14 — Phase 2.D — Fetches all active products for the POS-side
// "Cafe Stock" view (refs 70-72), grouped by category.
//
// POS display-stock isolation: this view now reflects the *vitrine* counter.
// Only products flagged `is_display_item` are listed, and the stock number is
// the one-to-one `display_stock.quantity` (NOT the BO `products.current_stock`).
//
// Pure read — for mutations see usePOSReceiveStock / closure hooks.
//
// ADR-058 (spécification 058x, section 9) — la quantité de vitrine n'est
// rendue qu'à qui peut voir le stock (NULL sinon) ; la caisse ne l'affiche plus
// sur cet écran. Elle reste portée pour l'ajustement, réservé au propriétaire.
// Les réglages ADR-058 du produit (alimentation, place au comptage, règle de
// fin de journée) pilotent les gestes et l'écran de comptage.

import { useQuery } from '@tanstack/react-query';
import type { Database } from '@breakery/supabase';
import { getOperationalProducts } from '@/lib/operationalProducts';

type Enums = Database['public']['Enums'];

export interface POSStockProductRow {
  id: string;
  sku: string;
  name: string;
  unit: string;
  image_url: string | null;
  display_stock: number | null;
  is_sellable?: boolean;
  /** ADR-058 — `production` : la mise en vitrine est refusée (display_fed_by_production). */
  display_feed: Enums['display_feed'];
  display_count_mode: Enums['display_count_mode'];
  display_day_end_rule: Enums['display_day_end_rule'];
  min_stock_threshold: number;
  retail_price: number;
  category_id: string;
  category_name: string;
  category_slug: string;
}

export const POS_STOCK_PRODUCTS_KEY = ['pos-stock-products'];

export function usePOSStockProducts() {
  return useQuery<POSStockProductRow[]>({
    queryKey: POS_STOCK_PRODUCTS_KEY,
    queryFn: async () => {
      const rows = (await getOperationalProducts()).filter((p) => p.is_active && p.is_display_item).sort((a,b) => a.name.localeCompare(b.name));
      return rows.map((r) => {
        const ds = r.display_stock;
        const qty = ds?.quantity;
        return {
          id: r.id,
          sku: r.sku,
          name: r.name,
          unit: r.unit,
          image_url: r.image_url,
          display_stock: qty ?? null,
          is_sellable: r.is_sellable,
          display_feed: r.display_feed,
          display_count_mode: r.display_count_mode,
          display_day_end_rule: r.display_day_end_rule,
          min_stock_threshold: Number(r.min_stock_threshold),
          retail_price: Number(r.retail_price),
          category_id: r.category_id ?? '',
          category_name: r.categories?.name ?? 'Uncategorized',
          category_slug: r.categories?.slug ?? 'uncategorized',
        };
      });
    },
    staleTime: 15_000,
  });
}
