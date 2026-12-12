// apps/backoffice/src/features/assistant/historyContract.ts
//
// ADR-071 décision 4 — l'historique des échanges, lisible par le super admin
// seul. Les deux RPC rendent du `Json` : la forme est vérifiée ici, champ par
// champ. Une ligne d'une autre forme fait échouer la lecture plutôt que d'être
// affichée à moitié : la pagination repose sur la date de la dernière ligne.

import { isAssistantOutcome, type AssistantOutcome } from './assistantContract.js';

export interface ConversationSummary {
  conversationId: string;
  author: string;
  authorRole: string;
  startedAt: string;
  /** Curseur de pagination : renvoyé tel quel (précision de la base). */
  lastAt: string;
  questions: number;
  refused: number;
  failed: number;
  firstQuestion: string;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  outcome: AssistantOutcome | null;
  route: string | null;
  /** Contexte enregistré avec la question (JSON libre) ; `null` pour une réponse. */
  context: unknown;
  createdAt: string;
  author: string;
}

export class HistoryLoadError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'HistoryLoadError';
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isTimestamp(v: unknown): v is string {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v));
}

function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function invalid(): never {
  throw new HistoryLoadError('invalid_response', 'invalid_response');
}

function parseSummary(row: unknown): ConversationSummary {
  if (!isRecord(row)) return invalid();
  const { conversation_id: id, author, author_role: role, started_at: startedAt, last_at: lastAt,
    questions, refused, failed, first_question: first } = row;
  if (typeof id !== 'string' || typeof author !== 'string' || typeof role !== 'string'
    || !isTimestamp(startedAt) || !isTimestamp(lastAt)
    || !isCount(questions) || !isCount(refused) || !isCount(failed)
    || (first !== null && typeof first !== 'string')) {
    return invalid();
  }
  return {
    conversationId: id, author, authorRole: role, startedAt, lastAt,
    questions, refused, failed, firstQuestion: first ?? '',
  };
}

export function parseConversationList(data: unknown): ConversationSummary[] {
  if (!Array.isArray(data)) return invalid();
  return data.map(parseSummary);
}

function parseMessage(row: unknown): ConversationMessage {
  if (!isRecord(row)) return invalid();
  const { id, role, content, outcome, route, context, created_at: createdAt, author } = row;
  if (typeof id !== 'string' || (role !== 'user' && role !== 'assistant') || typeof content !== 'string'
    || (outcome !== null && !isAssistantOutcome(outcome))
    || (route !== null && typeof route !== 'string')
    || !isTimestamp(createdAt) || typeof author !== 'string') {
    return invalid();
  }
  return { id, role, content, outcome, route, context: context ?? null, createdAt, author };
}

export function parseConversationMessages(data: unknown): ConversationMessage[] {
  if (!Array.isArray(data)) return invalid();
  return data.map(parseMessage);
}

/** Le refus du serveur (42501 `super_admin_only`) se dit clairement ; le reste non. */
export function historyErrorText(error: unknown): string {
  const code = error instanceof HistoryLoadError ? error.code : '';
  const message = error instanceof Error ? error.message : '';
  if (code === '42501' || message === 'super_admin_only') {
    return 'Only the owner can read the assistant history.';
  }
  return 'Assistant history could not be loaded.';
}

export const OUTCOME_LABELS: Readonly<Record<AssistantOutcome, string>> = {
  answered: 'Answered',
  refused: 'Refused',
  failed: 'Failed',
};
