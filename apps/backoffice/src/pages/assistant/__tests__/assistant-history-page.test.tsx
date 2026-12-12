// ADR-071 décision 4 — la page « Assistant history » : liste, détail en texte
// brut, pagination par la dernière activité, états vide et d'erreur.

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc, functions: { invoke: vi.fn() } } }));
vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));

import AssistantHistoryPage from '../AssistantHistoryPage.js';

const CONV = '00000000-0000-4000-8000-00000000c0a1';
const row = (i: number, over: Record<string, unknown> = {}) => ({
  conversation_id: i === 0 ? CONV : `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  author: `Staff ${i}`, author_role: 'CASHIER',
  started_at: '2026-12-12T00:00:00+00:00', last_at: `2026-12-11T${String(23 - (i % 24)).padStart(2, '0')}:00:00.123456+00:00`,
  questions: 2, refused: 1, failed: i === 0 ? 1 : 0, first_question: `Question ${i}`, ...over,
});
const messages = [
  { id: 'm-1', role: 'user', content: 'Kenapa <b>x</b>?', outcome: null, route: '/backoffice/expenses',
    context: { client: { route: '/backoffice/expenses', errors: ['Approval required'] } },
    created_at: '2026-12-12T01:00:00+00:00', author: 'Staff 0' },
  { id: 'm-2', role: 'assistant', content: 'Jawaban <i>polos</i>\nbaris dua', outcome: 'refused', route: null,
    context: null, created_at: '2026-12-12T01:00:05+00:00', author: 'Staff 0' },
];

function Location() {
  const { search } = useLocation();
  return <output data-testid="location">{search}</output>;
}

function renderPage(search = '') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/backoffice/assistant-history${search}`]}>
        <Routes>
          <Route path="/backoffice/assistant-history" element={<><AssistantHistoryPage /><Location /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const listCalls = () => rpc.mock.calls.filter(([fn]) => fn === 'list_staff_assistant_conversations_v1');

beforeEach(() => {
  rpc.mockReset();
  resetFinancialSession();
});

describe('assistant history page', () => {
  it('liste les conversations, de la plus récente à la plus ancienne', async () => {
    rpc.mockResolvedValue({ data: [row(0), row(1)], error: null });
    renderPage();
    expect(screen.getByRole('heading', { name: 'Assistant history', level: 1 })).toBeInTheDocument();
    const table = await screen.findByTestId('assistant-conversations');
    expect(within(table).getByText('Staff 0')).toBeInTheDocument();
    expect(within(table).getAllByText('Cashier')).toHaveLength(2);
    expect(within(table).getByRole('button', { name: 'Question 1' })).toBeInTheDocument();
    expect(listCalls()).toEqual([['list_staff_assistant_conversations_v1', { p_limit: 50 }]]);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('ouvre le détail : messages dans l\'ordre, texte brut, issue et contexte', async () => {
    rpc.mockImplementation((fn: string) => Promise.resolve(fn === 'get_staff_assistant_conversation_v1'
      ? { data: messages, error: null } : { data: [row(0)], error: null }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Question 0' }));
    expect(screen.getByTestId('location')).toHaveTextContent(`?conversation=${CONV}`);
    const detail = await screen.findByTestId('assistant-conversation-detail');
    await waitFor(() => { expect(within(detail).getAllByTestId('assistant-history-message')).toHaveLength(2); });
    expect(rpc).toHaveBeenCalledWith('get_staff_assistant_conversation_v1', { p_conversation_id: CONV });
    const [question, reply] = within(detail).getAllByTestId('assistant-history-message');
    expect(question).toHaveTextContent('Kenapa <b>x</b>?');
    expect(question).toHaveTextContent('/backoffice/expenses');
    expect(reply).toHaveTextContent('Jawaban <i>polos</i>');
    expect(reply).toHaveTextContent('Refused');
    expect(detail.querySelector('b, i')).toBeNull();
    const context = within(question!).getByText('Context sent').closest('details');
    expect(context?.querySelector('pre')?.textContent).toBe(JSON.stringify(messages[0]?.context, null, 2));
    expect(within(reply!).queryByText('Context sent')).toBeNull();
  });

  it('rouvre le détail depuis l\'URL', async () => {
    rpc.mockImplementation((fn: string) => Promise.resolve(fn === 'get_staff_assistant_conversation_v1'
      ? { data: messages, error: null } : { data: [row(0)], error: null }));
    renderPage(`?conversation=${CONV}`);
    expect(await screen.findByRole('heading', { name: 'Conversation with Staff 0', level: 2 })).toBeInTheDocument();
  });

  it('« Load more » demande la page suivante avant la dernière activité affichée', async () => {
    const first = Array.from({ length: 50 }, (_, i) => row(i));
    rpc.mockResolvedValueOnce({ data: first, error: null })
      .mockResolvedValueOnce({ data: [row(60, { first_question: 'Older question' })], error: null });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('button', { name: 'Older question' })).toBeInTheDocument();
    expect(listCalls()[1]).toEqual(['list_staff_assistant_conversations_v1', { p_limit: 50, p_before: first[49]?.last_at }]);
    expect(screen.getByRole('button', { name: 'Question 0' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('dit qu\'il n\'y a encore aucune question', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    renderPage();
    expect(await screen.findByTestId('assistant-history-empty')).toHaveTextContent('No questions yet.');
  });

  it.each([
    [{ data: null, error: { code: '42501', message: 'super_admin_only' } }, 'Only the owner can read the assistant history.'],
    [{ data: null, error: { code: '08006', message: 'connection failure' } }, 'Assistant history could not be loaded.'],
    [{ data: { unexpected: true }, error: null }, 'Assistant history could not be loaded.'],
  ])('affiche une erreur de chargement (%#)', async (response, text) => {
    rpc.mockResolvedValue(response);
    renderPage();
    expect(await screen.findByTestId('assistant-history-error')).toHaveTextContent(text);
  });
});
