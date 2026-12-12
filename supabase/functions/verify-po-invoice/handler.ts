// ADR-070 — Contrat injectable de l'EF verify-po-invoice : tests sans Deno ni réseau.
// Ordre : session PIN → limite de débit → instantané du bon (RPC, droits compris)
// → téléchargement de la facture → lecture → verdict pur → enregistrement (RPC).
import { evaluateInvoice, parseSnapshot, type Evaluation, type OrderSnapshot } from './evaluate.ts';
import type { MediaType, ReadResult } from './reader.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RpcResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

export interface VerifyDependencies {
  cors: (req: Request) => Response | null;
  json: (body: unknown, status?: number) => Response;
  session: (req: Request) => Promise<{ sessionId: string } | Response>;
  rateLimit: (req: Request, sessionId: string) => Promise<Response | null>;
  begin: (args: Record<string, unknown>) => Promise<RpcResult>;
  download: (path: string) => Promise<Uint8Array | null>;
  read: (bytes: Uint8Array, mediaType: MediaType, order: OrderSnapshot) => Promise<ReadResult>;
  record: (args: Record<string, unknown>) => Promise<RpcResult>;
}

// Messages renvoyés tels quels au back-office : états métier connus.
const KNOWN_STATES = new Set(['po_not_found', 'invoice_not_found', 'invoice_check_not_applicable',
  'po_cancelled', 'invoice_check_key_conflict', 'po_changed', 'invoice_changed',
  'invoice_already_verified']);

// La base refuse au-delà de 200 écarts : les premiers suffisent à la revue.
const MAX_FINDINGS = 200;

// Erreur transitoire (connexion, ressources, délai, sérialisation) : rien
// n'est conclu sur le bon, le client réessaie.
function transient(code: string | undefined): boolean {
  return !code || /^(08|40|53|57)/.test(code);
}

const REVIEW_TEXT = {
  order_locked: 'Review needed. The invoice differs from the order, which can no longer be edited (goods received or payment recorded).',
  edit_permission_required: 'Review needed. The invoice differs from the order, and you are not allowed to edit orders.',
  analysis_failed: 'Review needed. The corrections read from the invoice could not be applied; check the order against the invoice.',
} as const;

// Une correction refusée par une règle du bon (verrou, droit retiré entre-temps,
// montant hors bornes) laisse la transaction annulée et la même clé libre : le
// contrôle s'enregistre alors à revoir. Un état connu, une session expirée ou
// une erreur transitoire remontent tels quels.
function correctionFallback(error: { code?: string; message?: string }): keyof typeof REVIEW_TEXT | null {
  const message = error.message ?? '';
  if (transient(error.code) || error.code === 'PT401' || error.code === 'PT409' || KNOWN_STATES.has(message)) {
    return null;
  }
  if (error.code === '42501') {
    return message.startsWith('permission_denied: purchasing.po.edit') ? 'edit_permission_required' : null;
  }
  return message.startsWith('po_locked') ? 'order_locked' : 'analysis_failed';
}

function rpcError(deps: VerifyDependencies, error: { code?: string; message?: string }): Response {
  const message = error.message ?? '';
  if (error.code === 'PT401') return deps.json({ error: 'session_expired' }, 401);
  if (error.code === '42501') return deps.json({ error: 'permission_denied' }, 403);
  if (error.code === 'P0002' && KNOWN_STATES.has(message)) return deps.json({ error: message }, 404);
  if ((error.code === 'PT409' || error.code === '22023') && KNOWN_STATES.has(message)) {
    return deps.json({ error: message }, 409);
  }
  console.error('[verify-po-invoice] rpc', error.code);
  return deps.json({ error: 'verification_unavailable' }, 503);
}

export function mediaTypeOf(path: string): MediaType | null {
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  return null;
}

const FAILURE_TEXT = {
  service_unavailable: 'The invoice checker is unavailable right now. Try again in a moment.',
  analysis_failed: 'The invoice could not be analysed. Try again, or upload a clearer copy.',
  document_rejected: 'The invoice file could not be processed. Upload a sharper, smaller photo or the original PDF.',
} as const;

// Un fichier refusé par le lecteur se redépose : il compte comme illisible.
export function failureEvaluation(result: Extract<ReadResult, { ok: false }>): Evaluation {
  return { status: result.failure === 'document_rejected' ? 'illegible' : 'failed',
    reasons: [result.failure], message: FAILURE_TEXT[result.failure], findings: [], corrections: null };
}

export async function handleVerifyInvoice(req: Request, deps: VerifyDependencies): Promise<Response> {
  const cors = deps.cors(req);
  if (cors) return cors;
  if (req.method !== 'POST') return deps.json({ error: 'method_not_allowed' }, 405);
  const session = await deps.session(req);
  if (session instanceof Response) return session;
  const limited = await deps.rateLimit(req, session.sessionId);
  if (limited) return limited;
  const key = req.headers.get('x-idempotency-key');
  if (!key || !UUID.test(key)) return deps.json({ error: 'invalid_idempotency_key' }, 400);
  let body: unknown;
  try { body = await req.json(); } catch { return deps.json({ error: 'invalid_json' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1
    || !('po_id' in body) || typeof body.po_id !== 'string' || !UUID.test(body.po_id)) {
    return deps.json({ error: 'invalid_body' }, 400);
  }
  const ids = { p_session_id: session.sessionId, p_po_id: body.po_id, p_idempotency_key: key };

  const begun = await deps.begin(ids);
  if (begun.error) return rpcError(deps, begun.error);
  const started = begun.data as { replay?: unknown; snapshot?: unknown } | null;
  if (started?.replay) return deps.json(started.replay);
  const order = parseSnapshot(started?.snapshot);
  if (!order) return deps.json({ error: 'verification_unavailable' }, 503);
  const mediaType = mediaTypeOf(order.invoice_path);
  if (!mediaType) return deps.json({ error: 'invoice_not_found' }, 404);

  const bytes = await deps.download(order.invoice_path);
  if (!bytes) return deps.json({ error: 'invoice_unavailable' }, 503);
  const read = await deps.read(bytes, mediaType, order);
  if (!read.ok) console.error('[verify-po-invoice] read', read.failure, read.detail);
  const evaluation = read.ok ? evaluateInvoice(order, read.extraction) : failureEvaluation(read);

  const recordArgs = (result: Evaluation) => ({ ...ids, p_invoice_path: order.invoice_path,
    p_fingerprint: order.fingerprint, p_status: result.status, p_reasons: result.reasons,
    p_message: result.message, p_findings: result.findings.slice(0, MAX_FINDINGS),
    p_corrections: result.corrections,
    p_extraction: read.ok ? read.extraction : null, p_model: read.ok ? read.model : null });

  let saved = await deps.record(recordArgs(evaluation));
  const fallback = saved.error && evaluation.status === 'corrected' ? correctionFallback(saved.error) : null;
  if (saved.error && fallback) {
    console.error('[verify-po-invoice] correction rejected', saved.error.code);
    saved = await deps.record(recordArgs({ ...evaluation, status: 'needs_review', reasons: [fallback],
      corrections: null, message: REVIEW_TEXT[fallback] }));
  }
  if (saved.error) return rpcError(deps, saved.error);
  return deps.json(saved.data);
}
