// apps/backoffice/src/features/assistant/components/AssistantThread.tsx
//
// ADR-071 — le fil d'une conversation : la question de l'employé, puis la
// réponse. La réponse est rendue en TEXTE BRUT (`whitespace-pre-wrap`) : jamais
// interprétée comme HTML ni comme markdown. Elle est en indonésien (`lang="id"`).

import { useEffect, useRef, type JSX } from 'react';
import { RotateCcw } from 'lucide-react';
import { cn } from '@breakery/ui';
import { Button } from '@/components/BackofficeUi.js';
import type { AssistantTurn } from '../assistantStore.js';

export interface AssistantThreadProps {
  turns: readonly AssistantTurn[];
  /** Un envoi est en cours : aucun nouvel essai possible. */
  pending: boolean;
  onRetry: (turnId: string) => void;
}

function Answer({ turn, pending, onRetry }: { turn: AssistantTurn; pending: boolean; onRetry: (id: string) => void }): JSX.Element {
  if (turn.state === 'pending') {
    return <p role="status" className="text-sm text-text-muted">Thinking…</p>;
  }
  const failed = turn.state === 'failed';
  return (
    <div
      data-testid="assistant-answer"
      data-outcome={turn.state}
      className={cn(
        'mr-8 rounded-md border bg-bg-elevated px-3 py-2',
        failed ? 'border-danger' : 'border-border-subtle',
      )}
    >
      <p className="text-xs font-medium text-text-muted">Assistant</p>
      <p
        lang="id"
        className={cn(
          'whitespace-pre-wrap break-words text-sm',
          turn.state === 'answered' && 'text-text-primary',
          turn.state === 'refused' && 'text-text-secondary',
          failed && 'text-danger-as-text',
        )}
      >
        {turn.answer}
      </p>
      {failed && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="mt-2"
          disabled={pending}
          onClick={() => { onRetry(turn.id); }}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          Try again
        </Button>
      )}
    </div>
  );
}

export function AssistantThread({ turns, pending, onRetry }: AssistantThreadProps): JSX.Element {
  const scroller = useRef<HTMLDivElement>(null);
  const last = turns[turns.length - 1];

  // Le dernier échange reste visible : on descend à chaque question ou réponse.
  useEffect(() => {
    const el = scroller.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [turns.length, last?.state]);

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
      {turns.length === 0 ? (
        <p className="text-sm text-text-secondary">
          Ask how to use a screen or what an error message means. The page address, its title and
          recent error messages are sent with your question.
        </p>
      ) : (
        <ol aria-label="Conversation" className="space-y-4">
          {turns.map((turn) => (
            <li key={turn.id} className="space-y-2">
              <div className="ml-8 rounded-md bg-surface-4 px-3 py-2">
                <p className="text-xs font-medium text-text-muted">You</p>
                <p className="whitespace-pre-wrap break-words text-sm text-text-primary">{turn.question}</p>
              </div>
              <Answer turn={turn} pending={pending} onRetry={onRetry} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
