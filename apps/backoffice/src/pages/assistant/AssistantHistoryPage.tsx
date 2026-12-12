// apps/backoffice/src/pages/assistant/AssistantHistoryPage.tsx
//
// ADR-071 décision 4 — l'historique de l'assistant du back-office, lisible par
// le super admin seul (garde de rôle dans `routes/index.tsx` ; les RPC refusent
// pareil). La conversation ouverte vit dans l'URL (`?conversation=<uuid>`) : le
// retour arrière et un lien partagé rouvrent le même détail.

import { useCallback, type JSX } from 'react';
import { useSearchParams } from 'react-router-dom';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';
import { PageHeader } from '@/components/PageHeader.js';
import { isUuid } from '@/features/assistant/assistantContext.js';
import { ConversationDetail } from '@/features/assistant/components/ConversationDetail.js';
import { ConversationTable } from '@/features/assistant/components/ConversationTable.js';
import { historyErrorText } from '@/features/assistant/historyContract.js';
import { useAssistantConversations } from '@/features/assistant/hooks/useAssistantHistory.js';

export default function AssistantHistoryPage(): JSX.Element {
  const [params, setParams] = useSearchParams();
  const raw = params.get('conversation');
  const selected = isUuid(raw) ? raw : null;
  const list = useAssistantConversations();
  const rows = list.data?.pages.flat() ?? [];

  const select = useCallback((conversationId: string) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('conversation', conversationId);
      return next;
    });
  }, [setParams]);

  let body: JSX.Element;
  if (list.isPending) {
    body = <p role="status" className="text-sm text-text-muted">Loading conversations…</p>;
  } else if (list.data === undefined) {
    body = (
      <p role="alert" className="text-sm text-danger-as-text" data-testid="assistant-history-error">
        {historyErrorText(list.error)}
      </p>
    );
  } else if (rows.length === 0) {
    body = <p className="text-sm text-text-secondary" data-testid="assistant-history-empty">No questions yet.</p>;
  } else {
    body = (
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-2">
          <ConversationTable
            rows={rows}
            selectedId={selected}
            onSelect={select}
            hasMore={list.hasNextPage}
            loadingMore={list.isFetchingNextPage}
            onLoadMore={() => { void list.fetchNextPage(); }}
          />
          {list.isFetchNextPageError && (
            <p role="alert" className="text-sm text-danger-as-text">{historyErrorText(list.error)}</p>
          )}
        </div>
        {selected !== null && <ConversationDetail conversationId={selected} />}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[13px]">
      <NavBreadcrumb />
      <PageHeader
        title="Assistant history"
        subtitle="Every question staff asked the help assistant, with its answer. Exchanges are kept as asked; only the owner can read them."
      />
      {body}
    </div>
  );
}
