// packages/domain/src/products/sellability.ts
//
// Session 43 (P1-1) — POS sellability rule.
//
// ADR-058 (spécification 058x, section 9) — un produit de vitrine est TOUJOURS
// vendable : la vente d'un produit frais n'est plus bloquée par le compteur de
// vitrine (décision 3), et la caisse ne lit plus cette quantité. Aucun repli sur
// le stock général pour lui : ce repli lisait un compteur qui ne le concerne pas.
//
// Hors vitrine :
// - le verdict serveur (`is_sellable`, famille `get_operational_products`) prime
//   quand il est connu ;
// - sinon (anciens instantanés hors ligne) : `track_inventory = false` (boissons
//   à la minute) n'est jamais épuisé ; un produit suivi l'est quand son stock
//   général connu est nul. `undefined` track_inventory (lignes anciennes) se
//   comporte comme suivi, et un stock masqué (NULL) compte zéro.

export interface SellabilityInput {
  /** Produit de vitrine (`products.is_display_item`). */
  is_display_item?: boolean | null;
  /** Verdict du serveur, absent des anciens instantanés. */
  is_sellable?: boolean | null;
  track_inventory?: boolean | null;
  current_stock?: number | null;
}

export function isSellable(product: SellabilityInput): boolean {
  if (product.is_display_item === true) return true;
  if (typeof product.is_sellable === 'boolean') return product.is_sellable;
  if (product.track_inventory === false) return true;
  return (product.current_stock ?? 0) > 0;
}
