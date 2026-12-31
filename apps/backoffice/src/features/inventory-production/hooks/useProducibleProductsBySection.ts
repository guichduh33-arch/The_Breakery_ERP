// apps/backoffice/src/features/inventory-production/hooks/useProducibleProductsBySection.ts
//
// Products that can be produced AT a given production station (section). Strict
// filter: a product appears only if it is linked to the section via
// product_sections AND is an active finished/semi-finished product AND has an
// active recipe. Each product carries its unit options (base unit first, then
// product_unit_alternatives) so the Production entry rows can offer a unit
// selector and convert the entered quantity to the base unit before submit.

import { useQuery } from '@tanstack/react-query';
import type { Database } from '@breakery/supabase';
import { supabase } from '@/lib/supabase.js';

// Valeur de l'enum Postgres `display_feed`, vérifiée par le typecheck.
const FED_BY_PRODUCTION: Database['public']['Enums']['display_feed'] = 'production';

export interface ProducibleUnitOption {
  code: string;
  /** Multiply a quantity in this unit by factor_to_base to get the base unit. */
  factor_to_base: number;
}

/** ADR-079 — produit de vitrine que la recette consomme (Croissant pour Croissant Almond). */
export interface FreshBase {
  id: string;
  name: string;
  unit: string;
  /** Pièces de base par unité produite ; NULL si l'unité de recette diffère : le serveur contrôle alors le plafond. */
  per_unit: number | null;
}

export interface ProducibleProduct {
  id: string;
  sku: string;
  name: string;
  /** Base (stock) unit — conversions and the RPC quantity are in this unit. */
  unit: string;
  product_type: string;
  current_stock: number | null;
  /** Base unit first, then any alternative units. */
  units: ProducibleUnitOption[];
  /** Présent si la recette a UN produit de vitrine alimenté par la production. */
  fresh_base?: FreshBase | null;
}

export const producibleBySectionKey = (sectionId: string) =>
  ['inventory-production', 'producible-by-section', sectionId] as const;

export function useProducibleProductsBySection(sectionId: string | null) {
  return useQuery<ProducibleProduct[]>({
    queryKey: producibleBySectionKey(sectionId ?? ''),
    enabled: sectionId !== null && sectionId !== '',
    staleTime: 60_000,
    queryFn: async (): Promise<ProducibleProduct[]> => {
      // 1. product ids linked to this station.
      const { data: links, error: linkErr } = await supabase
        .from('product_sections')
        .select('product_id')
        .eq('section_id', sectionId!);
      if (linkErr) throw linkErr;
      const linkedIds = Array.from(new Set((links ?? []).map((l) => l.product_id)));
      if (linkedIds.length === 0) return [];

      // 2. producible products among them.
      const { data: prods, error: prodErr } = await supabase.from('products')
        .select('id,sku,name,unit,product_type').in('id', linkedIds)
        .in('product_type', ['finished', 'semi_finished']).eq('is_active', true)
        .is('deleted_at', null).order('name');
      if (prodErr) throw prodErr;
      const prodRows = prods ?? [];
      if (prodRows.length === 0) return [];
      const prodIds = prodRows.map((p) => p.id);

      // 3. active recipes → only products that can actually be produced.
      const { data: recs, error: recErr } = await supabase
        .from('recipes')
        .select('product_id, quantity, unit, material:products!recipes_material_id_fkey(id, name, unit, is_display_item, display_feed, deleted_at)')
        .in('product_id', prodIds)
        .eq('is_active', true)
        .is('deleted_at', null);
      if (recErr) throw recErr;
      const withRecipe = new Set((recs ?? []).map((r) => r.product_id));
      const freshBases = new Map<string, FreshBase[]>();
      for (const r of recs ?? []) {
        const m = r.material;
        if (!m || !m.is_display_item || m.display_feed !== FED_BY_PRODUCTION || m.deleted_at !== null) continue;
        const list = freshBases.get(r.product_id) ?? [];
        list.push({ id: m.id, name: m.name, unit: m.unit, per_unit: r.unit === m.unit ? Number(r.quantity) : null });
        freshBases.set(r.product_id, list);
      }

      // 4. alternative units (base unit is added first, below).
      const { data: alts, error: altErr } = await supabase
        .from('product_unit_alternatives')
        .select('product_id, code, factor_to_base, display_order')
        .in('product_id', prodIds)
        .is('deleted_at', null)
        .order('display_order');
      if (altErr) throw altErr;
      const altsByProduct = new Map<string, ProducibleUnitOption[]>();
      for (const a of alts ?? []) {
        const pid = a.product_id;
        const list = altsByProduct.get(pid) ?? [];
        list.push({ code: a.code, factor_to_base: Number(a.factor_to_base) });
        altsByProduct.set(pid, list);
      }

      return prodRows
        .filter((p) => withRecipe.has(p.id))
        .map((p): ProducibleProduct => {
          const base: ProducibleUnitOption = { code: p.unit, factor_to_base: 1 };
          const bases = freshBases.get(p.id) ?? [];
          const extra = (altsByProduct.get(p.id) ?? []).filter((u) => u.code !== p.unit);
          return {
            id: p.id,
            sku: p.sku,
            name: p.name,
            unit: p.unit,
            product_type: p.product_type,
            current_stock: null,
            units: [base, ...extra],
            fresh_base: bases.length === 1 ? bases[0] ?? null : null,
          };
        });
    },
  });
}
