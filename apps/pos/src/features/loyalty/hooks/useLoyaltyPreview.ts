// apps/pos/src/features/loyalty/hooks/useLoyaltyPreview.ts
//
// ADR-064 — prévision des points du ticket en cours, pour un client retail
// dont la catégorie ouvre le programme. Le montant éligible suit la règle
// serveur autant que le panier la connaît (previewLoyaltyEligibleAmount) :
// catalogue produits (prix retail, Delight, catégorie) et promotions actives
// (portée) viennent des caches déjà chargés par la caisse.
//
// Le chiffre qui compte est celui renvoyé par le paiement (points_earned) :
// cette prévision ne part jamais au serveur.

import { useMemo } from 'react';
import {
  amountToNextPoint,
  pointsFor,
  pointsToValue,
  previewLoyaltyEligibleAmount,
  type AppliedPromotion,
  type Cart,
  type LoyaltyConfig,
  type LoyaltyEligibleProduct,
} from '@breakery/domain';
import { useCartStore } from '@/stores/cartStore';
import type { CustomerWithCategory } from '@/stores/cartTypes';
import { useTaxConfig } from '@/features/settings/hooks/useTaxConfig';
import { useLoyaltyConfig } from '@/features/settings/hooks/useLoyaltyConfig';
import { useProducts } from '@/features/products/hooks/useProducts';
import { usePromotions } from '@/features/promotions/hooks/usePromotions';

export interface LoyaltyPreview {
  /** Montant éligible prévu (même base que le total du ticket). */
  eligible: number;
  /** Points que le ticket devrait donner. */
  points: number;
  /** Montant éligible qui manque pour le point suivant. */
  toNext: number;
  config: LoyaltyConfig;
}

/** Le programme s'applique-t-il au client rattaché ? (retail + catégorie ouverte) */
export function earnsLoyalty(customer: CustomerWithCategory | null | undefined): boolean {
  return customer?.customer_type === 'retail' && (customer.category?.loyalty_enabled ?? true);
}

/** Panier à prévoir quand ce n'est pas celui du store (instantané du paiement). */
export interface LoyaltyPreviewSource {
  cart: Cart;
  attachedCustomer: CustomerWithCategory | null;
  appliedPromotions: AppliedPromotion[];
}

/** `null` quand aucun client du programme n'est rattaché. */
export function useLoyaltyPreview(source?: LoyaltyPreviewSource): LoyaltyPreview | null {
  const storeCart = useCartStore((s) => s.cart);
  const storeCustomer = useCartStore((s) => s.attachedCustomer);
  const storePromotions = useCartStore((s) => s.appliedPromotions);
  const cart = source?.cart ?? storeCart;
  const attachedCustomer = source ? source.attachedCustomer : storeCustomer;
  const appliedPromotions = source?.appliedPromotions ?? storePromotions;
  const { taxRate, taxInclusive } = useTaxConfig();
  const config = useLoyaltyConfig();
  const { data: products } = useProducts();
  const { data: promotions } = usePromotions();

  const productIndex = useMemo(() => {
    const index = new Map<string, LoyaltyEligibleProduct>();
    for (const p of products ?? []) index.set(p.id, p);
    return index;
  }, [products]);

  const enabled = earnsLoyalty(attachedCustomer);

  return useMemo(() => {
    if (!enabled) return null;
    const eligible = previewLoyaltyEligibleAmount({
      cart,
      appliedPromotions,
      ...(promotions ? { promotions } : {}),
      productOf: (id) => productIndex.get(id),
      redemptionAmount: pointsToValue(cart.loyaltyPointsToRedeem ?? 0, config),
      taxRate,
      taxInclusive,
    });
    return { eligible, points: pointsFor(eligible, config), toNext: amountToNextPoint(eligible, config), config };
  }, [enabled, cart, appliedPromotions, promotions, productIndex, config, taxRate, taxInclusive]);
}
