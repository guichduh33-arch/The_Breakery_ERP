// apps/pos/src/features/display/phoneEntry.ts
//
// ADR-064 décision 6 — le client tape son téléphone sur l'écran client LOCAL
// (ouvert par la caisse sur le même poste) ; la caisse cherche le numéro exact
// et le caissier confirme le nom avant de rattacher. Ce module porte le
// contrat des messages échangés sur le canal du panier (`breakery-cart:<source>`)
// et leur validation. Aucune dépendance React ni Supabase.
//
// Confidentialité (choix de méthode de l'ADR) : l'écran client ne reçoit
// JAMAIS d'autre donnée client que le PRÉNOM du client rattaché et ses chiffres
// de fidélité. Le nom complet et le téléphone restent sur la caisse.

/** Bornes du numéro saisi (chiffres seuls, préfixe 0/62 compris). */
export const PHONE_MIN_DIGITS = 8;
export const PHONE_MAX_DIGITS = 15;
/** Un identifiant de requête reste court : il ne transporte rien d'autre. */
const REQUEST_ID_MAX = 64;

/** Écran client → caisse : le client a validé son numéro. */
export interface CustomerPhoneSubmitMessage {
  type: 'customer_phone_submit';
  requestId: string;
  phone: string;
}

/** États que l'écran client affiche au client. */
export type PhoneEntryStatus = 'looking_up' | 'confirm_on_till' | 'not_found' | 'attached' | 'cancelled';

/** Caisse → écran client : où en est la demande. */
export interface CustomerPhoneStatusMessage {
  type: 'customer_phone_status';
  requestId: string;
  status: PhoneEntryStatus;
  /** Prénom seul, et seulement pour `attached`. */
  firstName?: string;
}

const STATUSES: readonly PhoneEntryStatus[] = ['looking_up', 'confirm_on_till', 'not_found', 'attached', 'cancelled'];

/** Un numéro saisi est-il recevable ? (chiffres seuls, bornes incluses) */
export function isValidPhoneInput(phone: string): boolean {
  return /^\d+$/.test(phone) && phone.length >= PHONE_MIN_DIGITS && phone.length <= PHONE_MAX_DIGITS;
}

/**
 * Valide un message reçu par la caisse. Tout ce qui ne respecte pas le contrat
 * (type, identifiant, chiffres seuls, bornes) est rejeté : `null`.
 */
export function parsePhoneSubmit(data: unknown): CustomerPhoneSubmitMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.type !== 'customer_phone_submit') return null;
  if (typeof d.requestId !== 'string' || d.requestId.length === 0 || d.requestId.length > REQUEST_ID_MAX) return null;
  if (typeof d.phone !== 'string' || !isValidPhoneInput(d.phone)) return null;
  return { type: 'customer_phone_submit', requestId: d.requestId, phone: d.phone };
}

/** Valide un message de statut reçu par l'écran client. */
export function parsePhoneStatus(data: unknown): CustomerPhoneStatusMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.type !== 'customer_phone_status' || typeof d.requestId !== 'string') return null;
  if (typeof d.status !== 'string' || !STATUSES.includes(d.status as PhoneEntryStatus)) return null;
  const msg: CustomerPhoneStatusMessage = { type: 'customer_phone_status', requestId: d.requestId, status: d.status as PhoneEntryStatus };
  if (typeof d.firstName === 'string' && d.firstName !== '') msg.firstName = d.firstName;
  return msg;
}

/** Prénom affichable : premier mot du nom, ou `null` si le nom est vide. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  return first === '' ? null : first;
}

/** Téléphone masqué pour la caisse : seuls les 4 derniers chiffres restent lisibles. */
export function maskPhone(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 0) return '—';
  if (digits.length <= 4) return digits;
  return `•••• ${digits.slice(-4)}`;
}
