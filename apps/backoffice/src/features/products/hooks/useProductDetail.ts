// apps/backoffice/src/features/products/hooks/useProductDetail.ts
//
// Session 14 / Phase 4.B — Single product fetch for the detail page.

import { useQuery } from '@tanstack/react-query';
import { getOperationalProducts } from '@/lib/operationalProducts.js';
import type { ProductRow } from '../types.js';
import {
  isCountMode, isDayEndRule, isDisplayFeed, type ProductDisplaySettings,
} from '../displaySettings.js';

interface ProductRowDb {
  id:               string;
  sku:              string;
  name:             string;
  category_id:      string;
  retail_price:     number;
  wholesale_price:  number | null;
  cost_price:       number;
  product_type:     string;
  image_url:        string | null;
  current_stock:    number | null;
  min_stock_threshold: number;
  unit:             string;
  is_active:        boolean;
  is_favorite:      boolean;
  description:                string | null;
  visible_on_pos:             boolean;
  available_for_sale:         boolean;
  track_inventory:            boolean;
  deduct_stock:               boolean;
  is_semi_finished:           boolean;
  target_gross_margin_pct:    number | null;
  default_shelf_life_hours:   number | null;
  is_display_item:            boolean;
  // ADR-007 déc. 6 — flag données de test (exclu des rapports)
  is_test:                    boolean;
  // Session 27c — variant grouping
  parent_product_id:          string | null;
  variant_label:              string | null;
  variant_axis:               string | null;
  variant_sort_order:         number;
  // Spec B-1 Ph2 — per-product dispatch override
  dispatch_stations:          string[] | null;
  // ADR-058 — réglages de vitrine, lisibles par `authenticated` (migration
  // 20261207000019) et rendus par `to_jsonb(p)` de la lecture opérationnelle.
  display_day_end_rule?:      unknown;
  display_max_age_hours?:     unknown;
  display_feed?:              unknown;
  display_count_mode?:        unknown;
  categories:       { name: string; category_type: string | null } | { name: string; category_type: string | null }[] | null;
}

// Réglages absents ou hors enum (serveur plus ancien que ce bundle) : la fiche
// ne les montre pas plutôt que d'afficher une valeur inventée.
function displaySettingsOf(r: ProductRowDb): ProductDisplaySettings | undefined {
  if (!isDayEndRule(r.display_day_end_rule) || !isDisplayFeed(r.display_feed) || !isCountMode(r.display_count_mode)) {
    return undefined;
  }
  const raw = r.display_max_age_hours;
  let age: number | null = null;
  if (raw !== null) {
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw <= 0) return undefined;
    age = raw;
  }
  return {
    day_end_rule: r.display_day_end_rule,
    max_age_hours: age,
    feed: r.display_feed,
    count_mode: r.display_count_mode,
  };
}

export function useProductDetail(productId: string | null) {
  return useQuery<ProductRow | null>({
    queryKey: ['products', 'detail', productId ?? ''] as const,
    enabled: productId !== null && productId !== '',
    staleTime: 30_000,
    queryFn: async () => {
      if (productId === null || productId === '') return null;
      const data = (await getOperationalProducts()).find((p) => p.id === productId) ?? null;

      if (data === null) return null;
      const r = data as ProductRowDb;
      const category = Array.isArray(r.categories) ? r.categories[0] ?? null : r.categories;
      const categoryName = category?.name ?? null;
      const categoryType = category?.category_type ?? null;
      const displaySettings = displaySettingsOf(r);
      return {
        id:                  r.id,
        sku:                 r.sku,
        name:                r.name,
        category_id:         r.category_id,
        retail_price:        Number(r.retail_price),
        wholesale_price:     r.wholesale_price === null ? null : Number(r.wholesale_price),
        cost_price:          Number(r.cost_price),
        product_type:        (r.product_type === 'combo' ? 'combo' : 'finished'),
        image_url:           r.image_url,
        current_stock:       r.current_stock === null ? null : Number(r.current_stock),
        min_stock_threshold: Number(r.min_stock_threshold),
        unit:                r.unit,
        is_active:           r.is_active,
        is_favorite:         r.is_favorite,
        description:               r.description,
        visible_on_pos:            r.visible_on_pos,
        available_for_sale:        r.available_for_sale,
        track_inventory:           r.track_inventory,
        deduct_stock:              r.deduct_stock,
        is_semi_finished:          r.is_semi_finished,
        target_gross_margin_pct:   r.target_gross_margin_pct === null ? null : Number(r.target_gross_margin_pct),
        default_shelf_life_hours:  r.default_shelf_life_hours,
        is_display_item:           r.is_display_item ?? false,
        is_test:                   r.is_test ?? false,
        parent_product_id:         r.parent_product_id,
        variant_label:             r.variant_label,
        variant_axis:              r.variant_axis,
        variant_sort_order:        Number(r.variant_sort_order),
        dispatch_stations:         r.dispatch_stations ?? null,
        ...(displaySettings === undefined ? {} : { display_settings: displaySettings }),
        category_name:             categoryName,
        category_type:             categoryType,
      } satisfies ProductRow;
    },
  });
}
