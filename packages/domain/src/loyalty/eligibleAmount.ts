// packages/domain/src/loyalty/eligibleAmount.ts
//
// ADR-064 décision 2 — PRÉVISION client du montant éligible aux points.
//
// Le chiffre qui compte est celui du serveur (_loyalty_eligible_amount_v1,
// appelé par les fonctions de paiement) : cette fonction ne sert qu'à afficher
// en caisse « points à gagner » et « montant manquant pour le point suivant ».
// Elle reproduit la règle serveur autant que le panier la connaît :
//   * rien ne compte si le ticket porte une remise panier, ou une promotion
//     appliquée (montant > 0) qui ne désigne pas de lignes — portée panier,
//     seuil, cadeau, ou promotion absente du catalogue fourni ;
//   * une ligne ne compte pas si elle est annulée, cadeau promo, rattachée à
//     une promotion, remisée, combo Morning Delight, vendue sous le prix retail
//     par une grille client (hors combo), ou visée par une promotion de portée
//     produit/catégorie, bogo (produits déclencheurs/récompensés) ou bundle ;
//   * le bon utilisé est retiré, plancher 0, puis la même mise en forme
//     fiscale que le total du ticket (taxe ajoutée en mode hors taxe).
// Écarts connus : un produit absent de `productOf` (variante non chargée,
// produit retiré) n'est testé ni pour Delight, ni pour le prix client, ni pour
// la portée catégorie ; sans catalogue de promotions, la portée se déduit du
// type de l'application (bogo/bundle, ou ligne ciblée = lignes, sinon ticket).

import type { Cart, CartItem, ProductType } from '../types/index.js';
import type { AppliedPromotion, Promotion } from '../promotions/types.js';
import { lineTotalOf } from '../cart/lineTotal.js';
import { calculateDiscountAmount } from '../discounts/calculateDiscountAmount.js';
import { splitPb1 } from '../orders/taxRate.js';

export interface LoyaltyEligibleProduct {
  retail_price: number;
  category_id?: string | null;
  product_type?: ProductType;
  is_delight_combo?: boolean;
}

export type LoyaltyPromotionScope = Pick<
  Promotion,
  'id' | 'type' | 'scope' | 'scope_product_ids' | 'scope_category_ids'
  | 'bogo_trigger_product_ids' | 'bogo_reward_product_ids' | 'bundle_product_ids'
>;

export interface LoyaltyEligibleInput {
  cart: Cart;
  appliedPromotions?: readonly AppliedPromotion[];
  /** Catalogue des promotions actives (portée). Absent : portée déduite de l'application. */
  promotions?: readonly LoyaltyPromotionScope[];
  /** Produit du catalogue d'une ligne (prix retail, catégorie, Delight). */
  productOf?: (productId: string) => LoyaltyEligibleProduct | undefined;
  /** Valeur du bon utilisé sur ce ticket (IDR). */
  redemptionAmount?: number;
  taxRate: number;
  taxInclusive?: boolean;
}

type LineTarget = (item: CartItem, product: LoyaltyEligibleProduct | undefined) => boolean;

const has = (ids: readonly string[] | null | undefined, id: string | null | undefined): boolean =>
  typeof id === 'string' && id !== '' && (ids ?? []).includes(id);

/** Lignes visées par une promotion, ou `null` si elle porte sur le ticket entier. */
function promotionTarget(ap: AppliedPromotion, catalogue: LoyaltyEligibleInput['promotions']): LineTarget | null {
  if (catalogue) {
    const pr = catalogue.find((p) => p.id === ap.promotion_id);
    if (!pr) return null;
    if ((pr.type === 'percentage' || pr.type === 'fixed_amount') && pr.scope === 'product') {
      return (item) => has(pr.scope_product_ids, item.product_id);
    }
    if ((pr.type === 'percentage' || pr.type === 'fixed_amount') && pr.scope === 'category') {
      return (_item, product) => has(pr.scope_category_ids, product?.category_id);
    }
    if (pr.type === 'bogo') {
      return (item) => has(pr.bogo_trigger_product_ids, item.product_id) || has(pr.bogo_reward_product_ids, item.product_id);
    }
    if (pr.type === 'bundle') return (item) => has(pr.bundle_product_ids, item.product_id);
    return null;
  }
  if (ap.scope_line_id) return (item) => item.id === ap.scope_line_id;
  // Sans catalogue, un bogo/bundle désigne des lignes qu'on ne sait pas nommer :
  // on retient prudemment toutes les lignes (la prévision ne promet pas trop).
  if (ap.type === 'bogo' || ap.type === 'bundle') return () => true;
  return null;
}

/** Prévision du montant éligible, sur la même base fiscale que le total du ticket. */
export function previewLoyaltyEligibleAmount(input: LoyaltyEligibleInput): number {
  const { cart } = input;
  if (cart.cartDiscount && (cart.cartDiscount.amount > 0 || cart.cartDiscount.value > 0)) return 0;

  const targets: LineTarget[] = [];
  for (const ap of input.appliedPromotions ?? []) {
    if (!(ap.amount > 0)) continue;
    const target = promotionTarget(ap, input.promotions);
    if (!target) return 0;
    targets.push(target);
  }

  let lines = 0;
  for (const item of cart.items) {
    if (item.is_cancelled || item.is_promo_gift || item.promotion_id) continue;
    const gross = lineTotalOf(item);
    if (item.discount && calculateDiscountAmount(item.discount, gross) > 0) continue;
    const product = input.productOf?.(item.product_id);
    if (product?.is_delight_combo) continue;
    const isCombo = (product?.product_type ?? item.product_type) === 'combo';
    if (product && !isCombo && item.unit_price < product.retail_price) continue;
    if (targets.some((t) => t(item, product))) continue;
    lines += gross;
  }

  const base = Math.max(lines - Math.max(input.redemptionAmount ?? 0, 0), 0);
  return splitPb1(base, input.taxRate, input.taxInclusive ?? true).total;
}
