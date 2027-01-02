// packages/domain/src/payment/retryClassifier.ts
//
// Session 13 / Phase 4.A — Classify checkout / pay_existing_order errors into
// three buckets so the PaymentTerminal can pick the right UX:
//
// - `retryable`     : transient — show "Retry" button, preserve the same
//                     `idempotency_key` so the server returns the same row
//                     on replay (no double-charge).
// - `already_paid`  : the order was already finalized (idempotent replay or
//                     duplicate submission). Show a non-destructive banner;
//                     close the modal without retry.
// - `fatal`         : business validation failure (insufficient stock, fiscal
//                     period closed, invalid promotion). Show error; user
//                     must fix the cart, NOT retry with the same key.
//
// Pure TS — IO-free, unit-testable. Server `error` codes mirror the Postgres
// EXCEPTION codes raised by `complete_order_with_payment_v9` and
// `pay_existing_order_v6` ; see migration `20260517000015` body.

/**
 * Structured payload returned by Supabase RPC errors. The `details` field is
 * populated by `useCheckout` (`Object.assign(new Error(...), { details })`).
 */
export interface CheckoutErrorShape {
  /** The bare Postgres / EF error string, e.g. 'session_closed', 'already_paid'. */
  code?: string;
  /** Free-form server message; included in fatal `userMessage` as fallback. */
  message?: string;
}

export type RetryClassification =
  | { kind: 'retryable'; userMessage: string }
  | { kind: 'already_paid'; userMessage: string; orderNumber?: string }
  // `code` : le code serveur brut, pour que l'UI puisse attacher une action de
  // récupération à un cas précis (no_open_shift → CTA « Open a Shift »).
  | { kind: 'fatal'; userMessage: string; code?: string };

/**
 * Set of error codes the server returns for already-paid / replay conflicts.
 * Drawn from `complete_order_with_payment_v9` and `pay_existing_order_v6`
 * raise EXCEPTION sites:
 * - `already_paid`         : the order_id is already in `status='paid'`.
 * - `idempotent_replay`    : same `idempotency_key` already produced a row
 *                            (server returned the original; flag in JSON).
 * - `duplicate_payment`    : `(session_id, idempotency_key)` UNIQUE collision.
 */
const ALREADY_PAID_CODES = new Set<string>([
  'already_paid',
  'idempotent_replay',
  'duplicate_payment',
]);

/**
 * Errors the user can safely retry without changing the cart. Network blips,
 * stale sessions about to refresh, 5xx from the EF.
 */
const RETRYABLE_CODES = new Set<string>([
  'network_error',
  'fetch_failed',
  'timeout',
  'server_error',
  '5xx',
  'pgrst301', // PostgREST internal server error envelope (compared lowercase)
]);

/**
 * Classify a checkout error. Falls back to `fatal` when the code is unknown
 * (safer default — the user sees the message and can decide).
 *
 * @param err - The thrown error from `useCheckout.mutateAsync`. Expected to
 *              carry `.details.error` (set by the hook) OR `.details.code`.
 *              We probe both keys defensively.
 */
export function classifyCheckoutError(err: unknown): RetryClassification {
  const shape = extractErrorShape(err);
  const code = (shape.code ?? shape.message ?? '').toLowerCase();
  // Reprise manuelle du seul enregistrement ERP sur la tentative persistée.
  if (code === '40p01' || code === '40001') {
    return {
      kind: 'retryable',
      userMessage: 'Concurrent update. Retry the saved payment once. Do not charge again. If unsure, check the terminal and order with a manager.',
    };
  }
  const transport = err as { status?: number; name?: string } | null;
  // PostgREST peut envelopper un refus métier P0xxx dans un HTTP 500.
  const sql = (err as { details?: { code?: unknown } } | null)?.details?.code;
  const refused = typeof sql === 'string' && /^(P0|PT4|22|23|28|42)[A-Z0-9]{2,3}$/i.test(sql);
  if ((transport?.status !== undefined && !refused && (transport.status >= 500 || [0, 408, 429].includes(transport.status)))
    || transport?.name === 'AbortError' || transport?.name === 'TimeoutError') {
    return { kind: 'retryable', userMessage: 'Payment confirmation unknown. Do not charge again. Check the terminal and order first. Retry only the saved payment or ask a manager to reconcile it.' };
  }

  if (code && ALREADY_PAID_CODES.has(code)) {
    return {
      kind: 'already_paid',
      userMessage: 'This order was already finalized. No action needed.',
    };
  }

  if (code && RETRYABLE_CODES.has(code)) {
    return {
      kind: 'retryable',
      userMessage:
        'Payment confirmation unknown. Do not charge again. Check the terminal and order first. Tap Retry only for the saved payment using the same payment ID.',
    };
  }

  // Heuristic: a network error from `fetch` typically throws a TypeError with
  // message 'Failed to fetch' (Chromium) / 'NetworkError when attempting to
  // fetch resource' (Firefox). Treat that as retryable.
  const msg = (shape.message ?? '').toLowerCase();
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('network request failed')) {
    return {
      kind: 'retryable',
      userMessage:
        'Network unavailable. Tap Retry once the connection is back — the same payment ID will be reused.',
    };
  }

  return {
    kind: 'fatal',
    userMessage: friendlyFatalMessage(code, shape.message),
    ...(code ? { code } : {}),
  };
}

/**
 * Convert raw error envelopes from `useCheckout.mutateAsync` to a canonical
 * shape. The hook attaches `details` for RPC errors and `details.error` for
 * EF errors — we read both.
 */
function extractErrorShape(err: unknown): CheckoutErrorShape {
  if (!err || typeof err !== 'object') {
    return { message: typeof err === 'string' || typeof err === 'number' ? String(err) : '' };
  }
  const e = err as {
    message?: string;
    details?: { error?: string; code?: string; message?: string };
  };
  const code = e.details?.error ?? e.details?.code;
  const message = e.message ?? e.details?.message;
  const out: CheckoutErrorShape = {};
  if (code) out.code = code;
  if (message) out.message = message;
  return out;
}

/**
 * Map known fatal codes to friendly copy ; default to "unknown error" wrapper.
 */
function friendlyFatalMessage(code: string, message?: string): string {
  switch (code) {
    case 'no_open_shift':
      // Critique run 4 lot 2 — le code sortait brut (« Payment failed
      // (no_open_shift). ») au point d'engagement maximal.
      return 'No shift is open on this terminal. Open a shift before charging.';
    case 'session_closed':
      return 'Your shift is closed. Open a new shift before charging.';
    case 'fiscal_period_closed':
      return 'The current fiscal period is closed. Contact your accountant.';
    case 'fiscal_period_undefined':
      return 'No fiscal period is configured for this date. Contact your accountant.';
    case 'insufficient_stock':
      return 'One or more items are out of stock. Update the cart and try again.';
    case 'p0017': // pay_existing_order appelé en direct : SQLSTATE brut (useCheckout le traduit déjà).
    case 'delight_reserve_exhausted':
      // ADR-058 — la réserve Delight du jour ne couvre plus une viennoiserie du
      // combo (EF process-payment : 409). Aucune quantité dans le message.
      return 'A Delight pastry in this cart is sold out. Change the combo choice and try again.';
    case 'invalid_promotion':
    case 'promotion_not_applicable':
      return 'A promotion in this cart is no longer valid. Remove it and try again.';
    case 'invalid_loyalty_redemption':
      return 'Loyalty redemption is invalid (insufficient points or expired tier).';
    case 'account_locked':
      // S38 SEC-06 — the named manager hit 5 failed discount PINs.
      return 'Manager account locked for 15 minutes (too many wrong PINs).';
    case 'discount_requires_authorizer':
      // S43 P0-1 — v11 discount gate: discount sent without an authorizing
      // manager (p_discount_authorized_by) ; surfaced by the process-payment EF.
      return 'This discount needs a manager authorization. Re-apply the discount and enter the manager PIN.';
    case 'promo_amount_mismatch':
      // S44 P0-C(1) — v12 re-evaluates promotions server-side ; the client
      // amount no longer matches (promo changed / expired since the cart eval).
      return 'This promotion has changed — re-check the cart before charging.';
    case 'invalid_change':
      // S44 P0-C(4) — v12/v8 revalidate the change against cash_received.
      return 'Invalid change amount — restart the payment.';
    case 'combo_invalid_component':
      // S57 P2.1 — v17 validates each combo line against its groups/options.
      return 'A component of this combo is not valid. Reconfigure the combo and try again.';
    case 'combo_group_violation':
      // S57 P2.1 — v17 enforces the combo group min/max selection rules.
      return 'This combo does not meet its selection rules (required choices). Fix the combo and try again.';
    case 'promo_cap_exceeded':
      // S57 P2.1 — v17 hard-gates promotion usage caps atomically.
      return 'This promotion has reached its usage cap. Remove the promotion and try again.';
    case 'promo_gift_requires_configuration':
      return 'This gift requires choices that the promotion cannot provide. Choose a gift without required options.';
    case 'promo_gift_unavailable':
      return 'This promotional gift is unavailable. Update the promotion before charging.';
    case 'product_inactive':
      // ADR-011 déc. 2 — v19 refuse un produit désactivé au paiement, même
      // déjà présent au panier (refus strict, pas de tolérance).
      return 'A product in the cart has been deactivated. Remove it and try again.';
    case 'product_is_parent':
      // ADR-011 déc. 2 — v19 refuse un produit-groupe de variantes (jamais
      // vendable) ; le POS a servi un catalogue périmé.
      return 'This product is a variant group — pick a specific variant.';
    case 'credit_limit_exceeded':
      // S62 D4 — la famille attach_tab_customer garde l ardoise retail contre
      // customers.retail_credit_limit.
      return 'This customer has reached their tab credit limit. Settle part of the balance or choose another payment method.';
    case 'wrong_pin':
      // ADR-013 Lot 3 (D15/M5) — process-payment renvoie désormais le même
      // `wrong_pin` nu que void/refund/cancel (oracle PIN harmonisé).
      return 'Wrong manager PIN. Check the PIN and try again.';
    case 'missing_manager_pin':
      return 'This discount requires the manager PIN. Re-apply the discount and enter the PIN.';
    case 'p0015': // chemin ardoise : pay_existing_order appelé en direct,
                  // le PostgrestError expose le SQLSTATE brut (pas de mapping EF).
                  // NB : P0010 (loyalty) a le même gap — hors périmètre Lot 4 UI.
    case 'store_credit_requires_customer':
      // ADR-013 Lot 4 (D8) — v21/v16 refusent un tender store_credit sans
      // client rattaché (P0015).
      return 'Store-credit payment requires a customer attached to the sale. Attach the customer and try again.';
    case 'p0016': // idem — SQLSTATE brut sur le chemin ardoise.
    case 'insufficient_store_credit':
      // ADR-013 Lot 4 (D8) — solde d'avoir insuffisant, vérifié sous verrou
      // serveur (P0016).
      return 'Store-credit balance is too low for this amount. Reduce the store-credit share.';
    case 'internal_error':
      // ADR-013 Lot 3 (D15/M5) — les EF money-path ne renvoient plus le
      // message Postgres brut ; le détail vit dans les logs serveur.
      return 'Server error during payment. Try again; if it persists, contact support.';
    case '':
      return message ?? 'Payment failed for an unknown reason. Try again or contact support.';
    default:
      // Une phrase écrite par la caisse pour le caissier s'affiche telle quelle.
      if (message?.includes(' ') && code === message.toLowerCase()) return message;
      // Surface the raw code first so support / logs can correlate ; suffix
      // server message when present for human context.
      return message ? `Payment failed (${code}): ${message}` : `Payment failed (${code}).`;
  }
}
