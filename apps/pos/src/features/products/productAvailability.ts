// apps/pos/src/features/products/productAvailability.ts
//
// Disponibilité d'une tuile produit, partagée par la grille caisse et la grille
// tablette.
//
// ADR-058 (spécification 058x, sections 5 et 9) :
// - un produit de vitrine est toujours vendable (domaine `isSellable`), même
//   lu dans un ancien instantané hors ligne qui le disait épuisé ;
// - le combo Delight n'est proposé qu'en ligne : sa disponibilité dépend de la
//   réserve du jour, lue au serveur ; hors ligne, la caisse ne le propose pas
//   (le rejeu l'accepterait avec une trace de manque, cas à garder rare).
import { isSellable, type Product } from '@breakery/domain';

export type UnavailableLabel = 'Sold out' | 'Online only';

export function productUnavailableLabel(product: Product, cloudOnline: boolean): UnavailableLabel | null {
  if (product.is_delight_combo === true && !cloudOnline) return 'Online only';
  // La grille ne lit que le verdict serveur (`is_sellable`, toujours fourni par
  // le catalogue et exigé dans l'instantané hors ligne) ; son absence ne vaut
  // pas refus, comme avant ADR-058. Le domaine ajoute la règle vitrine.
  return isSellable({ is_display_item: product.is_display_item ?? null, is_sellable: product.is_sellable ?? true })
    ? null : 'Sold out';
}

/** Repère « stock bas » : stock général connu, jamais pour un produit de vitrine. */
export function lowStockText(product: Product): string | null {
  if (product.is_display_item === true) return null;
  return product.current_stock !== null && product.current_stock > 0 && product.current_stock <= 3
    ? `Low stock · ${product.current_stock} left`
    : null;
}
