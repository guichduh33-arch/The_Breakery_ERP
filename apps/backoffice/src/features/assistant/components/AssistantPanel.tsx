// apps/backoffice/src/features/assistant/components/AssistantPanel.tsx
//
// ADR-071 — le panneau d'aide (Sheet latéral). Le contexte de l'écran est
// relevé AU MOMENT de l'envoi : la page reste montée sous le panneau, ses
// alertes et son titre sont encore là.

import { useRef, type FormEvent, type JSX, type KeyboardEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { LifeBuoy, Plus } from 'lucide-react';
import { SheetDescription } from '@breakery/ui';
import { Button, SheetContent, SheetHeader, SheetTitle } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { MAX_QUESTION_CHARS } from '../assistantContract.js';
import { buildScreenContext, readScreenSnapshot } from '../assistantContext.js';
import type { AssistantChat } from '../useAssistantChat.js';
import { AssistantThread } from './AssistantThread.js';

export interface AssistantPanelProps {
  chat: AssistantChat;
}

export function AssistantPanel({ chat }: AssistantPanelProps): JSX.Element {
  const { pathname } = useLocation();
  const input = useRef<HTMLTextAreaElement>(null);
  const canAsk = !chat.pending && chat.draft.trim() !== '';

  const screen = () => buildScreenContext(readScreenSnapshot(pathname, chat.toastFloor));

  function submit(): void {
    if (!canAsk) return;
    void chat.ask(screen());
  }

  function onSubmit(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    submit();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <SheetContent
      side="right"
      className="w-full max-w-md gap-0 sm:max-w-lg"
      data-testid="assistant-panel"
      // Le focus va à la zone de saisie, pas au premier bouton du fil.
      onOpenAutoFocus={(e) => { e.preventDefault(); input.current?.focus(); }}
    >
      <SheetHeader>
        <SheetTitle className="flex items-center gap-2">
          <LifeBuoy className="h-5 w-5 text-text-muted" aria-hidden />
          Help assistant
        </SheetTitle>
        <SheetDescription>Answers are in Indonesian. The assistant cannot change anything.</SheetDescription>
      </SheetHeader>

      <AssistantThread
        turns={chat.turns}
        pending={chat.pending}
        onRetry={(turnId) => { void chat.retry(turnId, screen()); }}
      />

      <form onSubmit={onSubmit} className="space-y-2 border-t border-border-subtle p-5">
        {chat.error !== null && (
          <p role="alert" className="text-sm text-danger-as-text" data-testid="assistant-error">{chat.error}</p>
        )}
        <label htmlFor="assistant-question" className="block text-sm font-medium">Your question</label>
        {/* Les questions sont conservées et lisibles par le super admin. */}
        <p id="assistant-question-hint" className="text-xs text-text-muted" data-testid="assistant-secret-warning">
          Never type a PIN or password here.
        </p>
        <textarea
          id="assistant-question"
          ref={input}
          value={chat.draft}
          maxLength={MAX_QUESTION_CHARS}
          rows={3}
          aria-describedby="assistant-question-hint assistant-question-count"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          onChange={(e) => { chat.setDraft(e.target.value); }}
          onKeyDown={onKeyDown}
          placeholder="What does this error mean?"
          className={`w-full resize-y rounded-md border border-border-strong bg-bg-input p-2 text-sm text-text-primary placeholder:text-text-muted ${FOCUS_RING}`}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span id="assistant-question-count" className="font-data text-xs tabular-nums text-text-muted">
            {chat.draft.length}/{MAX_QUESTION_CHARS}
          </span>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" disabled={chat.pending} onClick={chat.newConversation}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              New conversation
            </Button>
            <Button type="submit" disabled={!canAsk}>Ask</Button>
          </div>
        </div>
      </form>
    </SheetContent>
  );
}
