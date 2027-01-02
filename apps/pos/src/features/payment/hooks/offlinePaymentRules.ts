// ADR-015 — ce qu'un encaissement hors ligne n'accepte pas (voir dispatchOfflinePayment).
import type { PaymentAttempt } from '@/stores/paymentAttempt';

export function validateOfflinePayment(
  snapshot: PaymentAttempt,
  offlineGate: { offlineMode: boolean; paymentsAllowed: boolean },
): void {
  const tendersToShip = snapshot.tenders;
  if (offlineGate.offlineMode && !offlineGate.paymentsAllowed) {
    throw new Error('Offline payments are disabled — ask a manager to enable them in the Back Office');
  }
  if (tendersToShip.length < 1 || tendersToShip.length > 5) {
    throw new Error('Offline: 1 to 5 tenders per sale');
  }
  if (tendersToShip.some((t) => t.method === 'store_credit')) {
    throw new Error('Store credit unavailable offline — remove this tender');
  }
  if (snapshot.context.pickedUpOrderId !== null) {
    throw new Error('Cloud order — payment unavailable offline');
  }
  if (snapshot.context.appliedPromotions.length > 0 || snapshot.cart.cartDiscount !== undefined) {
    throw new Error('Promotions and order discounts unavailable offline — remove before checkout');
  }
  // Lot antifraude 1 (2026-12-05) : le rejeu hors ligne refuse toute remise,
  // de commande comme de ligne (pas de jeton PIN manager hors ligne).
  if (snapshot.cart.items.some((item) => !item.is_cancelled && item.discount)) {
    throw new Error('Line discounts unavailable offline — remove them before checkout');
  }
  if ((snapshot.cart.loyaltyPointsToRedeem ?? 0) > 0) {
    throw new Error('Points redemption unavailable offline');
  }
}
