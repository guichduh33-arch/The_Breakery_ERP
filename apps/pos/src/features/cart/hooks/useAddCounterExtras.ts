// apps/pos/src/features/cart/hooks/useAddCounterExtras.ts
//
// ADR-076 — la caisse ajoute des extras à une ligne déjà envoyée en cuisine.
//
// Même envoi que la tablette (ADR-074) avec la session ouverte du caissier :
// le serveur fusionne les extras dans la ligne (prix, total, ingrédients relus
// serveur), la caisse relit l'état serveur de la commande, puis la cuisine
// reçoit un ticket « + EXTRA » sur la station de la ligne. L'ajout est durable
// avant l'impression : un échec papier ne demande jamais de le refaire.
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CartItem, SelectedModifiers, TabletExtraAdd } from '@breakery/domain';
import { useCartStore } from '@/stores/cartStore';
import { useShiftStore } from '@/stores/shiftStore';
import { useAuthStore } from '@/stores/authStore';
import { isCartPaymentLocked } from '@/stores/cartPaymentGuard';
import { isOfflineMode } from '@/features/lan/offlineMode';
import { fetchOrderSnapshot } from '@/features/inbox/hooks/fetchOrderSnapshot';
import { extrasTicketCart, sendTabletExtras } from '@/features/tablet/hooks/sendTabletExtras';
import { printTabletTickets } from '@/features/tablet/hooks/printTabletTickets';
import { sentOrderItemsKey } from '@/features/tablet/hooks/useSentOrderItems';

export interface AddCounterExtrasArgs {
  item: CartItem;
  modifiers: SelectedModifiers;
  /** Stable pour une ouverture du sélecteur : un nouvel essai ne double rien. */
  idempotencyKey: string;
}

export interface AddCounterExtrasResult {
  /** Faux : extras enregistrés, mais ticket cuisine non confirmé. */
  printed: boolean;
}

/** Ligne de caisse à laquelle le bouton « + Extra » s'offre (miroir serveur). */
export function canAddCounterExtra(item: CartItem, locked: boolean): boolean {
  return locked && Boolean(item.server_id) && item.is_cancelled !== true
    && item.is_promo_gift !== true && !item.discount && item.product_type !== 'combo';
}

export function useAddCounterExtras() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ item, modifiers, idempotencyKey }: AddCounterExtrasArgs): Promise<AddCounterExtrasResult> => {
      if (isCartPaymentLocked()) throw new Error('Resume the saved payment before adding extras');
      if (isOfflineMode()) throw new Error('Extras after sending need a connection');
      const cart = useCartStore.getState();
      const orderId = cart.pickedUpOrderId;
      const sessionId = useShiftStore.getState().current?.id;
      if (!orderId || cart.offlineOrder) throw new Error('This order is not saved yet');
      if (!sessionId) throw new Error('Open a shift before adding extras');
      if (!item.server_id) throw new Error('This item is not saved yet');

      const extra: TabletExtraAdd = {
        order_item_id: item.server_id,
        product_id: item.product_id,
        name: item.name,
        quantity: item.quantity,
        modifiers,
      };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        await sendTabletExtras({ orderId, idempotencyKey, extras: [extra], signal: controller.signal, sessionId });
      } finally {
        clearTimeout(timer);
      }

      // Le serveur fait foi : la ligne reprend ses extras, son prix et le total.
      const snapshot = await fetchOrderSnapshot(orderId);
      useCartStore.getState().applyOrderSnapshot(snapshot);
      void queryClient.invalidateQueries({ queryKey: sentOrderItemsKey(orderId) });

      const after = useCartStore.getState();
      const ticket = extrasTicketCart({
        items: [],
        extras: [extra],
        tableNumber: after.cart.tableNumber ?? null,
        orderType: after.cart.order_type === 'dine_in' ? 'dine_in' : 'take_out',
        notes: null,
      });
      const serverName = useAuthStore.getState().user?.full_name ?? 'Staff';
      const printed = await printTabletTickets(queryClient, ticket, `counter-extras:${idempotencyKey}`,
        after.orderNumber ?? snapshot.order_number ?? '', serverName, true);
      return { printed };
    },
  });
}
