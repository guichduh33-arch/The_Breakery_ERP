// Une commande envoyée pendant une coupure n'a pas encore d'identifiant cloud.
// L'encaisser ou la renvoyer avant sa synchronisation créerait une deuxième
// commande : on la synchronise d'abord, puis on continue sur la même.
import { withTimeout } from '@/lib/withTimeout';
import { useCartStore } from '@/stores/cartStore';
import { isOfflineMode } from './offlineMode';
import { getPendingIntents } from './offlineOutbox';
import { replayOfflineOutbox } from './offlineReplay';

/** Vrai si la commande vient d'être raccordée au cloud pendant l'appel. */
export async function syncOfflineOrderFirst(): Promise<boolean> {
  const root = useCartStore.getState().offlineOrder?.clientUuid;
  if (!root || useCartStore.getState().pickedUpOrderId !== null || isOfflineMode()) return false;
  // Une synchronisation muette ne fige pas la caisse ; elle continue derrière.
  await withTimeout(replayOfflineOutbox()).catch(() => undefined);
  if (useCartStore.getState().pickedUpOrderId !== null) return true;
  // Un envoi mis en quarantaine ne reviendra pas seul : le panier reste libre.
  const waiting = (await getPendingIntents()).some((i) => i.kind !== 'tablet_order' && i.root_client_uuid === root);
  if (waiting) throw new Error('This order is still syncing — try again in a moment');
  return false;
}
