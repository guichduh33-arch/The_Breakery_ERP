// Sortie d'un encaissement au résultat inconnu. Un manager s'identifie, le
// serveur dit ce qu'il a enregistré, et la caisse reprend sur ce fait. Le
// caissier ne peut pas le lire lui-même : les ventes payées du jour lui sont
// masquées, une lecture directe répondrait « rien » à tort.
import { useState } from 'react';
import type { VerifyResult } from '@breakery/ui';
import { supabase, supabaseUrl } from '@/lib/supabase';
import { getAccessToken } from '@/lib/accessToken';
import { resetCartAfterCheckout, useCartStore } from '@/stores/cartStore';
import { withTimeout } from '@/lib/withTimeout';
import { getPendingIntents, getQuarantinedIntents } from '@/features/lan/offlineOutbox';
import { usePaymentStore } from '@/stores/paymentStore';
import type { PaymentAttempt } from '@/stores/paymentAttempt';
import type { OrderSnapshot } from '@/stores/orderSnapshot';

const STATUSES = ['recorded', 'settled_otherwise', 'order_voided', 'not_recorded'] as const;

export interface RecoveryResult {
  /** queued / set_aside : vente hors ligne en file, ou refusée et à régulariser. */
  status: typeof STATUSES[number] | 'queued' | 'set_aside';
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
    // Une vente hors ligne gardée par cette caisse est à l'abri, et le dire n'ouvre
    // aucun droit : pas besoin du réseau, qui manque justement. La déclarer « non
    // enregistrée » la ferait encaisser deux fois.
    const local = attempt?.offline ? await heldLocally(attempt.context.idempotencyKey) : null;
    if (local) {
      setResult({ status: local });
      return { ok: true, userId: '' };
    }
    const token = await withTimeout(getAccessToken());
    const response = await withTimeout(fetch(`${supabaseUrl}/functions/v1/verify-manager-pin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-manager-pin': pin },
      body: JSON.stringify({ mint_scope: 'payment_recovery' }),
    }));
    const body = await response.json().catch(() => ({})) as { verified_user_id?: string; authorization_id?: string; error?: string };
    if (response.status === 429) return { ok: false, error: 'account_locked' };
    if (response.status === 403) return { ok: false, error: 'permission_missing' };
    if (body.error === 'wrong_pin' || body.error === 'invalid_pin_format') return { ok: false, error: 'wrong_pin' };
    if (!response.ok || !body.authorization_id) return { ok: false, error: 'unknown' };
    const { data, error } = await withTimeout(supabase.rpc('reconcile_payment_attempt_v1', {
      p_authorization_id: body.authorization_id,
      ...(attempt ? { p_idempotency_key: attempt.context.idempotencyKey } : {}),
      // Hors ligne, cet envoi peut encore attendre en file : ne pas le condamner.
      ...(attempt && !attempt.offline ? { p_client_uuid: attempt.context.appendUuid } : {}),
      ...(attempt?.context.pickedUpOrderId ? { p_order_id: attempt.context.pickedUpOrderId } : {}),
    }));
    const found = data as unknown as RecoveryResult | null;
    // Sans réponse claire, rien n'est libéré.
    if (error || !found || !(STATUSES as readonly string[]).includes(found.status)) return { ok: false, error: 'unknown' };
    // La clé est condamnée : rejouer l'ancien envoi serait refusé, même si le
    // terminal est refermé avant « Return to payment ».
    if (attempt && found.status === 'not_recorded') usePaymentStore.getState().settleAttempt('unknown', true);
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

async function heldLocally(intentId: string): Promise<'queued' | 'set_aside' | null> {
  const [pending, quarantined] = await Promise.all([getPendingIntents(), getQuarantinedIntents()]);
  if (quarantined.some((q) => q.intent.id === intentId)) return 'set_aside';
  return pending.some((i) => i.id === intentId) ? 'queued' : null;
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
