// Écriture du panier : remises, promotion et bon suivent les lignes dans la
// même mise à jour (voir normalizeCart dans le domaine).
import { normalizeCart } from '@breakery/domain';
import { readLoyaltyConfig } from '@/features/settings/loyaltyConfigCache';
import type { CartState } from './cartTypes';

type CartUpdate = Partial<CartState> | ((state: CartState) => Partial<CartState>);
type CartSetter = (update: CartUpdate) => void;

export function normalizingSetter(rawSet: CartSetter): CartSetter {
  return (update) => rawSet((state) => {
    const patch = typeof update === 'function' ? update(state) : update;
    return patch.cart && patch.cart !== state.cart
      ? { ...patch, cart: normalizeCart(patch.cart, readLoyaltyConfig()) }
      : patch;
  });
}

/** Un panier enregistré par une version antérieure peut déjà être incohérent. */
export function mergePersistedCart(persisted: unknown, current: CartState): CartState {
  const merged = { ...current, ...(persisted as Partial<CartState> | undefined) };
  return { ...merged, cart: normalizeCart(merged.cart, readLoyaltyConfig()) };
}
