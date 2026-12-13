// apps/backoffice/src/features/assistant/assistantContract.ts
//
// ADR-071 — contrat de l'appel du back-office à l'EF `staff-assistant`.
//
// - Le corps est STRICT : l'EF refuse toute clé inconnue (`invalid_body`). Il
//   ne porte que la conversation, la question et le contexte de l'écran.
// - La session et la clé d'idempotence voyagent en EN-TÊTE, jamais dans le corps.
// - La réponse est validée champ par champ : `Json` ne prouve rien. Une réponse
//   illisible est traitée comme PERDUE (la question a pu être enregistrée), ce
//   qui garde la clé pour que le nouvel essai rejoue au lieu de reposer la question.
//   Même règle pour une panne serveur (5xx) et pour `assistant_busy` : la
//   question a pu rester enregistrée sans réponse.
// - La réponse de l'assistant est du TEXTE BRUT en indonésien : l'écran ne
//   l'interprète jamais (ni HTML, ni markdown).

import { supabase } from '@/lib/supabase.js';
import { useAuthStore } from '@/stores/authStore.js';

export const ASSISTANT_FUNCTION = 'staff-assistant';

// Bornes du serveur (handler de l'EF) : un dépassement y vaut `invalid_body`.
export const MAX_QUESTION_CHARS = 1000;
export const MAX_ROUTE_CHARS = 200;
export const MAX_TITLE_CHARS = 200;
export const MAX_ERRORS = 6;
export const MAX_ERROR_CHARS = 240;

export const ASSISTANT_OUTCOMES = ['answered', 'refused', 'failed'] as const;
export type AssistantOutcome = (typeof ASSISTANT_OUTCOMES)[number];

export type AssistantEntityType = 'purchase_order' | 'expense';

export interface AssistantEntity {
  type: AssistantEntityType;
  id: string;
}

/** Ce que l'écran ouvert transmet avec la question (déjà borné). */
export interface AssistantScreenContext {
  route: string;
  pageTitle: string | null;
  errors: string[];
  entity: AssistantEntity | null;
}

/** Corps envoyé à l'EF : aucune autre clé n'est admise. */
export interface AskBody {
  conversation_id: string;
  question: string;
  route: string;
  page_title?: string;
  errors: string[];
  entity: AssistantEntity | null;
}

export interface AssistantAnswer {
  messageId: string;
  /** Texte brut, en indonésien. */
  answer: string;
  outcome: AssistantOutcome;
  replay: boolean;
}

export function isAssistantOutcome(value: unknown): value is AssistantOutcome {
  return typeof value === 'string' && (ASSISTANT_OUTCOMES as readonly string[]).includes(value);
}

export function buildAskBody(conversationId: string, question: string, screen: AssistantScreenContext): AskBody {
  const body: AskBody = {
    conversation_id: conversationId,
    question: question.trim(),
    route: screen.route,
    errors: screen.errors,
    entity: screen.entity,
  };
  // Un titre vide n'est pas envoyé : le serveur le traiterait comme absent.
  if (screen.pageTitle !== null && screen.pageTitle !== '') body.page_title = screen.pageTitle;
  return body;
}

export function parseAssistantAnswer(data: unknown): AssistantAnswer {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('invalid_response');
  const value = data as Record<string, unknown>;
  if (typeof value.message_id !== 'string' || value.message_id === ''
    || typeof value.answer !== 'string' || !isAssistantOutcome(value.outcome)) {
    throw new Error('invalid_response');
  }
  return { messageId: value.message_id, answer: value.answer, outcome: value.outcome, replay: value.replay === true };
}

export const SESSION_EXPIRED_MESSAGE = 'Your session expired. Sign in again.';
export const ASSISTANT_UNAVAILABLE_MESSAGE = 'The assistant is unavailable right now. Try again in a moment.';

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  rate_limited: 'Too many questions in a minute. Wait a moment and try again.',
  daily_limit_reached: 'Daily question limit reached. Try again tomorrow.',
  conversation_too_long: 'This conversation is full. Start a new conversation.',
  conversation_not_found: 'This conversation is no longer available. Start a new conversation.',
  assistant_busy: 'Your previous question is still being answered. Wait a moment.',
  invalid_body: 'The question could not be sent. Shorten it and try again.',
  question_invalid: 'The question could not be sent. Shorten it and try again.',
};

/**
 * Message anglais d'un refus. Toute réponse 401 est une session à refaire
 * (`session_expired`, `session_not_found`, `active_profile_required`…) ; le
 * reste — réseau, 503, code inconnu — dit que l'assistant est indisponible.
 */
export function assistantErrorMessage(code: string, status: number | null): string {
  if (status === 401 || code === 'session_token_required') return SESSION_EXPIRED_MESSAGE;
  return ERROR_MESSAGES[code] ?? ASSISTANT_UNAVAILABLE_MESSAGE;
}

/**
 * La question a pu rester enregistrée sans réponse : réseau ou réponse perdue
 * (`status` nul), panne serveur (5xx), ou tour encore en cours (`assistant_busy`).
 * Le nouvel essai de la MÊME question doit alors repartir avec la MÊME clé, pour
 * reprendre ou rejouer ce tour au lieu d'en ouvrir un autre.
 */
export function shouldRetainKey(code: string, status: number | null): boolean {
  return status === null || status >= 500 || code === 'assistant_busy';
}

export class AssistantRequestError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    /** Voir `shouldRetainKey` : le nouvel essai garde la même clé. */
    public readonly retainKey: boolean,
  ) {
    super(message);
    this.name = 'AssistantRequestError';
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

/** Pose la question à l'EF. Lève `AssistantRequestError` sur tout échec. */
export async function requestAssistantAnswer(body: AskBody, idempotencyKey: string): Promise<AssistantAnswer> {
  const token = useAuthStore.getState().sessionToken;
  if (!token) {
    throw new AssistantRequestError('session_token_required', SESSION_EXPIRED_MESSAGE, false);
  }
  let response: { data: unknown; error: unknown };
  try {
    response = await supabase.functions.invoke<unknown>(ASSISTANT_FUNCTION, {
      body,
      headers: { 'x-session-token': token, 'x-idempotency-key': idempotencyKey },
    });
  } catch {
    throw new AssistantRequestError('network', ASSISTANT_UNAVAILABLE_MESSAGE, true);
  }
  if (response.error) {
    const { code, status } = await readFunctionError(response.error);
    throw new AssistantRequestError(code, assistantErrorMessage(code, status), shouldRetainKey(code, status));
  }
  try {
    return parseAssistantAnswer(response.data);
  } catch {
    throw new AssistantRequestError('invalid_response', ASSISTANT_UNAVAILABLE_MESSAGE, true);
  }
}
