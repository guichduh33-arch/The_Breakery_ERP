// apps/pos/src/features/combos/hooks/useDelightAvailability.ts
//
// ADR-058 (spécification 058x, sections 5, 7 et 9) — disponibilité de la
// réserve Delight du jour, pour le seul combo Delight.
//
// `get_delight_reserve_availability_v1()` rend, pour le jour métier courant,
// chaque produit de règle `delight_reserve` avec un seul booléen `available`,
// sans quantité. Elle ignore les paniers en cours et les autres terminaux : un
// refus au paiement (`delight_reserve_exhausted`) reste possible.
//
// Remplace la carte de stock de vitrine des composants : la vitrine ne bloque
// plus la vente, et la caisse ne lit plus sa quantité. Les autres combos n'ont
// plus d'étiquette de stock.
//
// Hors ligne, rien n'est lu (`null`) : le combo Delight n'est pas proposé hors
// ligne (grille), et le configurateur le refuse aussi.
import { useQuery } from '@tanstack/react-query';
import type { ComboDefinition } from '@breakery/domain';
import { supabase } from '@/lib/supabase';
import { useSaleQueryEnabled } from '@/features/lan/hooks/useSaleQueryEnabled';

/** product_id → disponible ; seuls les produits de la réserve y figurent. */
export type DelightAvailabilityMap = ReadonlyMap<string, boolean>;

export function parseDelightAvailability(data: unknown): DelightAvailabilityMap {
  const products = typeof data === 'object' && data !== null && !Array.isArray(data)
    ? (data as { products?: unknown }).products : undefined;
  if (!Array.isArray(products)) throw new Error('Invalid Delight availability response');
  const out = new Map<string, boolean>();
  for (const row of products) {
    if (typeof row !== 'object' || row === null) throw new Error('Invalid Delight availability response');
    const { product_id: id, available } = row as { product_id?: unknown; available?: unknown };
    if (typeof id !== 'string' || typeof available !== 'boolean') throw new Error('Invalid Delight availability response');
    out.set(id, available);
  }
  return out;
}

/** Pose « Available » / « Sold out » sur les options de la réserve d'un combo Delight. */
export function withDelightAvailability(def: ComboDefinition, availability: DelightAvailabilityMap | null): ComboDefinition {
  if (def.is_delight_combo !== true || availability === null) return def;
  return {
    ...def,
    groups: def.groups.map((g) => ({
      ...g,
      options: g.options.map((o) => {
        const available = availability.get(o.component_product_id);
        return available === undefined ? o : { ...o, reserve_availability: available ? 'available' as const : 'sold_out' as const };
      }),
    })),
  };
}

export function useDelightAvailability(open: boolean): {
  availability: DelightAvailabilityMap | null;
  /** Première lecture en cours : la sélection par défaut l'attend. */
  pending: boolean;
  /** Lecture impossible (hors ligne ou erreur) : le combo Delight n'est pas vendable. */
  unavailable: boolean;
} {
  const enabled = useSaleQueryEnabled(open);
  const { data, isPending, isError, fetchStatus } = useQuery<DelightAvailabilityMap>({
    queryKey: ['delight-reserve-availability'],
    staleTime: 15_000,
    enabled,
    retry: 0,
    networkMode: 'always',
    queryFn: async () => {
      const { data: raw, error } = await supabase.rpc('get_delight_reserve_availability_v1');
      if (error) throw new Error(error.message);
      return parseDelightAvailability(raw);
    },
  });
  return {
    availability: enabled ? (data ?? null) : null,
    pending: enabled && isPending && fetchStatus === 'fetching',
    unavailable: !enabled || isError,
  };
}
