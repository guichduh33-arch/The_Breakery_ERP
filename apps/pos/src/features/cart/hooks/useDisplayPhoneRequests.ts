// apps/pos/src/features/cart/hooks/useDisplayPhoneRequests.ts
//
// ADR-064 décision 6 — côté CAISSE : reçoit le numéro tapé par le client sur
// l'écran client local, cherche le numéro EXACT (find_customers_by_phone_v2,
// session du caissier) et expose la demande au caissier, qui confirme le nom
// avant de rattacher. Jamais de rattachement sans le geste du caissier.
//
// Le rattachement passe par la fonction injectée — celle de la recherche
// client classique (useCustomerCartPricing) : mêmes prix, catégorie et fidélité.
// L'écran client ne reçoit que des statuts, et le prénom une fois rattaché.

import { useCallback, useEffect, useRef, useState } from 'react';
import { displayChannel } from '@/features/display/displaySource';
import {
  firstNameOf,
  parsePhoneSubmit,
  type CustomerPhoneStatusMessage,
  type PhoneEntryStatus,
} from '@/features/display/phoneEntry';
import { useCartStore } from '@/stores/cartStore';
import type { CustomerWithCategory } from '@/stores/cartTypes';

export type PhoneRequestState = 'looking_up' | 'matches' | 'not_found' | 'error';

export interface PhoneAttachRequest {
  requestId: string;
  phone: string;
  state: PhoneRequestState;
  matches: CustomerWithCategory[];
  attaching: boolean;
}

export interface DisplayPhoneRequestsOptions {
  findFn: (phone: string) => Promise<CustomerWithCategory[]>;
  /** Chemin de rattachement existant ; `true` quand le client est rattaché. */
  attachFn: (customer: CustomerWithCategory) => Promise<boolean>;
}

export interface DisplayPhoneRequests {
  request: PhoneAttachRequest | null;
  attach: (customer: CustomerWithCategory) => Promise<void>;
  /** « Not them » / fermeture : l'écran client affiche « cancelled ». */
  dismiss: () => void;
  /** Passe la main à la création rapide ; rend le numéro à préremplir. */
  handOffToCreate: () => string | null;
}

export function useDisplayPhoneRequests(options: DisplayPhoneRequestsOptions): DisplayPhoneRequests {
  const [request, setRequest] = useState<PhoneAttachRequest | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const requestRef = useRef<PhoneAttachRequest | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const attachingRef = useRef(false);

  const update = useCallback((next: PhoneAttachRequest | null) => {
    requestRef.current = next;
    setRequest(next);
  }, []);

  const reply = useCallback((requestId: string, status: PhoneEntryStatus, firstName?: string | null) => {
    const msg: CustomerPhoneStatusMessage = { type: 'customer_phone_status', requestId, status };
    if (status === 'attached' && firstName) msg.firstName = firstName;
    channelRef.current?.postMessage(msg);
  }, []);

  useEffect(() => {
    const bc = new BroadcastChannel(displayChannel());
    channelRef.current = bc;
    bc.onmessage = (event: MessageEvent<unknown>) => {
      const submit = parsePhoneSubmit(event.data);
      if (!submit) return;
      const cart = useCartStore.getState();
      // Un client déjà rattaché ne se remplace pas depuis l'écran client.
      if (cart.attachedCustomer || attachingRef.current) {
        reply(submit.requestId, 'cancelled');
        return;
      }
      const previous = requestRef.current;
      if (previous && previous.requestId !== submit.requestId) reply(previous.requestId, 'cancelled');
      const current: PhoneAttachRequest = { requestId: submit.requestId, phone: submit.phone, state: 'looking_up', matches: [], attaching: false };
      update(current);
      reply(submit.requestId, 'looking_up');
      optionsRef.current.findFn(submit.phone).then((rows) => {
        if (requestRef.current?.requestId !== submit.requestId) return;
        const matches = rows.slice(0, 5);
        update({ ...current, state: matches.length > 0 ? 'matches' : 'not_found', matches });
        // ADR-064 : même statut trouvé ou non — l'écran client ne doit rien révéler.
        reply(submit.requestId, 'see_cashier');
      }).catch(() => {
        if (requestRef.current?.requestId !== submit.requestId) return;
        update({ ...current, state: 'error' });
        reply(submit.requestId, 'cancelled');
      });
    };
    return () => {
      channelRef.current = null;
      bc.close();
    };
  }, [reply, update]);

  // Panier vidé/encaissé, ou client rattaché par un autre chemin : la demande tombe.
  useEffect(() => useCartStore.subscribe((state) => {
    const current = requestRef.current;
    if (!current || attachingRef.current) return;
    if (state.cart.items.length === 0 || state.attachedCustomer) {
      reply(current.requestId, 'cancelled');
      update(null);
    }
  }), [reply, update]);

  const attach = useCallback(async (customer: CustomerWithCategory) => {
    const current = requestRef.current;
    if (!current || current.attaching || !current.matches.some((m) => m.id === customer.id)) return;
    attachingRef.current = true;
    update({ ...current, attaching: true });
    let ok = false;
    try {
      ok = await optionsRef.current.attachFn(customer);
    } catch {
      ok = false;
    } finally {
      attachingRef.current = false;
    }
    if (requestRef.current?.requestId !== current.requestId) return;
    if (ok) {
      reply(current.requestId, 'attached', firstNameOf(customer.name));
      update(null);
    } else {
      update({ ...current, attaching: false });
    }
  }, [reply, update]);

  const dismiss = useCallback(() => {
    const current = requestRef.current;
    if (!current) return;
    reply(current.requestId, 'cancelled');
    update(null);
  }, [reply, update]);

  const handOffToCreate = useCallback((): string | null => {
    const current = requestRef.current;
    if (!current) return null;
    // Le client attend que le caissier crée sa carte : même statut neutre.
    reply(current.requestId, 'see_cashier');
    update(null);
    return current.phone;
  }, [reply, update]);

  return { request, attach, dismiss, handOffToCreate };
}
