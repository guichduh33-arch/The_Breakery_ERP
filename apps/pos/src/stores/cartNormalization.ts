// Écriture du panier : remises, promotion et bon suivent les lignes dans la
// même mise à jour (voir normalizeCart dans le domaine).
import { normalizeCart, type Cart, type CartItem, type Discount } from '@breakery/domain';
import { emitPosEvent } from '@/features/audit/emitPosEvent';
import { readLoyaltyConfig } from '@/features/settings/loyaltyConfigCache';
import type { CartState } from './cartTypes';

type CartUpdate = Partial<CartState> | ((state: CartState) => Partial<CartState>);
type CartSetter = (update: CartUpdate) => void;

export function normalizingSetter(rawSet: CartSetter): CartSetter {
  return (update) => rawSet((state) => {
    const patch = typeof update === 'function' ? update(state) : update;
    if (!patch.cart || patch.cart === state.cart) return patch;
    const cart = normalizeCart(patch.cart, readLoyaltyConfig());
    if (patch.cart.cartDiscount && !cart.cartDiscount) emitAutoDiscount('discount_removed', patch.cart.cartDiscount);
    return { ...patch, cart };
  });
}

/** Journal : une remise autorisée qui part ou revient avec les lignes laisse une trace. */
export function emitAutoDiscount(event: 'discount_applied' | 'discount_removed', d: Discount): void {
  emitPosEvent(event, {
    amount: d.amount,
    payload: { scope: 'order', automatic: true, type: d.type, value: d.value, discount_reason: d.reason, authorized_by: d.authorized_by ?? null },
  });
}

/**
 * Annule un retrait de ligne. La remise et le bon que CE retrait a fait tomber
 * reviennent ; ce que le caissier a retiré lui-même entre-temps ne revient pas.
 */
export function restoreLinePatch(s: CartState, item: CartItem, index: number, before?: Cart): Partial<CartState> {
  if (s.cart.items.some((i) => i.id === item.id)) return {}; // déjà revenue
  const items = [...s.cart.items];
  items.splice(Math.max(0, Math.min(index, items.length)), 0, item);
  let cart: Cart = { ...s.cart, items };
  if (before && before.customerId === s.cart.customerId) {
    const dropped = normalizeCart({
      ...s.cart,
      ...(before.cartDiscount ? { cartDiscount: before.cartDiscount } : {}),
      ...(before.loyaltyPointsToRedeem ? { loyaltyPointsToRedeem: before.loyaltyPointsToRedeem } : {}),
    }, readLoyaltyConfig());
    if (before.cartDiscount && !s.cart.cartDiscount && !dropped.cartDiscount) cart = { ...cart, cartDiscount: before.cartDiscount };
    if (before.loyaltyPointsToRedeem && dropped.loyaltyPointsToRedeem === s.cart.loyaltyPointsToRedeem) {
      cart = { ...cart, loyaltyPointsToRedeem: before.loyaltyPointsToRedeem };
    }
  }
  if (!item.is_promo_gift || !item.promotion_id) return { cart };
  // Annuler le retrait d'un cadeau rétablit aussi sa promotion : la
  // réévaluation remet la ligne que le serveur enregistrera.
  const dismissed = new Set(s.dismissedPromotionIds);
  dismissed.delete(item.promotion_id);
  return { cart, dismissedPromotionIds: dismissed };
}

/** Un panier enregistré par une version antérieure peut déjà être incohérent. */
export function mergePersistedCart(persisted: unknown, current: CartState): CartState {
  const merged = { ...current, ...(persisted as Partial<CartState> | undefined) };
  return { ...merged, cart: normalizeCart(merged.cart, readLoyaltyConfig()) };
}
