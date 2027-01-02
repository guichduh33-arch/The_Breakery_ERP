// packages/domain/src/cart/normalizeCart.ts
//
// Un montant dérivé du panier (remise, promotion, bon fidélité) est calculé
// quand il est posé, puis le panier change. Sans remise à niveau :
//   - une remise en % gardait son ancien montant : l'écran facturait le % du
//     panier courant, le serveur déduisait le montant transmis, et refusait le
//     paiement (somme des règlements différente du total) ;
//   - retirer un article pouvait laisser une promotion ou un bon supérieur aux
//     articles restants : `calculateTotals` lève alors pendant le rendu.
// Cette fonction rétablit l'accord, dans l'ordre canonique d'ADR-013 D11 :
// articles → promotion → bon → remise panier.

import type { Cart, CartItem, CartTotals } from '../types/index.js';
import { calculateDiscountAmount } from '../discounts/calculateDiscountAmount.js';
import { DEFAULT_LOYALTY_CONFIG, type LoyaltyConfig } from '../loyalty/config.js';
import { maxRedeemableVouchers, pointsToValue, vouchersToPoints } from '../loyalty/redeemValue.js';
import { calculateTotals } from './calculateTotals.js';
import { lineTotalOf } from './lineTotal.js';

function normalizeLine(item: CartItem): CartItem {
  // Une ligne persistée porte le montant enregistré par le serveur.
  if (!item.discount || item.is_cancelled || item.server_id !== undefined) return item;
  const amount = calculateDiscountAmount(item.discount, lineTotalOf(item));
  return amount === item.discount.amount ? item : { ...item, discount: { ...item.discount, amount } };
}

/** Rend le même objet quand rien n'est à corriger (identité préservée). */
export function normalizeCart(cart: Cart, loyalty: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG): Cart {
  const normalized = cart.items.map(normalizeLine);
  const items = normalized.some((item, index) => item !== cart.items[index]) ? normalized : cart.items;
  const active = items.filter((item) => !item.is_cancelled);
  const itemsTotal = active.reduce(
    (sum, item) => sum + lineTotalOf(item)
      - (item.discount ? calculateDiscountAmount(item.discount, lineTotalOf(item)) : 0),
    0,
  );
  let next: Cart = items === cart.items ? cart : { ...cart, items };

  const promotion = Math.min(cart.promotionTotal ?? 0, itemsTotal);
  if (promotion !== (cart.promotionTotal ?? 0)) next = { ...next, promotionTotal: promotion };

  const postPromotion = itemsTotal - promotion;
  let points = cart.loyaltyPointsToRedeem ?? 0;
  if (points > 0 && pointsToValue(points, loyalty) > postPromotion) {
    points = vouchersToPoints(maxRedeemableVouchers(points, postPromotion, loyalty), loyalty);
    const { loyaltyPointsToRedeem: _points, ...rest } = next;
    next = points > 0 ? { ...rest, loyaltyPointsToRedeem: points } : rest;
  }

  if (next.cartDiscount) {
    if (active.length === 0) {
      // Plus rien à vendre : la remise ne doit pas passer au client suivant.
      const { cartDiscount: _discount, ...rest } = next;
      return rest;
    }
    const amount = calculateDiscountAmount(next.cartDiscount, postPromotion - pointsToValue(points, loyalty));
    if (amount !== next.cartDiscount.amount) {
      next = { ...next, cartDiscount: { ...next.cartDiscount, amount } };
    }
  }
  return next;
}

/** Totaux d'écran : jamais d'exception pendant un rendu, même sur un panier périmé. */
export function calculateCartTotals(
  cart: Cart,
  taxRate: number,
  taxInclusive = true,
  loyalty: LoyaltyConfig = DEFAULT_LOYALTY_CONFIG,
): CartTotals {
  return calculateTotals(normalizeCart(cart, loyalty), taxRate, taxInclusive, loyalty);
}
