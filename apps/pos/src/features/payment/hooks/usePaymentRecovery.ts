// Sortie d'un encaissement au résultat inconnu. Un manager s'identifie, le
// serveur dit ce qu'il a enregistré, et la caisse reprend sur ce fait. Le
// caissier ne peut pas le lire lui-même : les ventes payées du jour lui sont
// masquées, une lecture directe répondrait « rien » à tort.
import { useState } from 'react';
import type { VerifyResult } from '@breakery/ui';
import { supabase, supabaseUrl } from '@/lib/supabase';
import { getAccessToken } from '@/lib/accessToken';
import { resetCartAfterCheckout, useCartStore } from '@/stores/cartStore';
import { getPendingIntents, getQuarantinedIntents } from '@/features/lan/offlineOutbox';
import { usePaymentStore } from '@/stores/paymentStore';
import type { PaymentAttempt } from '@/stores/paymentAttempt';
import type { OrderSnapshot } from '@/stores/orderSnapshot';

const STATUSES = ['recorded', 'settled_otherwise', 'order_voided', 'not_recorded'] as const;

export interface RecoveryResult {
  /** queued : vente hors ligne en file sur cette caisse. */
  status: typeof STATUSES[number] | 'queued';
  order_id?: string;
  order_number?: string;
  total?: number;
  amount_paid?: number;
  order_snapshot?: OrderSnapshot;
}

export function usePaymentRecovery() {
  const [result, setResult] = useState<RecoveryResult | null>(null);

  async function verify(pin: string): Promise<VerifyResult> {
    const attempt = usePaymentStore.getState().attempt;
    const response = await fetch(`${supabaseUrl}/functions/v1/verify-manager-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getAccessToken()}`, 'x-manager-pin': pin },
      body: JSON.stringify({ mint_scope: 'payment_recovery' }),
    });
    const body = await response.json().catch(() => ({})) as { verified_user_id?: string; authorization_id?: string; error?: string };
    if (response.status === 429) return { ok: false, error: 'account_locked' };
    if (response.status === 403) return { ok: false, error: 'permission_missing' };
    if (body.error === 'wrong_pin' || body.error === 'invalid_pin_format') return { ok: false, error: 'wrong_pin' };
    if (!response.ok || !body.authorization_id) return { ok: false, error: 'unknown' };
    // Une vente hors ligne encore en file est à l'abri : elle se synchronisera
    // seule. La déclarer « non enregistrée » la ferait encaisser deux fois.
    if (attempt?.offline && await isQueued(attempt.context.idempotencyKey)) {
      setResult({ status: 'queued' });
      return { ok: true, userId: body.verified_user_id ?? '' };
    }
    const { data, error } = await supabase.rpc('reconcile_payment_attempt_v1', {
      p_authorization_id: body.authorization_id,
      ...(attempt ? { p_idempotency_key: attempt.context.idempotencyKey } : {}),
      // Hors ligne, cet envoi peut encore attendre en file : ne pas le condamner.
      ...(attempt && !attempt.offline ? { p_client_uuid: attempt.context.appendUuid } : {}),
      ...(attempt?.context.pickedUpOrderId ? { p_order_id: attempt.context.pickedUpOrderId } : {}),
    });
    const found = data as unknown as RecoveryResult | null;
    // Sans réponse claire, rien n'est libéré.
    if (error || !found || !(STATUSES as readonly string[]).includes(found.status)) return { ok: false, error: 'unknown' };
    setResult(found);
    return { ok: true, userId: body.verified_user_id ?? '' };
  }

  /** La vente est soldée ou annulée dans l'ERP : ce ticket est terminé. */
  function closeTicket(): void {
    usePaymentStore.getState().releaseAttempt();
    resetCartAfterCheckout();
  }

  /** Rien n'est enregistré : le panier revient, avec une nouvelle clé. */
  function payAgain(): void {
    const { attempt } = usePaymentStore.getState();
    usePaymentStore.getState().releaseAttempt();
    if (attempt) restoreTicket(attempt, result?.order_snapshot);
    usePaymentStore.getState().open();
  }

  return { result, verify, closeTicket, payAgain };
}

async function isQueued(intentId: string): Promise<boolean> {
  const [pending, setAside] = await Promise.all([getPendingIntents(), getQuarantinedIntents()]);
  return pending.some((i) => i.id === intentId) || setAside.some((q) => q.intent.id === intentId);
}

function restoreTicket(attempt: PaymentAttempt, snapshot: OrderSnapshot | undefined): void {
  if (useCartStore.getState().cart.items.length === 0) {
    useCartStore.setState({
      cart: attempt.cart, attachedCustomer: attempt.customer,
      offlineOrder: attempt.context.offlineOrder ?? null,
      pickedUpOrderId: attempt.context.pickedUpOrderId, orderOrigin: attempt.context.orderOrigin,
      lockedItemIds: attempt.context.lockedItemIds, printedItemIds: attempt.context.printedItemIds,
    });
  }
  // Les lignes déjà reçues par le serveur ne doivent pas repartir une 2e fois.
  if (snapshot) useCartStore.getState().applyOrderSnapshot(snapshot);
}
