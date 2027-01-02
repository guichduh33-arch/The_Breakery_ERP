// Que prouve un échec d'encaissement ? Un premier envoi refusé ne laisse rien.
// Une première réponse perdue laisse un doute qu'aucun refus suivant ne lève.
import type { RetryClassification } from '@breakery/domain';
import type { PaymentAttempt } from '@/stores/paymentAttempt';

/** refused : rien n'est enregistré. unknown : rejouer. reconcile : un manager vérifie. */
export type Settlement = 'refused' | 'unknown' | 'reconcile';

const CONFLICTS = ['checkout_order_conflict', 'idempotency_conflict'];
/** Échecs locaux ou d'authentification : la demande n'a pas atteint la clé. */
const BEFORE_LOOKUP = ['cloud_session_not_validated', 'no_auth_session', 'terminal_payment_forbidden'];

export function settlementOf(snapshot: PaymentAttempt, err: unknown, classified: RetryClassification): Settlement {
  const message = err instanceof Error ? err.message : '';
  if (CONFLICTS.includes(message)) return 'reconcile';
  if (classified.kind === 'retryable') return 'unknown';
  // Premier envoi refusé, ou commande déjà soldée : aucun doute antérieur.
  if (snapshot.state !== 'unknown' || classified.kind === 'already_paid') return 'refused';
  const shape = err as { status?: number; details?: { error?: string } } | null;
  if (shape?.status === 401 || BEFORE_LOOKUP.includes(message) || BEFORE_LOOKUP.includes(shape?.details?.error ?? '')) return 'unknown';
  if (snapshot.context.pickedUpOrderId || snapshot.context.outstanding) return 'reconcile';
  // Vente directe : un refus métier (409) dit que la clé était absente à cet
  // instant, pas que le premier envoi, peut-être encore en cours, n'aboutira pas.
  // Seule la vérification manager, qui condamne la clé, le garantit.
  return shape?.status === 409 ? 'reconcile' : 'unknown';
}

/** Un refus qui ne lève pas le doute reste affiché comme un règlement à reprendre. */
export function stillUnknown(classified: RetryClassification): RetryClassification {
  if (classified.kind === 'retryable') return classified;
  return { kind: 'retryable', userMessage: `The first attempt is still unconfirmed. Do not charge again. ${classified.userMessage}` };
}
