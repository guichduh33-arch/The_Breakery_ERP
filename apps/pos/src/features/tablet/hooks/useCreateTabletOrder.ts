import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildSubmitPayload } from '@breakery/domain';
import type { TabletCart } from '@breakery/domain';
import type { Json } from '@breakery/supabase';
import { supabase } from '@/lib/supabase';
import { getTabletSourceCode } from '@/stores/posSettingsStore';
import { isOfflineMode } from '@/features/lan/offlineMode';
import { hubBus } from '@/features/lan/hubBusClient';
import { nextLocalOrderNumber } from '@/features/lan/localOrderNumber';
import { enqueueIntent, getPendingIntents, nextIntentSeq } from '@/features/lan/offlineOutbox';
import type { OrderFiredPayload } from '@/features/lan/busTopics';
import { getStationMap } from '@/features/cart/hooks/useStationMap';
import { printTabletTickets } from './printTabletTickets';
import { extrasTicketCart, isSqlRefusal, sendTabletExtras } from './sendTabletExtras';
import { useAuthStore } from '@/stores/authStore';

interface CreateTabletOrderArgs {
  cart: TabletCart;
  waiterId: string;
  clientUuid: string;
  /**
   * Commande de salle à COMPLÉTER (2ᵉ tournée sur une table déjà servie).
   * Absent = création. La RPC porte les deux gestes, comme au comptoir.
   */
  appendToOrderId?: string;
  /** Une tentative cloud incertaine se confirme au cloud, jamais par un second ticket LAN. */
  forceOnline?: boolean;
}

export interface CreateTabletOrderResult {
  /** order_id cloud, ou null quand l'envoi est parti par le bus LAN (offline). */
  orderId: string | null;
  /** Numéro local L-… quand offline (affichage toast), null sinon. */
  localNumber: string | null;
  kitchenPublished?: boolean;
  printingConfirmed?: boolean;
  printingError?: string;
  /** ADR-074 — articles ajoutés, mais extras refusés par le serveur. */
  extrasError?: string;
}

export function useCreateTabletOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: async ({ cart, waiterId, clientUuid, appendToOrderId, forceOnline }: CreateTabletOrderArgs): Promise<CreateTabletOrderResult> => {
      const payload = buildSubmitPayload(cart, waiterId);
      const isAppend = appendToOrderId !== undefined;

      // ADR-018 D7 — on ne met JAMAIS en file ce qu'un garde serveur refusera.
      // `create_tablet_order` exige une table pour un dine-in (P0011, règle
      // propriétaire 2026-07-07). En ligne, ce garde ne fait qu'anticiper le
      // refus ; HORS LIGNE il est vital : l'intent serait accepté par la file,
      // le ticket partirait en cuisine par le bus, puis le rejeu le refuserait
      // à chaque tentative — bloquant derrière lui des encaissements déjà
      // perçus. Le contrôle est ici (et pas dans un composant) pour couvrir
      // les DEUX chemins d'envoi et les deux modes.
      //
      // En AJOUT il ne s'applique pas : la table vient de la commande visée,
      // et le serveur ne la redemande pas.
      if (!isAppend && payload.p_order_type === 'dine_in' && (payload.p_table_number ?? '').trim() === '') {
        throw new Error('table_required_for_dine_in');
      }

      // L'ajout est EN LIGNE SEULEMENT (décision propriétaire 2026-08-01).
      // Hors ligne, il faudrait empiler une intention désignant une commande
      // qui n'existe pas encore en cloud : c'est la mécanique la moins éprouvée
      // du système, et l'ADR-018 demande de ne mettre en file que ce que le
      // serveur ne peut pas refuser. En coupure, la serveuse prend une commande
      // NEUVE — ce chemin-là fonctionne.
      if (isAppend && isOfflineMode()) {
        throw new Error('append_unavailable_offline');
      }

      // Intention durable avant bus et papier. Le rejeu cloud n'imprime pas.
      if (isOfflineMode() && !forceOnline) {
        const stationByProductId = await getStationMap(queryClient).catch(() => {
          throw new Error('Kitchen routing is unavailable. Reconnect before sending this order.');
        });
        if (cart.items.some((item) => !Object.prototype.hasOwnProperty.call(stationByProductId, item.product_id)
          || !Array.isArray(stationByProductId[item.product_id]))) {
          throw new Error('Kitchen routing is incomplete. Reconnect before sending this order.');
        }
        const existingIntent = (await getPendingIntents()).find((intent) => intent.kind === 'tablet_order' && intent.id === clientUuid);
        const localNumber = existingIntent?.local_number ?? nextLocalOrderNumber();
        const firedAt = new Date().toISOString();

        if (!existingIntent) await enqueueIntent({
          kind: 'tablet_order',
          id: clientUuid,
          seq: nextIntentSeq(),
          created_at: firedAt,
          local_number: localNumber,
          waiter_id: payload.p_waiter_id,
          table_number: payload.p_table_number ?? '',
          order_type: payload.p_order_type,
          notes: payload.p_notes,
          items: payload.p_items,
        });

        const firedPayload: OrderFiredPayload = {
          client_uuid: clientUuid,
          order_number: localNumber,
          order_type: payload.p_order_type,
          table_number: payload.p_table_number,
          notes: payload.p_notes,
          fired_at: firedAt,
          items: cart.items.map((i) => ({
            id: i.id,
            product_id: i.product_id,
            product_name: i.name,
            quantity: i.quantity,
            unit_price: i.unit_price,
            modifiers: i.modifiers,
            component_modifiers: (i.combo_components ?? []).flatMap((component) => (component.modifiers ?? []).map((modifier) => ({ ...modifier, component_name: component.name ?? 'Component' }))),
            dispatch_stations: stationByProductId[i.product_id] ?? [],
          })),
        };
        let kitchenPublished = false;
        try { kitchenPublished = hubBus.publish('order.fired', firedPayload); }
        catch { /* L'intention est déjà durable : ne pas inviter à ressaisir. */ }

        let printingError: string | undefined;
        const printingConfirmed = await printTabletTickets(queryClient, cart, clientUuid, localNumber,
          useAuthStore.getState().user?.full_name ?? 'Staff', false, true, (reason) => { printingError = reason; });
        return { orderId: null, localNumber, kitchenPublished, printingConfirmed, ...(printingError ? { printingError } : {}) };
      }

      // ADR-022 déc. 3 — pas de p_tolerate_unsellable : envoi en salle nominal,
      // le refus y arrive à temps. Seul le rejeu hors-ligne pose le drapeau.
      const tabletSourceCode = getTabletSourceCode();
      // Critique 2026-08-24 (P0) — sans borne, un réseau mort (portail captif)
      // laissait « Sending… » sans fin : le fetch n'abandonnait jamais. 15 s
      // couvre le pire aller-retour légitime ; l'échec remonte en toast réseau.
      // AbortController + setTimeout (pas AbortSignal.timeout) : le pattern
      // portable du repo — l'API statique manque sur une WebView figée et sa
      // TypeError synchrone casserait l'envoi à 100 % sur cet appareil.
      const timeoutController = new AbortController();
      const timeoutHandle = setTimeout(() => timeoutController.abort(), 15_000);
      try {
      const extras = cart.extras ?? [];
      const serverName = useAuthStore.getState().user?.full_name ?? 'Staff';
      let orderId = appendToOrderId ?? null;
      // ADR-074 — un envoi peut ne porter que des extras sur des articles
      // déjà envoyés : la création exige au moins un article, on la saute.
      const itemsSent = cart.items.length > 0;
      if (itemsSent) {
      const { data, error } = await supabase.rpc('create_tablet_order_v12', {
        p_client_uuid: clientUuid,
        p_waiter_id: payload.p_waiter_id,
        p_table_number: payload.p_table_number ?? '',
        p_order_type: payload.p_order_type,
        p_items: payload.p_items as unknown as Json,
        // The generated RPC arg type models the SQL `DEFAULT NULL` param as
        // an optional key (exactOptionalPropertyTypes forbids `undefined` as
        // an explicit value) — omit the key entirely when there is no note;
        // the server DEFAULT NULL applies exactly as it would for an
        // explicit null.
        ...(payload.p_notes != null ? { p_notes: payload.p_notes } : {}),
        ...(appendToOrderId !== undefined ? { p_order_id: appendToOrderId } : {}),
        // Numérotation par origine — identifiant T1/T2 de CETTE tablette
        // (réglages appareil). Seul un code T-… est envoyé ; sinon le serveur
        // applique son défaut 'T1'. Inutile sur un append (numéro déjà posé).
        ...(!isAppend && tabletSourceCode !== null ? { p_source_code: tabletSourceCode } : {}),
      }).abortSignal(timeoutController.signal);
      if (error) throw Object.assign(new Error(error.message), { details: error });
      orderId = data;
      }
      if (orderId === null) throw new Error('Order must contain at least one item');
      // La commande est confirmée : une panne de lecture ou de papier ne la
      // transforme jamais en échec d'envoi invitant à créer une autre commande.
      let orderNumber = orderId;
      try {
        const order = await supabase.from('orders').select('order_number').eq('id', orderId).abortSignal(timeoutController.signal).single();
        if (!order.error && order.data?.order_number) orderNumber = order.data.order_number;
      } catch { /* L'identité cloud reste un identifiant traçable sur le ticket. */ }
      let printingError: string | undefined;
      const onPrintFailure = (reason: string) => { printingError = reason; };
      let printingConfirmed = !itemsSent || await printTabletTickets(queryClient, cart, clientUuid, orderNumber,
        serverName, isAppend, false, onPrintFailure);
      let extrasError: string | undefined;
      if (extras.length > 0) {
        try {
          // Même clé que l'envoi : un rejeu de la tentative est sans doublon.
          await sendTabletExtras({ orderId, idempotencyKey: clientUuid, extras, signal: timeoutController.signal });
        } catch (err) {
          // Articles déjà ajoutés et extras refusés net : l'envoi n'échoue pas
          // (il ferait renvoyer les articles), le refus est signalé à part.
          // Issue inconnue (réseau) : l'erreur remonte, le rejeu est sûr.
          if (!itemsSent || !isSqlRefusal(err)) throw err;
          extrasError = err instanceof Error ? err.message : 'Extras refused';
        }
        if (extrasError === undefined) {
          const extrasPrinted = await printTabletTickets(queryClient, extrasTicketCart(cart), `${clientUuid}:extras`,
            orderNumber, serverName, true, false, onPrintFailure);
          printingConfirmed = printingConfirmed && extrasPrinted;
        }
      }
      void queryClient.invalidateQueries({ queryKey: ['tablet-sent-items'] });
      return { orderId, localNumber: null, printingConfirmed, ...(printingError ? { printingError } : {}),
        ...(extrasError ? { extrasError } : {}) };
      } finally { clearTimeout(timeoutHandle); }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tablet-orders'] });
      // Un ajout change le montant dû sur la table : l'inbox caisse et la carte
      // table→commande doivent le refléter sans attendre leur intervalle.
      void queryClient.invalidateQueries({ queryKey: ['pending-tablet-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['table_orders'] });
    },
  });
}
