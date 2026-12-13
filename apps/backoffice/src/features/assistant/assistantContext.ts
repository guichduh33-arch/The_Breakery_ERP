// apps/backoffice/src/features/assistant/assistantContext.ts
//
// ADR-071 — ce que l'écran ouvert transmet avec une question : l'adresse, le
// titre de la page, les derniers messages d'erreur affichés, et la fiche
// ouverte (bon de commande ou dépense). Rien d'autre : le contexte ne peut
// contenir que ce que l'employé voit déjà.
//
// Deux temps, pour être testable sans navigateur :
//   1. `readScreenSnapshot` relève le document et l'historique des toasts ;
//   2. `buildScreenContext` (pure) borne, dédoublonne et tronque.
//
// Jamais la valeur d'un champ de saisie : le texte d'une alerte est lu sur une
// copie dont les champs sont retirés.

import { toast } from 'sonner';
import {
  MAX_ERRORS,
  MAX_ERROR_CHARS,
  MAX_ROUTE_CHARS,
  MAX_TITLE_CHARS,
  type AssistantEntity,
  type AssistantEntityType,
  type AssistantScreenContext,
} from './assistantContract.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

// Les deux fiches que le serveur sait résumer (routes de `routes/index.tsx`).
const ENTITY_ROUTES: readonly { pattern: RegExp; type: AssistantEntityType }[] = [
  { pattern: /^\/backoffice\/purchasing\/purchase-orders\/([^/]+)\/?$/, type: 'purchase_order' },
  { pattern: /^\/backoffice\/expenses\/([^/]+)\/?$/, type: 'expense' },
];

/** La fiche ouverte, seulement avec un identifiant UUID valide. */
export function entityFromPath(pathname: string): AssistantEntity | null {
  for (const { pattern, type } of ENTITY_ROUTES) {
    const id = pattern.exec(pathname)?.[1];
    if (id !== undefined && isUuid(id)) return { type, id: id.toLowerCase() };
  }
  return null;
}

/** Espaces normalisés, puis tronqué à `max` caractères (points de suspension compris). */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  let end = max - 1;
  // Ne pas couper une paire de substitution (émoji, caractère hors BMP).
  const code = flat.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return `${flat.slice(0, end)}…`;
}

export interface ScreenSnapshot {
  pathname: string;
  /** Texte du premier `h1` de la zone principale. */
  heading: string | null;
  documentTitle: string;
  /** Erreurs des toasts, de la plus ancienne à la plus récente. */
  toastErrors: readonly string[];
  /** Alertes de la zone principale, dans l'ordre du document (affichées maintenant). */
  alerts: readonly string[];
}

/**
 * Les erreurs à envoyer : au plus six, chacune tronquée, sans doublon. Les plus
 * récentes sont gardées (les alertes affichées passent après les toasts) et
 * restituées dans l'ordre chronologique.
 */
export function recentErrors(messages: readonly string[]): string[] {
  const kept: string[] = [];
  for (let i = messages.length - 1; i >= 0 && kept.length < MAX_ERRORS; i -= 1) {
    const text = clip(messages[i] ?? '', MAX_ERROR_CHARS);
    if (text !== '' && !kept.includes(text)) kept.push(text);
  }
  return kept.reverse();
}

export function buildScreenContext(snapshot: ScreenSnapshot): AssistantScreenContext {
  const heading = clip(snapshot.heading ?? '', MAX_TITLE_CHARS);
  const title = heading !== '' ? heading : clip(snapshot.documentTitle, MAX_TITLE_CHARS);
  return {
    route: snapshot.pathname.slice(0, MAX_ROUTE_CHARS),
    pageTitle: title === '' ? null : title,
    errors: recentErrors([...snapshot.toastErrors, ...snapshot.alerts]),
    entity: entityFromPath(snapshot.pathname),
  };
}

function plainText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return null;
}

/**
 * Textes des toasts d'erreur de l'historique `sonner` (affichés ou déjà fermés).
 * Seuls un titre et une description en texte sont lus ; un contenu JSX est ignoré.
 * `excluded` : toasts antérieurs à la connexion de l'employé courant.
 */
export function toastErrorTexts(history: readonly unknown[], excluded: ReadonlySet<string | number>): string[] {
  const texts: string[] = [];
  for (const entry of history) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as { id?: unknown; type?: unknown; title?: unknown; description?: unknown };
    if (item.type !== 'error') continue;
    if ((typeof item.id === 'string' || typeof item.id === 'number') && excluded.has(item.id)) continue;
    const parts = [plainText(item.title), plainText(item.description)].filter((p): p is string => p !== null && p.trim() !== '');
    if (parts.length > 0) texts.push(parts.join(' — '));
  }
  return texts;
}

/** Identifiants des toasts déjà connus : la base de comparaison d'un nouvel employé. */
export function currentToastIds(): ReadonlySet<string | number> {
  return new Set(toast.getHistory().map((t) => t.id));
}

const NOT_TEXT = 'input, textarea, select, option, script, style, [aria-hidden="true"], [hidden]';

/**
 * Texte lisible d'un élément, sans la valeur d'aucun champ de saisie. Un
 * ancêtre `aria-hidden` n'est PAS consulté : le panneau d'aide, modal, pose
 * justement `aria-hidden` sur la page qu'il recouvre.
 */
export function readableText(element: Element): string {
  if (element.matches(NOT_TEXT) || element.closest('[hidden]') !== null) return '';
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll(NOT_TEXT).forEach((node) => { node.remove(); });
  return copy.textContent ?? '';
}

export function readScreenSnapshot(
  pathname: string,
  excludedToastIds: ReadonlySet<string | number>,
  doc: Document = document,
  history: readonly unknown[] = toast.getHistory(),
): ScreenSnapshot {
  const main = doc.getElementById('main-content');
  const h1 = main?.querySelector('h1') ?? null;
  const alerts = main === null ? [] : Array.from(main.querySelectorAll('[role="alert"]'), readableText);
  return {
    pathname,
    heading: h1 === null ? null : readableText(h1),
    documentTitle: doc.title,
    toastErrors: toastErrorTexts(history, excludedToastIds),
    alerts,
  };
}
