// apps/pos/src/features/payment/hooks/useCheckout.ts
import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Cart, PaymentInput, PaymentResult, PaymentResultLine } from '@breakery/domain';
import { buildOrderPayload } from '@breakery/domain';
import type { CheckoutContext } from '@/stores/paymentAttempt';
import type { OrderSnapshot } from '@/stores/orderSnapshot';
import { snapshotCart } from '@/stores/orderSnapshot';
import { mintDiscountAuthorization } from '@/features/discounts/mintDiscountAuthorization';
import type { Database, Json } from '@breakery/supabase';

type PayExistingOrderArgs = Database['public']['Functions']['pay_existing_order_v27']['Args'];

// Le type PostgREST ne garantit pas la forme du JSON reçu d'une passerelle.
// Garder le statut HTTP réel et ne jamais convertir un objet en texte.
function checkRpcConfirmation(status: number | undefined, error: unknown): void {
  const success = status !== undefined && status >= 200 && status < 300;
  if (!error && (success || status === undefined)) return;

  const payload = error && typeof error === 'object' ? error : {};
  const message = 'message' in payload && typeof payload.message === 'string' ? payload.message.trim() : '';
  const code = 'code' in payload && typeof payload.code === 'string' ? payload.code.trim() : '';
  // Un corps tronqué, vide ou incohérent ne démontre aucun refus métier.
  const serverCode = /^[A-Z0-9]{5}$|^PGRST[A-Z0-9]{3}$/.test(code);
  if (!message || !serverCode || (status !== undefined && (status < 400 || status === 408 || status === 429 || status > 500))) {
    const reason = status === undefined && message ? message : 'network_error';
    throw Object.assign(new Error(reason), { status, details: { error: 'network_error' } });
  }

  // ADR-058 — aligner le SQLSTATE de la RPC directe sur le libellé de process-payment.
  const gift = ['promo_gift_requires_configuration', 'promo_gift_unavailable']
    .find((prefix) => message.startsWith(`${prefix}:`));
  const business = code === 'P0017' ? 'delight_reserve_exhausted' : gift;
  throw Object.assign(new Error(message), { status, details: { code, error: business } });
}

/** Wire-format row sent as `p_promotions` to RPC v7 / v4 (§3.6). */
interface PromotionWirePayload {
  promotion_id: string;
  amount: number;
  description: string;
  scope_line_id?: string;
}
import { supabase, supabaseUrl } from '@/lib/supabase';
import { getAccessToken } from '@/lib/accessToken';
import { useShiftStore } from '@/stores/shiftStore';
import { getOrderSourceCode } from '@/stores/posSettingsStore';
import { usePaymentStore } from '@/stores/paymentStore';
import { clearManagerPin, getManagerPin } from '@/features/discounts/managerPinHolder';
import { assertTerminalPaymentAllowed } from '@/features/lan/terminalPaymentAccess';

interface CheckoutInput {
  context?: CheckoutContext;
  cart: Cart;
  /**
   * Single PaymentInput (legacy v7) OR an array of Tenders (session 10 split-pay).
   * Forwarded to buildOrderPayload which wires it as `payment` or `payments`.
   */
  payment: PaymentInput | PaymentInput[];
}

interface CheckoutResponse {
  order_id: string;
  order_number: string;
  total: number;
  tax_amount: number;
  change_given: number | null;
  // S51 — server-authoritative subtotal + per-line breakdown (money-path v15).
  subtotal?: number;
  lines?: PaymentResultLine[];
  order_snapshot?: OrderSnapshot;
  // S44 D4 — v12 returns the server-resolved loyalty figures.
  loyalty_points_earned?: number;
  loyalty_balance_after?: number;
  idempotent_replay?: boolean;
  error?: string;
}

export function useCheckout() {
  const currentSessionId = useShiftStore((s) => s.current?.id);
  const currentIdempotencyKey = usePaymentStore((s) => s.idempotencyKey);
  const queryClient = useQueryClient();

  // S43 P0-3 — append idempotency. This mutation has NO automatic retry
  // (React-Query mutation default `retry: 0`), but usePaymentFlowLogic's
  // handleRetry re-runs mutationFn on retryable failures: an inline
  // crypto.randomUUID() would mint a NEW p_client_uuid on every retry and
  // duplicate the appended lines server-side. We key the append uuid to the
  // payment attempt's idempotencyKey (regenerated on open/close/reset — same
  // lifecycle as the EF x-idempotency-key) so a retry of the SAME attempt
  // replays the SAME uuid → RPC flavor-2 idempotent replay.
  const appendUuidRef = useRef<{ attempt: string; uuid: string } | null>(null);

  return useMutation({
    retry: false,
    mutationFn: async (input: CheckoutInput): Promise<PaymentResult> => {
      assertTerminalPaymentAllowed();
      const sessionId = input.context?.sessionId ?? currentSessionId;
      const idempotencyKey = input.context?.idempotencyKey ?? currentIdempotencyKey;
      // Critique run 4 lot 2 — details.error porte le code jusqu'au
      // classifier ; sans lui, la bannière fatale affichait le code brut.
      if (!sessionId) {
        throw Object.assign(new Error('no_open_shift'), {
          details: { error: 'no_open_shift' },
        });
      }
      const { useCartStore } = await import('@/stores/cartStore');
      const liveCart = useCartStore.getState();
      const cartState = input.context ? { ...input.context, cart: input.cart } : liveCart;
      const { customerId, loyaltyPointsToRedeem, tableNumber, cartDiscount } = cartState.cart;
      let { pickedUpOrderId } = cartState;
      const { appliedPromotions } = cartState;
      const outstanding = input.context?.outstanding === true;
      if (outstanding && (!customerId || !Array.isArray(input.payment))) {
        throw new Error('Outstanding requires a customer and an array of payment tenders');
      }

      // S44 P0-C(2) — the loyalty multiplier is resolved server-side now
      // (complete_order_with_payment_v33 / pay_existing_order_v27). The client no
      // longer computes or forwards it.

      // Session 9 — both branches forward applied promotions to the server,
      // which re-validates eligibility and inserts promotion_applications.
      const promotionPayload: PromotionWirePayload[] = appliedPromotions.map((ap) => ({
        promotion_id: ap.promotion_id,
        amount: ap.amount,
        description: ap.description,
        ...(ap.scope_line_id ? { scope_line_id: ap.scope_line_id } : {}),
      }));

      if (pickedUpOrderId || outstanding) {
        // Toute commande reprise peut recevoir de nouvelles lignes locales.
        // Le paiement ne lit que les lignes persistées : envoyer les nouvelles
        // avant d'encaisser, sans renvoyer les identifiants serveur existants.
        //
        // Locked lines are excluded too: a line locked-but-unprinted was
        // already appended by a previous checkout attempt (markLocked on
        // append success below) — re-sending it would duplicate the DB line
        // even across payment attempts (close/reopen regenerates the
        // idempotencyKey → new p_client_uuid, so the uuid replay alone
        // cannot protect us there).
        const printedIds = cartState.printedItemIds;
        const unsynced = cartState.cart.items.filter(
          (i) => !i.is_cancelled && !i.is_promo_gift && !i.server_id
            && !printedIds.includes(i.id)
            && !cartState.lockedItemIds.includes(i.id),
        );
        if (unsynced.length > 0) {
          if (appendUuidRef.current?.attempt !== idempotencyKey) {
            appendUuidRef.current = { attempt: idempotencyKey, uuid: input.context?.appendUuid ?? crypto.randomUUID() };
          }
          // S44 P0-C(3) — fire_counter_order gates any appended line discount
          // on an authorizing manager (sales.discount). Hoist the first
          // discounted line's authorizer so the gate sees the captured PIN holder.
          const appendAuthorizer = unsynced.find((i) => i.discount?.authorized_by)?.discount?.authorized_by;
          const authorizationId = unsynced.some((i) => i.discount) ? await savedDiscountAuthorization(input.context, 'appendDiscountAuthId') : undefined;
          const sourceCode = input.context?.sourceCode ?? getOrderSourceCode();
          const { data: appended, error: appendErr, status: appendStatus } = await withTimeout(supabase.rpc('fire_counter_order_v15', {
            p_client_uuid: appendUuidRef.current.uuid,
            p_session_id: sessionId,
            p_items: unsynced.map((i) => ({
              client_line_id: i.id,
              product_id: i.product_id,
              quantity: i.quantity,
              unit_price: i.unit_price,
              modifiers: i.modifiers,
              // S47 — combo lines persist their components so pay_existing_order_v27
              // deducts each component's stock at payment.
              ...(i.combo_components ? { combo_components: i.combo_components } : {}),
              ...(i.discount ? { discount_amount: i.discount.amount } : {}),
            })) as unknown as Json,
            ...(pickedUpOrderId ? { p_order_id: pickedUpOrderId } : {}),
            p_order_type: input.cart.order_type,
            ...(sourceCode ? { p_source_code: sourceCode } : {}),
            ...(tableNumber ? { p_table_number: tableNumber } : {}),
            ...(customerId ? { p_customer_id: customerId } : {}),
            ...(authorizationId ? { p_discount_auth_id: authorizationId } : {}),
            // ADR-022 déc. 3 — appel d'appoint du checkout : on pousse au serveur
            // les lignes saisies depuis le dernier fire, client devant la caisse.
            // Un refus de vendabilité arriverait ici TROP TARD : il ne protège
            // plus rien et produirait une commande impayable, précisément le mal
            // que la garde répare. Elle a déjà fait son travail à la saisie
            // (déc. 3.2). Seuls ce point et le rejeu hors-ligne posent ce drapeau.
            p_tolerate_unsellable: true,
            ...(appendAuthorizer ? { p_discount_authorized_by: appendAuthorizer } : {}),
          }));
          checkRpcConfirmation(appendStatus, appendErr);
          if (!appended || typeof appended !== 'object' || !('order_id' in appended)
            || typeof appended.order_id !== 'string' || !appended.order_id) {
            throw new Error('network_error');
          }
          if (pickedUpOrderId && appended.order_id !== pickedUpOrderId) throw new Error('checkout_order_conflict');

          // The DB now owns these lines: lock them so a reopen/retry/manual
          // fire can't re-append or edit them. NOT markPrinted — the post-pay
          // printOnly auto-fire computes from unprintedItems() and must still
          // print their prep tickets.
          useCartStore.getState().markLocked(unsynced.map((i) => i.id));
          if (appended && typeof appended === 'object' && 'items' in appended) {
            useCartStore.getState().applyOrderSnapshot(appended as unknown as OrderSnapshot);
          }
          pickedUpOrderId = appended.order_id;
        }
        if (!pickedUpOrderId) throw new Error('Order confirmation unavailable');

        // Session 11 — tablet pay_existing_order v5 supports multi-tender. We forward
        // either p_payment (single) or p_payments (array). Server raises if both are
        // supplied, so we choose exactly one based on the input shape.
        const isArray = Array.isArray(input.payment);
        const singlePayment = isArray ? null : (input.payment as PaymentInput);
        const arrayPayments = isArray ? (input.payment as PaymentInput[]) : null;

        // exactOptionalPropertyTypes is on — optional RPC args must be omitted,
        // not passed as `undefined`. Build the args object conditionally.
        const args: Record<string, unknown> = {
          p_order_id: pickedUpOrderId,
          p_loyalty_points_redeemed: loyaltyPointsToRedeem ?? 0,
          p_discount_amount: cartDiscount?.amount ?? 0,
          // S44 P0-C(2) — no p_loyalty_multiplier: v9 resolves it server-side.
        };
        if (singlePayment && !outstanding) args.p_payment = singlePayment;
        if (arrayPayments && !outstanding) args.p_payments = arrayPayments;
        if (customerId) args.p_customer_id = customerId;
        if (idempotencyKey) args.p_idempotency_key = idempotencyKey;
        if (cartDiscount?.type) args.p_discount_type = cartDiscount.type;
        if (cartDiscount?.value != null) args.p_discount_value = cartDiscount.value;
        if (cartDiscount?.reason) args.p_discount_reason = cartDiscount.reason;
        if (cartDiscount?.authorized_by) args.p_discount_authorized_by = cartDiscount.authorized_by;
        if (promotionPayload.length > 0) {
          args.p_promotions = promotionPayload;
        }

        // ADR-013 D9 — remise sur commande reprise : pay_existing_order_v27 exige
        // un nonce discount_authorizations à usage unique. Le RPC étant appelé en
        // DIRECT depuis le navigateur (contrairement à complete_order qui passe
        // par process-payment), le mint service-role ne peut se faire dans le RPC.
        // On le mint ICI via verify-manager-pin, piloté par le PIN manager déjà
        // porté jusqu'au checkout par managerPinHolder — même PIN, même vérif
        // qu'au panier. Sans nonce valide → la remise est refusée (E1 clos).
        const pickupHasDiscount = (cartDiscount?.amount ?? 0) > 0;
        if (pickupHasDiscount) {
          args.p_discount_auth_id = await savedDiscountAuthorization(input.context, 'paymentDiscountAuthId');
        }

        // S37 — v8 returns a jsonb envelope: the POS finally shows the REAL
        // pickup total instead of the hardcoded 0 (POS-01).
        const { error, data, status } = await withTimeout(outstanding
          ? supabase.rpc('defer_pos_order_v6', { ...args, p_order_id: pickedUpOrderId, p_customer_id: customerId!,
            p_session_id: sessionId, p_idempotency_key: idempotencyKey, p_payments: input.payment as unknown as Json })
          : supabase.rpc('pay_existing_order_v27', args as PayExistingOrderArgs));
        checkRpcConfirmation(status, error);
        const envelope = data as unknown as {
          outstanding_due?: number;
          amount_received?: number;
          amount_paid?: number;
          remaining_due?: number;
          order_id: string;
          order_number: string;
          subtotal: number;
          tax_amount: number;
          total: number;
          change_given: number | null;
          // S51 — present when the pickup RPC exposes the per-line breakdown;
          // omitted otherwise (le bump S51 concernait complete_order, pas pay_existing).
          lines?: PaymentResultLine[];
          order_snapshot?: OrderSnapshot;
          loyalty_points_earned?: number;
          idempotent_replay: boolean;
        };
        if (envelope?.order_id && envelope.order_id !== pickedUpOrderId) throw new Error('checkout_order_conflict');
        if (!envelope?.order_id || !envelope.order_number || !Number.isFinite(envelope.total) || !Number.isFinite(envelope.tax_amount)) {
          throw new Error('network_error');
        }
        if (outstanding && (![envelope.amount_received, envelope.amount_paid, envelope.remaining_due].every(Number.isFinite)
          || envelope.amount_received! < 0 || envelope.amount_paid! < envelope.amount_received! || envelope.remaining_due! <= 0
          || envelope.outstanding_due !== envelope.remaining_due
          || Math.abs(envelope.amount_paid! + envelope.remaining_due! - envelope.total) > 0.001)) {
          throw new Error('network_error');
        }
        clearManagerPin();
        return {
          ok: true,
          order_id: envelope.order_id ?? pickedUpOrderId,
          ...(envelope.outstanding_due !== undefined ? { outstanding_due: envelope.outstanding_due, amount_received: envelope.amount_received!, amount_paid: envelope.amount_paid!, remaining_due: envelope.remaining_due! } : {}),
          order_number: envelope.order_number ?? '',
          total: envelope.total ?? 0,
          tax_amount: envelope.tax_amount ?? 0,
          change_given: envelope.change_given ?? null,
          // S51 — forward the server breakdown so the receipt consumes it.
          ...(envelope.subtotal != null ? { subtotal: envelope.subtotal } : {}),
          ...(envelope.lines ? { lines: envelope.lines } : {}),
          ...paidItemsFromResponse(envelope, input.cart),
          // S44 D4 — v8 returns points_earned (no balance_after on the pickup path).
          ...(envelope.loyalty_points_earned != null ? { loyalty_points_earned: envelope.loyalty_points_earned } : {}),
        };
      }

      const accessToken = await getAccessToken();
      const cartWithLoyalty: typeof input.cart = {
        ...input.cart,
        items: input.cart.items.filter((item) => !item.is_promo_gift),
        ...(customerId ? { customerId } : {}),
        ...(loyaltyPointsToRedeem ? { loyaltyPointsToRedeem } : {}),
        ...(tableNumber ? { tableNumber } : {}),
        ...(cartDiscount ? { cartDiscount } : {}),
      };
      const payload = buildOrderPayload(
        sessionId,
        cartWithLoyalty,
        input.payment,
        idempotencyKey,
        appliedPromotions,
      );

      // S37 SEC-01 — when a discount was authorized, relay the manager PIN via
      // header (S25 pattern, never in the JSON body); RPC v11 re-validates it.
      const managerPin = getManagerPin();
      const hasDiscount = Boolean(cartDiscount) || input.cart.items.some((i) => i.discount);
      const sourceCode = input.context ? input.context.sourceCode : getOrderSourceCode();
      const body = await requestPayment(`${supabaseUrl}/functions/v1/process-payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          ...(hasDiscount && managerPin ? { 'x-manager-pin': managerPin } : {}),
        },
        // Numérotation par origine — champ additif du body EF ; omis si le
        // réglage terminal est invalide (défaut serveur 'P').
        body: JSON.stringify({
          ...payload,
          ...(sourceCode != null ? { source_code: sourceCode } : {}),
        }),
      });
      clearManagerPin();
      return {
        ok: true,
        order_id: body.order_id,
        order_number: body.order_number,
        total: body.total,
        tax_amount: body.tax_amount,
        change_given: body.change_given,
        // S51 — the money-path v15 envelope carries the canonical subtotal + the
        // per-line breakdown; thread them so the receipt/display consume server
        // values instead of recomputing client-side.
        ...(body.subtotal != null ? { subtotal: body.subtotal } : {}),
        ...(body.lines ? { lines: body.lines } : {}),
        ...paidItemsFromResponse(body, input.cart),
        // S44 D4 — v12 envelope carries the server-resolved loyalty figures.
        ...(body.loyalty_points_earned != null ? { loyalty_points_earned: body.loyalty_points_earned } : {}),
        ...(body.loyalty_balance_after != null ? { loyalty_balance_after: body.loyalty_balance_after } : {}),
      };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['outstanding-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['held-orders'] });
    },
  });
}

function paidItemsFromResponse(body: { order_id: string; order_snapshot?: OrderSnapshot }, cart: Cart): Pick<PaymentResult, 'paid_items'> {
  const snapshot = body.order_snapshot;
  if (!snapshot) {
    if (cart.items.some((item) => item.is_promo_gift && !item.server_id)) throw new Error('network_error');
    return {};
  }
  if (snapshot.order_id !== body.order_id || !Array.isArray(snapshot.items)
    || snapshot.items.some((item) => !item.id || !item.product_id || !Number.isFinite(item.quantity)
      || item.quantity <= 0 || !Number.isFinite(item.unit_price) || !Array.isArray(item.modifiers))) {
    throw new Error('network_error');
  }
  return { paid_items: snapshotCart(snapshot).items };
}

async function savedDiscountAuthorization(context: CheckoutContext | undefined, key: 'appendDiscountAuthId' | 'paymentDiscountAuthId'): Promise<string> {
  const saved = context?.[key] ?? (context ? usePaymentStore.getState().attempt?.context[key] : undefined);
  // Le jeton vit 60 s. Une reprise plus tardive en demande un neuf tant que le PIN
  // est en mémoire ; sinon l'ancien suffit si le premier envoi avait abouti.
  const issuedAt = usePaymentStore.getState().attempt?.context[`${key}At`] ?? 0;
  if (saved && (Date.now() - issuedAt < 45_000 || !getManagerPin())) return saved;
  const authorizationId = await mintDiscountAuthorization();
  if (context) usePaymentStore.getState().updateContext({ [key]: authorizationId, [`${key}At`]: Date.now() });
  return authorizationId;
}
/** Une RPC muette ne doit pas figer la caisse : au-delà, le résultat est inconnu. */
async function withTimeout<T>(call: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('network_error'), { details: { error: 'timeout' } })), 30_000);
  });
  try { return await Promise.race([call, expired]); } finally { clearTimeout(timer); }
}
/** Keep the timeout active through the response body; supports older tablet WebViews. */
async function requestPayment(url: string, options: RequestInit): Promise<CheckoutResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      const details = await response.json().catch(() => ({})) as CheckoutResponse;
      throw Object.assign(new Error(details.error ?? 'checkout_failed'), { details, status: response.status });
    }
    const body = await response.json().catch(() => { throw new Error('network_error'); }) as CheckoutResponse;
    if (!body?.order_id || !body.order_number || !Number.isFinite(body.total) || !Number.isFinite(body.tax_amount)) {
      throw new Error('network_error');
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}
