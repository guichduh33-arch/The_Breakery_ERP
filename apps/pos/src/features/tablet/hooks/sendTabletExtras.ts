// ADR-074 — envoi des extras posés sur des articles déjà partis en cuisine.
// ADR-076 — la caisse passe par le même envoi, avec sa session ouverte.
//
// La RPC fusionne les extras dans la ligne existante (prix, total, ingrédients
// relus serveur) ; elle est idempotente par clé : un rejeu de la même
// tentative ne les ajoute pas deux fois. La cuisine est prévenue par un ticket
// additionnel dont chaque ligne s'appelle « + EXTRA <article> ».
import type { CartItem, TabletCart, TabletExtraAdd } from '@breakery/domain';
import type { Json } from '@breakery/supabase';
import { supabase } from '@/lib/supabase';

/** Refus SQL explicite : la transaction est annulée, rien n'a été ajouté. */
export const SQL_REFUSAL = /^(P\d{4}|22\w{3}|23\w{3}|42501)$/;

export function isSqlRefusal(err: unknown): boolean {
  const details = err instanceof Error && 'details' in err ? (err.details as { code?: string } | undefined) : undefined;
  return SQL_REFUSAL.test(details?.code ?? '');
}

export async function sendTabletExtras(args: {
  orderId: string;
  idempotencyKey: string;
  extras: TabletExtraAdd[];
  signal: AbortSignal;
  /** ADR-076 — caisse : session ouverte de l'appelant. Absente : tablette. */
  sessionId?: string;
}): Promise<void> {
  const payload = args.extras.map((extra) => ({
    order_item_id: extra.order_item_id,
    modifiers: extra.modifiers.map((m) => ({ group_name: m.group_name, option_label: m.option_label })),
  }));
  const { error } = await supabase.rpc('add_order_item_extras_v2', {
    p_idempotency_key: args.idempotencyKey,
    p_order_id: args.orderId,
    p_extras: payload as unknown as Json,
    ...(args.sessionId ? { p_session_id: args.sessionId } : {}),
  }).abortSignal(args.signal);
  if (error) throw Object.assign(new Error(error.message), { details: error });
}

/** Panier de ticket cuisine : une ligne par article complété, ses seuls extras. */
export function extrasTicketCart(cart: TabletCart): TabletCart {
  const items: CartItem[] = (cart.extras ?? []).map((extra) => ({
    id: `extra:${extra.order_item_id}`,
    product_id: extra.product_id,
    name: `+ EXTRA ${extra.name}`,
    unit_price: 0,
    quantity: extra.quantity,
    modifiers: extra.modifiers,
  }));
  return { items, tableNumber: cart.tableNumber, orderType: cart.orderType, notes: null };
}
