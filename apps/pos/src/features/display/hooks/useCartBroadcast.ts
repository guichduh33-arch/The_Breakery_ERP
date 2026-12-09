import { displayChannel } from '../displaySource';
import { usePaymentStore } from '@/stores/paymentStore';
import { useEffect } from 'react';
import { useCartStore } from '@/stores/cartStore';
import { readLoyaltyConfig } from '@/features/settings/loyaltyConfigCache';
import { calculateTotals, DEFAULT_TAX_RATE } from '@breakery/domain';
export const CART_CHANNEL = 'breakery-cart';

/** S57 C-D4 — how long the customer display shows the "Merci" / change screen
 *  after a successful checkout before it reverts to the welcome idle state. */
export const PAYMENT_COMPLETE_DISPLAY_MS = 8_000;

/** Live cart mirror pushed on every cart mutation (the nominal broadcast). */
export interface CartUpdateMessage {
  type: 'cart_update';
  cart: { items: unknown[]; order_type: string };
  /** `tax_amount` is the PB1 share of the (post-promo) total at the server
   *  config — informational tax line on the display. `tax_inclusive` mirrors
   *  business_config (Lot 6b) so the display labels it correctly. */
  totals: { subtotal: number; total: number; tax_amount: number; item_count: number; tax_inclusive: boolean };
  customer: { name: string } | null;
}

/** S57 C-D4 — one-shot broadcast emitted at checkout success so the customer
 *  display can confirm the sale (and the change to collect on cash). */
export interface PaymentCompleteMessage {
  type: 'payment_complete';
  total: number;
  /** Change to hand back; null / 0 for non-cash tenders (masked on screen). */
  change: number | null;
  method: string;
  /** Server-authoritative PB1 share of `total` (receipt parity). */
  tax_amount: number;
  /** Global tax mode at checkout time — labels the display's tax line (Lot 6b). */
  tax_inclusive: boolean;
  /** Attached customer's name; null for anonymous sales. */
  customer_name: string | null;
  /** Loyalty points earned on this sale; null when no customer / no points. */
  points_earned: number | null;
  /** Post-sale loyalty balance; null when the RPC doesn't expose it. */
  loyalty_balance_after: number | null;
}

let paymentSnapshot: { message: PaymentCompleteMessage; expires: number } | null = null;

export type CartBroadcastMessage = CartUpdateMessage | PaymentCompleteMessage;

/** POS side: fire-and-forget a payment_complete snapshot to the customer
 *  display. Covers every tender path (fast-path AND split) because it is
 *  emitted from the shared SuccessModal that renders after any successful sale. */
export function broadcastPaymentComplete(
  payload: Omit<PaymentCompleteMessage, 'type'>,
): void {
  const bc = new BroadcastChannel(displayChannel());
  paymentSnapshot = { message: { type: 'payment_complete', ...payload }, expires: Date.now() + PAYMENT_COMPLETE_DISPLAY_MS };
  bc.postMessage(paymentSnapshot.message);
  bc.close();
}

/**
 * Mount on the POS side: mirrors the live cart to /display via BroadcastChannel.
 *
 * `taxRate` / `taxInclusive` come from `useTaxConfig()` — passed as parameters
 * (rather than read via useQuery here) so the hook stays mountable without a
 * QueryClient in tests. They feed the informational tax line and its label;
 * the split mirrors `_pb1_split_v1` on the amount actually due.
 */
export function useCartBroadcast(
  taxRate: number = DEFAULT_TAX_RATE,
  taxInclusive = true,
): void {
  useEffect(() => {
    const bc = new BroadcastChannel(displayChannel());
    const publish = (): void => {
      const state = useCartStore.getState();
      const attempt = usePaymentStore.getState().attempt;
      const cart = attempt && attempt.state !== 'refused' ? attempt.cart : state.cart;
      const attachedCustomer = attempt && attempt.state !== 'refused' ? attempt.customer : state.attachedCustomer;
      // ADR-013 D11 — la promo vit dans `cart.promotionTotal` (écrit par
      // setAppliedPromotions) : calculateTotals applique l'ordre canonique
      // items → promo → redemption → remise → taxe (split PB1 unique), miroir
      // de usePaymentFlowLogic, source of truth for what the customer owes.
      // ADR-064 — valeur du bon lue dans le cache des réglages fidélité.
      const baseTotals = calculateTotals(cart, taxRate, taxInclusive, readLoyaltyConfig());
      const { tax_amount, total } = baseTotals;
      const msg: CartBroadcastMessage = {
        type: 'cart_update',
        cart: { items: cart.items, order_type: cart.order_type },
        totals: {
          subtotal: baseTotals.subtotal,
          total,
          tax_amount,
          item_count: baseTotals.item_count,
          tax_inclusive: taxInclusive,
        },
        customer: attachedCustomer ? { name: attachedCustomer.name } : null,
      };
      bc.postMessage(msg);
    };
    bc.onmessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'request_state') {
        if (paymentSnapshot && paymentSnapshot.expires > Date.now()) bc.postMessage(paymentSnapshot.message);
        else publish();
      }
    };
    const heartbeat = setInterval(() => bc.postMessage({ type: 'presence' }), 2000);
    publish(); // initial snapshot
    const displayed = () => {
      const state = useCartStore.getState();
      const attempt = usePaymentStore.getState().attempt;
      return {
        cart: attempt && attempt.state !== 'refused' ? attempt.cart : state.cart,
        name: (attempt && attempt.state !== 'refused' ? attempt.customer : state.attachedCustomer)?.name ?? null,
      };
    };
    let last = displayed();
    let frame: number | null = null;
    const schedule = () => {
      const next = displayed();
      if (next.cart === last.cart && next.name === last.name) return;
      last = next;
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        publish();
      });
    };
    const unsub = useCartStore.subscribe(schedule);
    const unsubPayment = usePaymentStore.subscribe(schedule);
    return () => {
      unsub();
      unsubPayment();
      if (frame !== null) cancelAnimationFrame(frame);
      clearInterval(heartbeat);
      bc.close();
    };
  }, [taxRate, taxInclusive]);
}
