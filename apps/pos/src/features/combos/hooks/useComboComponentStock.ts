// apps/pos/src/features/combos/hooks/useComboComponentStock.ts
//
// Stock vendable des composants de combo, lu au même endroit que la grille
// (`get_operational_products_v3`, qui expose le compteur vitrine sans exiger le
// droit de lecture du stock).
//
// Seuls les articles de vitrine sont limités : pour eux, le serveur refuse
// TOUJOURS la vente au-delà du compteur `display_stock`, ligne absente comprise
// (famille `_record_sale_stock`). Les autres composants dépendent de réglages
// serveur (stock négatif autorisé ou non) : le client ne les bloque pas.
//
// Rafraîchi plus souvent que la définition du combo (5 min) : la vitrine se
// vide pendant le service. Hors ligne ou en erreur, la carte reste vide et rien
// n'est bloqué — le comportement d'avant.
import { useQuery } from '@tanstack/react-query';
import { getOperationalProducts, type OperationalProduct } from '@/lib/operationalProducts';
import { useSaleQueryEnabled } from '@/features/lan/hooks/useSaleQueryEnabled';

/** product_id → pièces vendables, pour les seuls articles de vitrine. */
export type ComponentStockMap = ReadonlyMap<string, number>;

export function componentStockMap(products: OperationalProduct[]): ComponentStockMap {
  const out = new Map<string, number>();
  for (const p of products) {
    if (!p.is_display_item) continue;
    out.set(p.id, Math.max(Math.floor(Number(p.display_stock?.quantity ?? 0)), 0));
  }
  return out;
}

/**
 * `null` tant que le stock n'est pas connu, ou quand la caisse est coupée du
 * cloud : un compteur mis en cache avant la coupure ne doit pas bloquer une vente.
 */
export function useComboComponentStock(open: boolean): {
  stock: ComponentStockMap | null;
  /** Première lecture en cours : la sélection par défaut l'attend. */
  pending: boolean;
} {
  const enabled = useSaleQueryEnabled(open);
  const { data, isPending, fetchStatus } = useQuery<ComponentStockMap>({
    queryKey: ['combo-component-stock'],
    staleTime: 15_000,
    enabled,
    // Une lecture ratée ne doit pas retenir le caissier : pas de nouvel essai,
    // et la requête n'attend pas que le navigateur se dise en ligne.
    retry: 0,
    networkMode: 'always',
    queryFn: async () => componentStockMap(await getOperationalProducts()),
  });
  return {
    stock: enabled ? (data ?? null) : null,
    pending: enabled && isPending && fetchStatus === 'fetching',
  };
}
