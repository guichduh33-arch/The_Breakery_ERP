// ADR-072 — réservation du code Wi-Fi client imprimé sur le ticket.
// Jamais bloquant : hors ligne, réserve vide, refus ou délai dépassé → null,
// et le ticket s'imprime sans ligne Wi-Fi.
import { supabase } from '@/lib/supabase';

export interface WifiVoucher {
  ssid: string;
  code: string;
}

/** Délai maximal avant d'imprimer sans code : le ticket ne doit pas attendre. */
export const WIFI_CLAIM_TIMEOUT_MS = 2500;

function parseVoucher(data: unknown): WifiVoucher | null {
  if (!data || typeof data !== 'object') return null;
  const { code, ssid } = data as Record<string, unknown>;
  if (typeof code !== 'string' || typeof ssid !== 'string' || code === '' || ssid === '') return null;
  return { code, ssid };
}

export async function claimWifiVoucher(
  orderId: string | undefined,
  timeoutMs: number = WIFI_CLAIM_TIMEOUT_MS,
): Promise<WifiVoucher | null> {
  if (!orderId) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  const claim = (async () => {
    try {
      const { data, error } = await supabase.rpc('claim_wifi_voucher_v1', { p_order_id: orderId });
      if (error) return null;
      return parseVoucher(data);
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([claim, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
