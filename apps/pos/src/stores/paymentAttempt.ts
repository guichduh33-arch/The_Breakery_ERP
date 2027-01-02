import type { AppliedPromotion, Cart, Tender } from '@breakery/domain';
import type { PaymentSuccessState } from '@/features/payment/hooks/paymentSuccess';
import type { CustomerWithCategory } from './cartStore';

export interface CheckoutContext {
  idempotencyKey: string;
  appendUuid: string;
  sessionId: string;
  userId: string;
  pickedUpOrderId: string | null;
  orderOrigin: 'pos' | 'tablet' | null;
  lockedItemIds: string[];
  printedItemIds: string[];
  appliedPromotions: AppliedPromotion[];
  appendDiscountAuthId?: string;
  paymentDiscountAuthId?: string;
  /** Émission des jetons ci-dessus (ms) : ils expirent après 60 s. */
  appendDiscountAuthIdAt?: number;
  paymentDiscountAuthIdAt?: number;
  sourceCode?: string | null;
  offlineOrder?: { clientUuid: string; localNumber: string } | null;
  outstanding?: boolean;
}

export interface PaymentAttempt {
  version: 1;
  reconciliationRequired?: boolean;
  result?: PaymentSuccessState;
  successEffectsStarted?: boolean;
  stationPrinting?: 'prepared';
  state: 'pending' | 'unknown' | 'confirmed' | 'refused';
  cart: Cart;
  tenders: Tender[];
  context: CheckoutContext;
  customer: CustomerWithCategory | null;
  offline: boolean;
  taxRate: number;
  taxInclusive: boolean;
}

const KEY = 'breakery.payment-attempt.v1';

/** L'écriture précède l'appel réseau ; un stockage plein interdit le départ. */
export function savePaymentAttempt(attempt: PaymentAttempt | null): void {
  if (attempt) localStorage.setItem(KEY, JSON.stringify(attempt));
  else localStorage.removeItem(KEY);
}

/** Met de côté un enregistrement illisible, sans le détruire, et libère la caisse. */
export function archiveUnreadableAttempt(): void {
  const raw = localStorage.getItem(KEY);
  if (raw) localStorage.setItem(`${KEY}.unreadable`, raw);
  localStorage.removeItem(KEY);
}

export function readPaymentAttempt(): PaymentAttempt | null {
  const raw = localStorage.getItem(KEY);
  if (!raw) return null;
  const value = JSON.parse(raw) as PaymentAttempt;
  if (value.version !== 1 || !value.context?.idempotencyKey || typeof value.offline !== 'boolean'
    || (!value.offline && !value.result && (
      ![value.context.idempotencyKey, value.context.appendUuid, value.context.sessionId, value.context.userId]
        .every((id) => typeof id === 'string' && id.trim().length > 0)
      || (value.context.pickedUpOrderId !== null && (typeof value.context.pickedUpOrderId !== 'string'
        || !value.context.pickedUpOrderId.trim()))
      || !Array.isArray(value.context.printedItemIds)
      || !Array.isArray(value.context.lockedItemIds) || !Array.isArray(value.context.appliedPromotions)
      || !Array.isArray(value.tenders) || (!value.context.outstanding && !value.tenders.length)
      || value.tenders.some((t) => !t?.method || !Number.isFinite(t.amount) || t.amount <= 0)))
    || !Array.isArray(value.cart?.items)
    || !Array.isArray(value.tenders)) throw new Error('Unrecognized saved payment — contact a manager');
  // Après redémarrage, un appel en vol a un résultat inconnu, jamais un échec certain.
  return { ...value, state: value.state === 'pending' ? 'unknown' : value.state };
}
