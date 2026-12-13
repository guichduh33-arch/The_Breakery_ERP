// ADR-071 — Contrat injectable de l'EF staff-assistant : tests sans Deno ni réseau.
// Ordre : session PIN → limite de débit → corps → ouverture du tour (RPC : contexte
// serveur, historique, rejeu) → modèle → enregistrement de la réponse (RPC).
// Une réponse non enregistrée n'est jamais montrée : l'historique du propriétaire
// contient tout ce que l'assistant a dit.
import type { AskInput, AskResult, HistoryTurn } from './assistant.ts';
import { maskSecrets, stripControls } from './redact.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BODY_KEYS = new Set(['conversation_id', 'question', 'route', 'page_title', 'errors', 'entity']);
const ENTITY_TYPES = new Set(['purchase_order', 'expense']);
// Bornes choisies pour que le contexte client, même entièrement échappé en JSON,
// reste sous les 4000 caractères acceptés par la base.
export const MAX_QUESTION_CHARS = 1000;
export const MAX_ERRORS = 6;
export const MAX_ERROR_CHARS = 240;
const MAX_ROUTE_CHARS = 200;
const MAX_TITLE_CHARS = 200;
// Corps complet : large au-dessus d'un corps légitime (environ 3000 caractères).
export const MAX_BODY_CHARS = 16_000;

export interface RpcResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

export interface AssistantDependencies {
  cors: (req: Request) => Response | null;
  json: (body: unknown, status?: number) => Response;
  session: (req: Request) => Promise<{ sessionId: string } | Response>;
  rateLimit: (req: Request, sessionId: string) => Promise<Response | null>;
  begin: (args: Record<string, unknown>) => Promise<RpcResult>;
  ask: (input: AskInput) => Promise<AskResult>;
  record: (args: Record<string, unknown>) => Promise<RpcResult>;
}

export interface AssistantBody {
  conversationId: string;
  question: string;
  route: string | null;
  pageTitle: string | null;
  errors: string[];
  entity: { type: string; id: string } | null;
}

// Un texte masqué peut s'allonger (« [hidden] ») : il est recoupé à sa borne,
// que la base vérifie de nouveau.
function masked(text: string, max: number): string {
  return maskSecrets(text).slice(0, max).trim();
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const text = stripControls(value, false).trim();
  if (text.length > max) return undefined;
  return text || null;
}

// Corps strict : clés connues, tailles bornées. `undefined` = refus.
// Texte libre : caractères de contrôle retirés ; question et messages d'erreur
// masqués (PIN, mot de passe, jeton), car ils sont conservés et relus.
export function parseBody(body: unknown): AssistantBody | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const value = body as Record<string, unknown>;
  if (Object.keys(value).some((key) => !BODY_KEYS.has(key))) return undefined;
  if (typeof value.conversation_id !== 'string' || !UUID.test(value.conversation_id)) return undefined;
  if (typeof value.question !== 'string') return undefined;
  const typed = stripControls(value.question, true).trim();
  if (typed.length > MAX_QUESTION_CHARS) return undefined;
  const question = masked(typed, MAX_QUESTION_CHARS);
  if (!question) return undefined;
  const route = optionalText(value.route, MAX_ROUTE_CHARS);
  const pageTitle = optionalText(value.page_title, MAX_TITLE_CHARS);
  if (route === undefined || pageTitle === undefined) return undefined;
  let errors: string[] = [];
  if (value.errors !== undefined && value.errors !== null) {
    if (!Array.isArray(value.errors) || value.errors.length > MAX_ERRORS) return undefined;
    if (value.errors.some((item) => typeof item !== 'string' || item.length > MAX_ERROR_CHARS)) return undefined;
    errors = (value.errors as string[])
      .map((item) => masked(stripControls(item, false), MAX_ERROR_CHARS)).filter(Boolean);
  }
  let entity: AssistantBody['entity'] = null;
  if (value.entity !== undefined && value.entity !== null) {
    const raw = value.entity;
    if (typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const { type, id, ...rest } = raw as Record<string, unknown>;
    if (Object.keys(rest).length || typeof type !== 'string' || !ENTITY_TYPES.has(type)
      || typeof id !== 'string' || !UUID.test(id)) return undefined;
    entity = { type, id };
  }
  return { conversationId: value.conversation_id, question, route, pageTitle, errors, entity };
}

// Messages renvoyés tels quels au back-office : états connus du tour.
const KNOWN_STATES: Record<string, number> = {
  question_invalid: 400,
  invalid_request: 400,
  assistant_key_conflict: 409,
  conversation_not_found: 404,
  conversation_too_long: 409,
  daily_limit_reached: 429,
  assistant_busy: 409,
  message_not_found: 404,
};

function rpcError(deps: AssistantDependencies, error: { code?: string; message?: string }): Response {
  const message = error.message ?? '';
  if (error.code === 'PT401') return deps.json({ error: 'session_expired' }, 401);
  if (error.code === '42501') return deps.json({ error: 'permission_denied' }, 403);
  if (['22023', 'P0001', 'P0002'].includes(error.code ?? '') && message in KNOWN_STATES) {
    return deps.json({ error: message }, KNOWN_STATES[message]);
  }
  console.error('[staff-assistant] rpc', error.code);
  return deps.json({ error: 'assistant_unavailable' }, 503);
}

function historyOf(value: unknown): HistoryTurn[] {
  if (!Array.isArray(value)) return [];
  return value.filter((turn): turn is HistoryTurn => !!turn && typeof turn === 'object'
    && typeof (turn as HistoryTurn).question === 'string' && typeof (turn as HistoryTurn).answer === 'string');
}

export async function handleStaffAssistant(req: Request, deps: AssistantDependencies): Promise<Response> {
  const cors = deps.cors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return deps.json({ error: 'method_not_allowed' }, 405);
  const session = await deps.session(req);
  if (session instanceof Response) return session;
  const limited = await deps.rateLimit(req, session.sessionId);
  if (limited) return limited;
  const key = req.headers.get('x-idempotency-key');
  if (!key || !UUID.test(key)) return deps.json({ error: 'invalid_idempotency_key' }, 400);
  // Taille plafonnée avant toute lecture JSON : l'en-tête d'abord, le texte ensuite.
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_CHARS * 4) return deps.json({ error: 'payload_too_large' }, 413);
  let text: string;
  try { text = await req.text(); } catch { return deps.json({ error: 'invalid_json' }, 400); }
  if (text.length > MAX_BODY_CHARS) return deps.json({ error: 'payload_too_large' }, 413);
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return deps.json({ error: 'invalid_json' }, 400); }
  const body = parseBody(raw);
  if (!body) return deps.json({ error: 'invalid_body' }, 400);

  // L'identité vient de la session vérifiée, jamais du corps.
  const begun = await deps.begin({ p_session_id: session.sessionId, p_conversation_id: body.conversationId,
    p_idempotency_key: key, p_question: body.question, p_route: body.route,
    p_client_context: { route: body.route, page_title: body.pageTitle, errors: body.errors },
    p_entity_type: body.entity?.type ?? null, p_entity_id: body.entity?.id ?? null });
  if (begun.error) return rpcError(deps, begun.error);
  const turn = begun.data as { replay?: unknown; message_id?: unknown; answer?: unknown; outcome?: unknown;
    context?: unknown; history?: unknown } | null;
  if (!turn || typeof turn.message_id !== 'string') return deps.json({ error: 'assistant_unavailable' }, 503);
  if (turn.replay === true) {
    return deps.json({ message_id: turn.message_id, answer: turn.answer, outcome: turn.outcome, replay: true });
  }

  const result = await deps.ask({ question: body.question, context: turn.context ?? null,
    history: historyOf(turn.history) });
  if (result.detail && result.outcome === 'failed') console.error('[staff-assistant] ask', result.detail);

  const saved = await deps.record({ p_session_id: session.sessionId, p_message_id: turn.message_id,
    p_content: result.answer, p_outcome: result.outcome, p_model: result.model, p_usage: result.usage });
  if (saved.error) return rpcError(deps, saved.error);
  const stored = saved.data as { answer?: unknown; outcome?: unknown; replay?: unknown } | null;
  return deps.json({ message_id: turn.message_id, answer: stored?.answer ?? result.answer,
    outcome: stored?.outcome ?? result.outcome, replay: stored?.replay === true });
}
