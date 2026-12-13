// apps/backoffice/src/features/assistant/components/ConversationTable.tsx
//
// ADR-071 — la liste des conversations de l'assistant, de la plus récente à la
// plus ancienne. La première question ouvre le détail (un bouton : la ligne
// entière n'est pas atteignable au clavier).

import type { JSX } from 'react';
import { formatDateTimeShortWita } from '@breakery/utils';
import { Button, DataTable } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { roleLabel } from '@/lib/roleLabels.js';
import type { DataTableColumn } from '@breakery/ui';
import type { ConversationSummary } from '../historyContract.js';

export interface ConversationTableProps {
  rows: readonly ConversationSummary[];
  selectedId: string | null;
  onSelect: (conversationId: string) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}

export function ConversationTable({
  rows, selectedId, onSelect, hasMore, loadingMore, onLoadMore,
}: ConversationTableProps): JSX.Element {
  const columns: DataTableColumn<ConversationSummary>[] = [
    {
      id: 'last',
      header: 'Last activity',
      minWidth: '140px',
      render: (r) => (
        <time dateTime={r.lastAt} className="font-data tabular-nums">{formatDateTimeShortWita(r.lastAt)}</time>
      ),
    },
    {
      id: 'staff',
      header: 'Staff',
      minWidth: '140px',
      render: (r) => (
        <span className="flex flex-col">
          <span className="text-text-primary">{r.author}</span>
          <span className="text-xs text-text-muted">{roleLabel(r.authorRole)}</span>
        </span>
      ),
    },
    { id: 'questions', header: 'Questions', align: 'right', render: (r) => <span className="font-data tabular-nums">{r.questions}</span> },
    { id: 'refused', header: 'Refused', align: 'right', render: (r) => <span className="font-data tabular-nums">{r.refused}</span> },
    {
      id: 'failed',
      header: 'Failed',
      align: 'right',
      render: (r) => (
        <span className={r.failed > 0 ? 'font-data tabular-nums text-danger-as-text' : 'font-data tabular-nums'}>{r.failed}</span>
      ),
    },
    {
      id: 'first',
      header: 'First question',
      minWidth: '220px',
      render: (r) => (
        <button
          type="button"
          onClick={() => { onSelect(r.conversationId); }}
          aria-current={r.conversationId === selectedId ? 'true' : undefined}
          className={`line-clamp-2 rounded-sm text-left text-text-primary underline-offset-2 hover:underline ${FOCUS_RING}`}
        >
          {r.firstQuestion === '' ? 'Open conversation' : r.firstQuestion}
        </button>
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowKey={(r) => r.conversationId}
      rowClassName={(r) => (r.conversationId === selectedId ? 'bg-surface-4' : undefined)}
      caption="Assistant conversations: last activity, staff, questions, refused, failed, first question"
      data-testid="assistant-conversations"
      footer={hasMore ? (
        <div className="flex justify-center p-2">
          <Button type="button" variant="secondary" disabled={loadingMore} onClick={onLoadMore}>
            {loadingMore ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      ) : undefined}
    />
  );
}
