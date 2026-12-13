// ADR-071 décision 4 — forme des deux RPC d'historique, vérifiée avant affichage.

import { describe, expect, it } from 'vitest';
import {
  HistoryLoadError,
  historyErrorText,
  parseConversationList,
  parseConversationMessages,
} from '../historyContract.js';

const summary = (over: Record<string, unknown> = {}) => ({
  conversation_id: 'c-1', author: 'Ayu', author_role: 'CASHIER',
  started_at: '2026-12-12T08:00:00.123456+08:00', last_at: '2026-12-12T08:05:00.654321+08:00',
  questions: 2, refused: 1, failed: 0, first_question: 'Bagaimana?', ...over,
});
const message = (over: Record<string, unknown> = {}) => ({
  id: 'm-1', role: 'user', content: 'Why?', outcome: null, route: '/backoffice',
  context: { client: { route: '/backoffice' } }, created_at: '2026-12-12T08:00:00+08:00', author: 'Ayu', ...over,
});

describe('liste des conversations', () => {
  it('garde le curseur tel que la base l\'a rendu', () => {
    expect(parseConversationList([summary()])).toEqual([{
      conversationId: 'c-1', author: 'Ayu', authorRole: 'CASHIER',
      startedAt: '2026-12-12T08:00:00.123456+08:00', lastAt: '2026-12-12T08:05:00.654321+08:00',
      questions: 2, refused: 1, failed: 0, firstQuestion: 'Bagaimana?',
    }]);
    expect(parseConversationList([summary({ first_question: null })])[0]?.firstQuestion).toBe('');
    expect(parseConversationList([])).toEqual([]);
  });

  it.each([
    [{ rows: [] }],
    [[summary({ questions: '2' })]],
    [[summary({ refused: -1 })]],
    [[summary({ last_at: 'yesterday' })]],
    [[summary({ author: null })]],
    [[null]],
  ])('refuse une autre forme (%#)', (data) => {
    expect(() => parseConversationList(data)).toThrow(HistoryLoadError);
  });
});

describe('messages d\'une conversation', () => {
  it('lit questions et réponses, contexte libre', () => {
    const rows = parseConversationMessages([
      message(),
      message({ id: 'm-2', role: 'assistant', content: '<b>x</b>', outcome: 'refused', route: null, context: null }),
    ]);
    expect(rows.map((r) => [r.role, r.outcome, r.route, r.context])).toEqual([
      ['user', null, '/backoffice', { client: { route: '/backoffice' } }],
      ['assistant', 'refused', null, null],
    ]);
    expect(rows[1]?.content).toBe('<b>x</b>');
  });

  it.each([
    [[message({ role: 'system' })]],
    [[message({ outcome: 'ok' })]],
    [[message({ route: 3 })]],
    [[message({ created_at: null })]],
    [{}],
  ])('refuse une autre forme (%#)', (data) => {
    expect(() => parseConversationMessages(data)).toThrow(HistoryLoadError);
  });
});

describe('message d\'erreur', () => {
  it('nomme le refus du propriétaire, reste générique sinon', () => {
    expect(historyErrorText(new HistoryLoadError('42501', 'super_admin_only'))).toBe('Only the owner can read the assistant history.');
    expect(historyErrorText(new HistoryLoadError('PGRST', 'boom'))).toBe('Assistant history could not be loaded.');
    expect(historyErrorText(null)).toBe('Assistant history could not be loaded.');
  });
});
