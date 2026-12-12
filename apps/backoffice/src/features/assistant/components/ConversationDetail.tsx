// apps/backoffice/src/features/assistant/components/ConversationDetail.tsx
//
// ADR-071 — le détail d'une conversation, dans l'ordre d'écriture. Questions et
// réponses en TEXTE BRUT ; le contexte enregistré avec une question (écran,
// résumé serveur) se déplie en JSON indenté, lui aussi en texte brut.

import type { JSX } from 'react';
import { formatDateTimeWita } from '@breakery/utils';
import { Card, CardContent, CardHeader } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { StatusChip, type StatusTone } from '@/components/StatusChip.js';
import type { AssistantOutcome } from '../assistantContract.js';
import { OUTCOME_LABELS, historyErrorText, type ConversationMessage } from '../historyContract.js';
import { useAssistantConversation } from '../hooks/useAssistantHistory.js';

const OUTCOME_TONE: Readonly<Record<AssistantOutcome, StatusTone>> = {
  answered: 'success',
  refused: 'warning',
  failed: 'danger',
};

function Message({ message }: { message: ConversationMessage }): JSX.Element {
  const fromStaff = message.role === 'user';
  return (
    <li className="space-y-1.5" data-testid="assistant-history-message">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
        <span className="font-medium text-text-primary">{fromStaff ? message.author : 'Assistant'}</span>
        <time dateTime={message.createdAt} className="font-data tabular-nums">{formatDateTimeWita(message.createdAt)}</time>
        {message.route !== null && <span className="break-all font-data">{message.route}</span>}
        {message.outcome !== null && (
          <StatusChip tone={OUTCOME_TONE[message.outcome]}>{OUTCOME_LABELS[message.outcome]}</StatusChip>
        )}
      </div>
      <p
        lang={fromStaff ? undefined : 'id'}
        className="whitespace-pre-wrap break-words text-sm text-text-primary"
      >
        {message.content}
      </p>
      {message.context !== null && (
        <details className="text-xs">
          <summary className={`cursor-pointer rounded-sm text-text-secondary ${FOCUS_RING}`}>Context sent</summary>
          <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-surface-inert p-2 font-data text-text-secondary">
            {JSON.stringify(message.context, null, 2)}
          </pre>
        </details>
      )}
    </li>
  );
}

export function ConversationDetail({ conversationId }: { conversationId: string }): JSX.Element {
  const q = useAssistantConversation(conversationId);
  const author = q.data?.find((m) => m.role === 'user')?.author;

  return (
    <Card data-testid="assistant-conversation-detail">
      <CardHeader>
        {/* `CardTitle` rend un h3 : sous le h1 de la page, le niveau suivant est h2. */}
        <h2 className="font-body text-lg font-medium tracking-tight text-text-primary">
          {author === undefined ? 'Conversation' : `Conversation with ${author}`}
        </h2>
      </CardHeader>
      <CardContent>
        {q.isLoading ? (
          <p role="status" className="text-sm text-text-muted">Loading the conversation…</p>
        ) : q.error !== null ? (
          <p role="alert" className="text-sm text-danger-as-text">{historyErrorText(q.error)}</p>
        ) : q.data === undefined || q.data.length === 0 ? (
          <p className="text-sm text-text-secondary">This conversation has no messages.</p>
        ) : (
          <ol className="space-y-5">
            {q.data.map((m) => <Message key={m.id} message={m} />)}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
