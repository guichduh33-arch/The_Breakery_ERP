import { useCallback, useEffect, useRef, useState } from 'react';
import { displayChannel, getDisplaySourceId } from '../displaySource';
import { PAYMENT_COMPLETE_DISPLAY_MS, type CartBroadcastMessage } from './useCartBroadcast';
import { isValidPhoneInput, parsePhoneStatus, type CustomerPhoneStatusMessage, type CustomerPhoneSubmitMessage } from '../phoneEntry';

export function useLocalDisplayConnection(source: string) {
  const [message, setMessage] = useState<CartBroadcastMessage | null>(null);
  const [connected, setConnected] = useState(false);
  // ADR-064 — dernier statut de la saisie du téléphone renvoyé par la caisse.
  const [phoneStatus, setPhoneStatus] = useState<CustomerPhoneStatusMessage | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const bc = new BroadcastChannel(displayChannel(source));
    channelRef.current = bc;
    let lastSeen = 0;
    let revertTimer: ReturnType<typeof setTimeout> | undefined;
    bc.onmessage = (event: MessageEvent<CartBroadcastMessage | { type: 'presence' }>) => {
      const data = event.data;
      const status = parsePhoneStatus(data);
      if (status) {
        lastSeen = Date.now();
        setConnected(true);
        setPhoneStatus(status);
        return;
      }
      if (!data || !['cart_update', 'payment_complete', 'presence'].includes(data.type)) return;
      lastSeen = Date.now();
      setConnected(true);
      if (data.type === 'presence') return;
      clearTimeout(revertTimer);
      setMessage(data);
      if (data.type === 'payment_complete') revertTimer = setTimeout(() => setMessage(null), PAYMENT_COMPLETE_DISPLAY_MS);
    };
    bc.postMessage({ type: 'request_state' });
    const watch = setInterval(() => {
      if (!lastSeen || Date.now() - lastSeen > 6500) {
        setConnected(false);
        setMessage(null);
        bc.postMessage({ type: 'request_state' });
      }
    }, 2000);
    return () => { clearTimeout(revertTimer); clearInterval(watch); channelRef.current = null; bc.close(); };
  }, [source]);
  /** Envoie le numéro à la caisse ; rend l'identifiant de la demande, ou null si refusé. */
  const submitPhone = useCallback((phone: string): string | null => {
    const bc = channelRef.current;
    if (!bc || !isValidPhoneInput(phone)) return null;
    const msg: CustomerPhoneSubmitMessage = { type: 'customer_phone_submit', requestId: crypto.randomUUID(), phone };
    bc.postMessage(msg);
    return msg.requestId;
  }, []);
  return { message, connected, phoneStatus, submitPhone };
}

export function useCartBroadcastReceiver(): CartBroadcastMessage | null {
  return useLocalDisplayConnection(new URLSearchParams(window.location.search).get('source') ?? getDisplaySourceId()).message;
}
