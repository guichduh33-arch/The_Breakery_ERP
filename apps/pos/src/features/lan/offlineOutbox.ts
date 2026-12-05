// apps/pos/src/features/lan/offlineOutbox.ts
//
// Spec 006x lot 4 — outbox durable des INTENTIONS métier prises en mode
// OFFLINE (fire caisse, envoi tablette, encaissement différé — toutes méthodes
// sauf l'avoir depuis ADR-015). Modèle
// répliqué de l'outbox d'audit (features/audit/outbox.ts) : write-first,
// IndexedDB en prod / localStorage en fallback (jsdom, hôtes exotiques),
// même API async des deux côtés.
//
// Chaque intent porte la clé d'idempotence D'ORIGINE (client_uuid RPC ou
// idempotency_key paiement) : le replay (offlineReplay.ts) rejoue les RPCs
// EXISTANTES avec ces clés — un double replay est un no-op serveur (§4.3).
// Un record n'est supprimé qu'après l'ack serveur : « no loss, no duplicate ».

import { logger } from '@breakery/utils';
import type { Tender } from '@breakery/domain';
import type { BusModifierLine } from './busTopics';
import { notifyOutboxCommitted } from './offlineOutboxWake';

/** Ligne d'items au format attendu par fire_counter_order p_items. */
export interface OfflineFireItem {
  client_line_id?: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  modifiers: BusModifierLine[];
  combo_components?: { product_id: string; quantity: number }[];
  /** Remise de ligne. Format conservé en LECTURE pour les anciens intents :
   *  depuis le lot antifraude 1 (2026-12-05), l'interface n'en écrit plus et
   *  le serveur refuse toute remise au rejeu (23514 → quarantaine, ADR-018). */
  discount_amount?: number;
}

interface OfflineIntentBase {
  /** Clé primaire = clé d'idempotence rejouée au serveur. */
  id: string;
  /** Ordre de replay strict par terminal (séquence locale monotone). */
  seq: number;
  created_at: string;
}

/** Fire caisse offline — rejoué vers fire_counter_order (même client_uuid). */
export interface OfflineFireIntent extends OfflineIntentBase {
  kind: 'fire';
  /** client_uuid RACINE de la commande locale (= id du 1ᵉʳ fire). Un append
   *  offline garde son propre id (idempotence RPC) mais pointe la racine —
   *  le replay le convertit en p_order_id une fois la racine rejouée. */
  root_client_uuid: string;
  local_number: string;
  session_id: string;
  order_type: string;
  table_number: string | null;
  items: OfflineFireItem[];
  /** user_profiles.id du manager d'une remise de ligne. Lecture seule des
   *  anciens intents : le rejeu le transmet, le serveur le refuse (lot
   *  antifraude 1, 2026-12-05). */
  discount_authorized_by?: string;
}

/** Encaissement offline — rejoué vers pay_existing_order (p_payments,
 *  p_idempotency_key d'origine + p_offline_replay, arbitrage A4).
 *
 *  ADR-015 : 1 à 5 règlements, TOUTE méthode de l'enum SAUF `store_credit` —
 *  l'avoir se vérifie serveur sous verrou et son replay peut être refusé, ce
 *  qui bloquerait tout le drain. L'exclusion est appliquée à l'ENQUEUE
 *  (usePaymentFlowLogic), pas ici : un intent en file est réputé rejouable. */
export interface OfflinePaymentIntent extends OfflineIntentBase {
  kind: 'payment';
  /** Racine de la commande locale à payer (fire intent). */
  root_client_uuid: string;
  local_number: string;
  payments: Tender[];
  /** Client attaché AVANT la coupure — p_customer_id au replay (les points
   *  fidélité sont résolus serveur, jamais calculés offline). */
  customer_id?: string;
}

/** LEGACY (pré-ADR-015) — encaissement cash mono-règlement, rejoué via
 *  p_payment. Plus jamais ÉMIS, mais toujours LU : un terminal peut recevoir
 *  la mise à jour avec des ventes en file, et ces enregistrements sont de
 *  l'argent déjà encaissé. Ne pas retirer de l'union sans purge prouvée. */
export interface OfflineCashPaymentIntent extends OfflineIntentBase {
  kind: 'cash_payment';
  root_client_uuid: string;
  local_number: string;
  payment: { method: 'cash'; amount: number; cash_received: number; change_given: number };
  customer_id?: string;
}

/** Envoi tablette offline — rejoué vers create_tablet_order (même client_uuid). */
export interface OfflineTabletOrderIntent extends OfflineIntentBase {
  kind: 'tablet_order';
  local_number: string;
  waiter_id: string;
  table_number: string;
  order_type: string;
  notes: string | null;
  items: unknown[]; // buildSubmitPayload().p_items — format wire de la RPC.
}

export type OfflineIntent =
  | OfflineFireIntent
  | OfflinePaymentIntent
  | OfflineCashPaymentIntent
  | OfflineTabletOrderIntent;

/** ADR-018 D4 — intent définitivement rejeté au rejeu, sorti de la file pour
 *  qu'elle continue de se drainer. Registre DURABLE et APPEND-ONLY : aucune
 *  purge automatique, aucun TTL. Un enregistrement ici est un fait en attente
 *  de régularisation manuelle (D6), pas un déchet. */
export interface QuarantinedIntent {
  /** Même clé que l'intent d'origine — le registre reste adressable. */
  id: string;
  intent: OfflineIntent;
  quarantined_at: string;
  /** SQLSTATE / code PostgREST qui a motivé le classement définitif (D2). */
  code: string | null;
  /** Message serveur, conservé tel quel pour la régularisation. */
  reason: string;
}

const DB_NAME = 'breakery-pos-offline';
const STORE = 'outbox';
const QUARANTINE_STORE = 'quarantine';
const LS_KEY = 'pos:offline_outbox';
const LS_QUARANTINE_KEY = 'pos:offline_quarantine';
const SEQ_KEY = 'breakery-offline-intent-seq';

const hasIDB = typeof indexedDB !== 'undefined' && indexedDB !== null;

/** Séquence locale monotone (localStorage) — ordonne le replay par terminal. */
export function nextIntentSeq(storage: Pick<Storage, 'getItem' | 'setItem'> | null = null): number {
  const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (s === null) return Date.now();
  try {
    const next = Number(s.getItem(SEQ_KEY) ?? '0') + 1;
    s.setItem(SEQ_KEY, String(next));
    return next;
  } catch {
    return Date.now();
  }
}

// ── IndexedDB backend ──────────────────────────────────────────────────────

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    // v2 (ADR-018) — ajoute le magasin `quarantine`. La montée de version est
    // additive : un terminal mis à jour avec des ventes en file garde son
    // magasin `outbox` intact (les records sont de l'argent déjà encaissé).
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(QUARANTINE_STORE)) {
        db.createObjectStore(QUARANTINE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexeddb_open_failed'));
  });
  return dbPromise;
}

function idbTx<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
  storeName: string = STORE,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const req = fn(tx.objectStore(storeName));
        tx.oncomplete = () => resolve(req.result);
        tx.onabort = () => reject(tx.error ?? new Error('indexeddb_tx_aborted'));
        tx.onerror = () => reject(tx.error ?? new Error('indexeddb_tx_failed'));
        req.onerror = () => reject(req.error ?? new Error('indexeddb_tx_failed'));
      }),
  );
}

// ── localStorage backend ───────────────────────────────────────────────────

function lsRead(): OfflineIntent[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineIntent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function lsWrite(records: OfflineIntent[]): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(records));
  } catch (err) {
    logger.warn('offline_outbox.ls_write_failed', { err: String(err) });
    throw err;
  }
}

function lsReadQuarantine(): QuarantinedIntent[] {
  try {
    const raw = localStorage.getItem(LS_QUARANTINE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QuarantinedIntent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function lsWriteQuarantine(records: QuarantinedIntent[]): void {
  try {
    localStorage.setItem(LS_QUARANTINE_KEY, JSON.stringify(records));
  } catch (err) {
    logger.warn('offline_quarantine.ls_write_failed', { err: String(err) });
    throw err;
  }
}

// ── Public API (backend-agnostic) ──────────────────────────────────────────

/** Append durable — AVANT le publish bus (spec §4.3 : écrit PUIS publie).
 *  Idempotent sur id. */
export async function enqueueIntent(intent: OfflineIntent): Promise<void> {
  if (hasIDB) {
    await idbTx('readwrite', (s) => s.put(intent));
    notifyOutboxCommitted();
    return;
  }
  const all = lsRead();
  if (all.some((r) => r.id === intent.id)) return;
  all.push(intent);
  lsWrite(all);
  notifyOutboxCommitted();
}

/** Tous les intents en attente, ordre de replay (seq croissante). */
export async function getPendingIntents(): Promise<OfflineIntent[]> {
  const all = hasIDB
    ? await idbTx<OfflineIntent[]>('readonly', (s) => s.getAll() as IDBRequest<OfflineIntent[]>)
    : lsRead();
  return all.sort((a, b) => a.seq - b.seq);
}

/** Drop après ack serveur (rejoué ou replay idempotent). */
export async function removeIntents(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  if (hasIDB) {
    await Promise.all(ids.map((id) => idbTx('readwrite', (s) => s.delete(id))));
    return;
  }
  lsWrite(lsRead().filter((r) => !ids.includes(r.id)));
}

/** Purge des intents d'une commande locale (void AVANT tout replay : la
 *  commande n'a jamais existé en DB, rien à rejouer). Best effort. */
export async function removeIntentsByRoot(rootClientUuid: string): Promise<void> {
  const pending = await getPendingIntents();
  const ids = pending
    .filter((r) => r.kind !== 'tablet_order' && r.root_client_uuid === rootClientUuid)
    .map((r) => r.id);
  await removeIntents(ids);
}

/** Backlog (indicateur UI / panneau hub). */
export async function pendingIntentCount(): Promise<number> {
  if (hasIDB) return idbTx<number>('readonly', (s) => s.count());
  return lsRead().length;
}

// ── Quarantaine (ADR-018) ──────────────────────────────────────────────────

/** Sort des intents de la file vers le registre de quarantaine (D1) : ils ont
 *  été refusés par un garde serveur et le seraient à chaque tentative. L'écrit
 *  précède la suppression de la file — un incident entre les deux laisse un
 *  doublon lisible, jamais un trou. */
export async function quarantineIntents(
  records: { intent: OfflineIntent; code: string | null; reason: string }[],
  now: string = new Date().toISOString(),
): Promise<void> {
  if (records.length === 0) return;
  const rows: QuarantinedIntent[] = records.map(({ intent, code, reason }) => ({
    id: intent.id,
    intent,
    quarantined_at: now,
    code,
    reason,
  }));

  if (hasIDB) {
    await Promise.all(rows.map((r) => idbTx('readwrite', (s) => s.put(r), QUARANTINE_STORE)));
  } else {
    const all = lsReadQuarantine();
    for (const row of rows) {
      if (!all.some((r) => r.id === row.id)) all.push(row);
    }
    lsWriteQuarantine(all);
  }

  await removeIntents(rows.map((r) => r.id));
}

/** Registre de quarantaine, du plus ancien au plus récent. Lecture seule :
 *  aucune API de purge n'existe, c'est volontaire (D4). */
export async function getQuarantinedIntents(): Promise<QuarantinedIntent[]> {
  const all = hasIDB
    ? await idbTx<QuarantinedIntent[]>(
        'readonly',
        (s) => s.getAll() as IDBRequest<QuarantinedIntent[]>,
        QUARANTINE_STORE,
      )
    : lsReadQuarantine();
  return all.sort((a, b) => a.quarantined_at.localeCompare(b.quarantined_at));
}

/** Compteur pour l'alerte caisse (D5). */
export async function quarantinedIntentCount(): Promise<number> {
  if (hasIDB) return idbTx<number>('readonly', (s) => s.count(), QUARANTINE_STORE);
  return lsReadQuarantine().length;
}
