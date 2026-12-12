// ADR-070 — contrôle de la facture fournisseur d'un bon de commande.
//
// - `usePoInvoiceVerification` lit l'état (`get_po_invoice_verification_v1`) :
//   c'est lui qui conditionne la réception, côté écran comme côté serveur.
// - `useVerifyPoInvoice` lance la lecture par l'EF `verify-po-invoice` (jusqu'à
//   deux minutes). Un contrôle `corrected` a DÉJÀ modifié le bon côté serveur :
//   la fiche, la liste, les paiements et l'historique sont rafraîchis.
// - `useOverridePoInvoiceCheck` : déblocage réservé au super admin. Vers une
//   RPC PostgREST, le PIN est un ARGUMENT, vérifié avec verrouillage par la
//   fonction ; un PIN faux revient en `{ ok:false, error:'invalid_pin' }`.
//
// Idempotence de la lecture : une clé par action de l'utilisateur. Seule une
// réponse perdue (aucune réponse HTTP) garde sa clé : le nouvel essai rejoue
// alors le contrôle déjà enregistré au lieu d'en relancer un. Si une autre
// facture a été déposée entre-temps, le serveur répond `invoice_changed` et la
// clé est abandonnée : le clic suivant lance un contrôle neuf.

import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { useAuthStore } from '@/stores/authStore.js';
import { PURCHASE_ORDER_DETAIL_QUERY_KEY } from './usePurchaseOrderDetail.js';
import { PO_INVOICE_UPLOAD_KEY } from './usePoInvoice.js';
import { invalidatePoPaymentViews } from './useRecordPoPayment.js';
import {
  PO_INVOICE_VERIFICATION_KEY,
  overrideCodeOf,
  parseCheckResult,
  parseVerification,
  verifyErrorMessage,
  type OverrideErrorCode,
  type PoInvoiceCheckResult,
  type PoInvoiceVerification,
} from '../poInvoiceCheck.js';

function loadErrorMessage(code: string | undefined): string {
  if (code === '28000') return 'Your session expired. Sign in again.';
  if (code === '42501') return 'You are not allowed to read this purchase order.';
  if (code === 'P0002') return 'This purchase order no longer exists. Reload the page.';
  return 'Invoice verification status could not be loaded.';
}

export function usePoInvoiceVerification(poId: string | undefined) {
  const profile = useAuthStore((s) => s.user?.id);
  const hasSession = useAuthStore((s) => Boolean(s.sessionToken));
  const canRead = useAuthStore((s) => s.hasPermission('purchasing.po.read'));
  return useQuery<PoInvoiceVerification>({
    // Aucun jeton dans la clé : le profil isole les opérateurs.
    queryKey: [...PO_INVOICE_VERIFICATION_KEY, poId, profile ?? null],
    enabled: Boolean(poId) && Boolean(profile) && hasSession && canRead,
    staleTime: 15_000,
    retry: false,
    queryFn: async () => {
      const id = poId ?? '';
      const { data, error } = await supabase.rpc('get_po_invoice_verification_v1', { p_po_id: id });
      if (error) throw new Error(loadErrorMessage(error.code));
      return parseVerification(data, id);
    },
  });
}

export class PoInvoiceCheckError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    /** Aucune réponse HTTP : le contrôle a pu être enregistré. */
    public readonly responseLost: boolean,
  ) {
    super(message);
    this.name = 'PoInvoiceCheckError';
  }
}

/** Le corps JSON `{ error }` d'une réponse non-2xx, porté par `error.context`. */
async function readFunctionError(error: unknown): Promise<{ code: string; status: number | null }> {
  const context: unknown = (error as { context?: unknown } | null)?.context;
  if (!(context instanceof Response)) return { code: 'network', status: null };
  const body: unknown = await context.json().catch(() => null);
  const code = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
    ? (body as { error: string }).error : 'unknown';
  return { code, status: context.status };
}

/**
 * Appel de l'EF, partagé avec l'achat direct. Le corps ne porte QUE `po_id` ;
 * la session et la clé d'idempotence voyagent en en-tête.
 */
export async function requestPoInvoiceVerification(poId: string, idempotencyKey: string): Promise<PoInvoiceCheckResult> {
  const token = useAuthStore.getState().sessionToken;
  if (!token) throw new PoInvoiceCheckError('session_token_required', verifyErrorMessage('session_token_required', 401), false);
  let response: { data: unknown; error: unknown };
  try {
    response = await supabase.functions.invoke<unknown>('verify-po-invoice', {
      body: { po_id: poId },
      headers: { 'x-session-token': token, 'x-idempotency-key': idempotencyKey },
    });
  } catch {
    throw new PoInvoiceCheckError('network', verifyErrorMessage('network', null), true);
  }
  if (response.error) {
    const { code, status } = await readFunctionError(response.error);
    throw new PoInvoiceCheckError(code, verifyErrorMessage(code, status), status === null);
  }
  try {
    return parseCheckResult(response.data, poId);
  } catch (e) {
    // Réponse illisible : le contrôle a pu être enregistré, la clé est gardée.
    throw new PoInvoiceCheckError('invalid_response', (e as Error).message, true);
  }
}

/**
 * Ce qu'un contrôle (ou son refus) peut avoir changé. Un refus
 * `invoice_already_verified` (course entre deux lectures) relit aussi l'état.
 */
export async function invalidateAfterInvoiceCheck(qc: QueryClient, poId: string, corrected: boolean): Promise<void> {
  await Promise.all([
    qc.invalidateQueries({ queryKey: [...PO_INVOICE_VERIFICATION_KEY, poId] }),
    qc.invalidateQueries({ queryKey: [...PURCHASE_ORDER_DETAIL_QUERY_KEY, poId] }),
    qc.invalidateQueries({ queryKey: ['po-activity', poId] }),
    // Une facture lue illisible se redépose, même sur un bon payé : le droit
    // de dépôt (`can_upload_po_invoice`) se relit.
    qc.invalidateQueries({ queryKey: PO_INVOICE_UPLOAD_KEY }),
    // Lignes, remise, frais ou PPN corrigés : liste, paiements et encours.
    ...(corrected ? [invalidatePoPaymentViews(qc, [poId])] : []),
  ]);
}

interface VerifyVars { poId: string; idempotencyKey: string }

export function useVerifyPoInvoice(poId: string) {
  const qc = useQueryClient();
  const profile = useAuthStore((s) => s.user?.id);
  const key = useRef<{ poId: string; profile: string | undefined; value: string } | null>(null);
  const running = useRef(false);
  const mutation = useMutation<PoInvoiceCheckResult, PoInvoiceCheckError, VerifyVars>({
    retry: false,
    mutationFn: ({ poId: id, idempotencyKey }) => requestPoInvoiceVerification(id, idempotencyKey),
    onSettled: async (result, _error, vars) => {
      await invalidateAfterInvoiceCheck(qc, vars.poId, result?.status === 'corrected');
    },
  });

  /**
   * Résout le résultat, ou `null` en cas d'échec (l'erreur reste sur la mutation).
   * `fresh` : nouvelle facture déposée ; la clé d'une réponse perdue visait
   * l'ancienne et rejouerait son contrôle.
   */
  async function verify(options: { fresh?: boolean } = {}): Promise<PoInvoiceCheckResult | null> {
    if (running.current) return null;
    // La clé d'une réponse perdue est réutilisée pour le même bon et le même opérateur.
    const current = options.fresh === true ? null : key.current;
    const reused = current?.poId === poId && current.profile === profile ? current : null;
    const attemptKey = reused ?? { poId, profile, value: crypto.randomUUID() };
    key.current = attemptKey;
    const idempotencyKey = attemptKey.value;
    running.current = true;
    try {
      const result = await mutation.mutateAsync({ poId, idempotencyKey });
      key.current = null;
      return result;
    } catch (e) {
      if (!(e instanceof PoInvoiceCheckError && e.responseLost)) key.current = null;
      return null;
    } finally {
      running.current = false;
    }
  }

  // Une mutation lancée pour un autre bon (navigation) ne s'affiche pas ici.
  const mine = mutation.variables?.poId === poId;
  return {
    verify,
    isPending: mine && mutation.isPending,
    error:     mine ? mutation.error : null,
  };
}

export type PoInvoiceVerifier = ReturnType<typeof useVerifyPoInvoice>;

export class PoInvoiceOverrideError extends Error {
  constructor(public readonly code: OverrideErrorCode, message: string) {
    super(message);
    this.name = 'PoInvoiceOverrideError';
  }
}

export interface OverridePoInvoiceInput {
  poId:           string;
  reason:         string;
  managerPin:     string;
  /** Stable pour une ouverture de la fenêtre : un nouvel essai rejoue. */
  idempotencyKey: string;
}

export function useOverridePoInvoiceCheck() {
  const qc = useQueryClient();
  return useMutation<{ checkId: string; replayed: boolean }, PoInvoiceOverrideError, OverridePoInvoiceInput>({
    retry: false,
    mutationFn: async (input) => {
      const { data, error } = await supabase.rpc('override_po_invoice_check_v1', {
        p_po_id:           input.poId,
        p_reason:          input.reason.trim(),
        p_manager_pin:     input.managerPin,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw new PoInvoiceOverrideError(overrideCodeOf(error.message), error.message);
      const body = (typeof data === 'object' && data !== null && !Array.isArray(data) ? data : {}) as Record<string, unknown>;
      if (body.ok === false) {
        const code = typeof body.error === 'string' ? body.error : '';
        throw new PoInvoiceOverrideError(overrideCodeOf(code), code);
      }
      if (body.ok !== true || typeof body.check_id !== 'string') {
        throw new PoInvoiceOverrideError('unknown', 'override_not_confirmed');
      }
      return { checkId: body.check_id, replayed: body.replayed === true };
    },
    onSuccess: async (_result, { poId }) => { await invalidateAfterInvoiceCheck(qc, poId, false); },
  });
}
