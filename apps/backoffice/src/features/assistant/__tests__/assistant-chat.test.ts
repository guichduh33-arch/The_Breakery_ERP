// ADR-071 — la conversation du panneau d'aide : une question à la fois, clé
// d'idempotence gardée seulement quand la question a pu rester enregistrée sans
// réponse (réponse perdue, panne serveur, tour en cours), nouvel essai d'un
// échec avec une nouvelle clé, réinitialisation au changement de profil.

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, financialTestAuth, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: vi.fn(), functions: { invoke } } }));
vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));

import type { AssistantScreenContext } from '../assistantContract.js';
import { syncAssistantOwner } from '../assistantStore.js';
import { useAssistantChat } from '../useAssistantChat.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SCREEN: AssistantScreenContext = { route: '/backoffice/expenses', pageTitle: 'Expenses', errors: [], entity: null };
const answer = (outcome: string, text = 'Jawaban') => ({ data: { message_id: 'm-1', answer: text, outcome, replay: false }, error: null });
const httpError = (status: number, error: string) => ({ data: null, error: { context: Response.json({ error }, { status }) } });

interface Call { body: Record<string, unknown>; headers: Record<string, string> }
const call = (i: number): Call => (invoke.mock.calls[i] as [string, Call])[1];
const keyOf = (i: number): string => call(i).headers['x-idempotency-key'] ?? '';

function mount() {
  return renderHook(() => useAssistantChat());
}

async function ask(view: ReturnType<typeof mount>, question: string) {
  act(() => { view.result.current.setDraft(question); });
  await act(async () => { await view.result.current.ask(SCREEN); });
}

beforeEach(() => {
  invoke.mockReset();
  resetFinancialSession();
  // Deux bascules : un magasin neuf, quel que soit l'état laissé par le test précédent.
  syncAssistantOwner('reset');
  syncAssistantOwner(null);
});

describe('envoi', () => {
  it('pose la question avec le contexte de l\'écran et affiche la réponse', async () => {
    invoke.mockResolvedValue(answer('answered', 'Pilih pemasok dulu.'));
    const view = mount();
    await ask(view, '  How do I receive?  ');
    expect(invoke).toHaveBeenCalledOnce();
    expect(call(0).body).toEqual({
      conversation_id: expect.stringMatching(UUID) as unknown,
      question: 'How do I receive?',
      route: '/backoffice/expenses',
      page_title: 'Expenses',
      errors: [],
      entity: null,
    });
    expect(Object.keys(call(0).headers).sort()).toEqual(['x-idempotency-key', 'x-session-token']);
    expect(keyOf(0)).toMatch(UUID);
    expect(view.result.current.turns).toEqual([
      { id: expect.any(String) as unknown, question: 'How do I receive?', state: 'answered', answer: 'Pilih pemasok dulu.' },
    ]);
    expect(view.result.current.draft).toBe('');
    expect(view.result.current.pending).toBe(false);
  });

  it('n\'envoie qu\'une question à la fois', async () => {
    const gate = deferred<unknown>();
    invoke.mockReturnValueOnce(gate.promise);
    const view = mount();
    act(() => { view.result.current.setDraft('First'); });
    let first!: Promise<void>;
    act(() => { first = view.result.current.ask(SCREEN); });
    expect(view.result.current.pending).toBe(true);
    await ask(view, 'Second');
    expect(invoke).toHaveBeenCalledOnce();
    await act(async () => { gate.resolve(answer('answered')); await first; });
    expect(view.result.current.turns.map((t) => t.question)).toEqual(['First']);
    expect(view.result.current.draft).toBe('Second');
  });

  it('n\'envoie pas une question vide', async () => {
    const view = mount();
    await ask(view, '   ');
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('idempotence', () => {
  it('garde la clé après une réponse perdue, puis l\'abandonne après une réponse', async () => {
    invoke.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const view = mount();
    await ask(view, 'Why is it blocked?');
    expect(view.result.current.error).toBe('The assistant is unavailable right now. Try again in a moment.');
    // La question quitte le fil et revient dans la zone de saisie.
    expect(view.result.current.turns).toEqual([]);
    expect(view.result.current.draft).toBe('Why is it blocked?');

    invoke.mockResolvedValueOnce(answer('answered'));
    await act(async () => { await view.result.current.ask(SCREEN); });
    expect(keyOf(1)).toBe(keyOf(0));
    expect(call(1).body.conversation_id).toBe(call(0).body.conversation_id);
    expect(view.result.current.error).toBeNull();

    invoke.mockResolvedValueOnce(answer('answered'));
    await ask(view, 'Why is it blocked?');
    expect(keyOf(2)).not.toBe(keyOf(1));
  });

  it.each([
    ['une panne serveur', 503, 'assistant_unavailable', 'The assistant is unavailable right now. Try again in a moment.'],
    ['un tour encore en cours', 409, 'assistant_busy', 'Your previous question is still being answered. Wait a moment.'],
  ])('garde la clé après %s : la question a pu rester enregistrée', async (_label, status, code, message) => {
    invoke.mockResolvedValueOnce(httpError(status, code));
    const view = mount();
    await ask(view, 'Why is it blocked?');
    expect(view.result.current.error).toBe(message);
    expect(view.result.current.draft).toBe('Why is it blocked?');
    invoke.mockResolvedValueOnce(answer('answered'));
    await act(async () => { await view.result.current.ask(SCREEN); });
    expect(keyOf(1)).toBe(keyOf(0));
  });

  it('abandonne la clé après un refus HTTP', async () => {
    invoke.mockResolvedValueOnce(httpError(429, 'rate_limited'));
    const view = mount();
    await ask(view, 'Again?');
    expect(view.result.current.error).toBe('Too many questions in a minute. Wait a moment and try again.');
    invoke.mockResolvedValueOnce(answer('answered'));
    await act(async () => { await view.result.current.ask(SCREEN); });
    expect(keyOf(1)).not.toBe(keyOf(0));
  });

  it('une autre question après une réponse perdue part avec une nouvelle clé', async () => {
    invoke.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const view = mount();
    await ask(view, 'First wording');
    invoke.mockResolvedValueOnce(answer('answered'));
    await ask(view, 'Second wording');
    expect(keyOf(1)).not.toBe(keyOf(0));
  });
});

describe('échec et nouvel essai', () => {
  it('« Try again » renvoie la même question avec une nouvelle clé', async () => {
    invoke.mockResolvedValueOnce(answer('failed', 'Asisten tidak tersedia.'));
    const view = mount();
    await ask(view, 'Where is my PO?');
    const [failed] = view.result.current.turns;
    expect(failed?.state).toBe('failed');

    invoke.mockResolvedValueOnce(answer('answered', 'Di menu Purchase.'));
    await act(async () => { await view.result.current.retry(failed?.id ?? '', SCREEN); });
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(call(1).body.question).toBe('Where is my PO?');
    expect(call(1).body.conversation_id).toBe(call(0).body.conversation_id);
    expect(keyOf(1)).not.toBe(keyOf(0));
    expect(view.result.current.turns).toEqual([{ ...failed, state: 'answered', answer: 'Di menu Purchase.' }]);
  });

  it('un nouvel essai refusé retrouve l\'échec précédent et dit pourquoi', async () => {
    invoke.mockResolvedValueOnce(answer('failed', 'Asisten tidak tersedia.'));
    const view = mount();
    await ask(view, 'Where is my PO?');
    const [failed] = view.result.current.turns;
    invoke.mockResolvedValueOnce(httpError(429, 'daily_limit_reached'));
    await act(async () => { await view.result.current.retry(failed?.id ?? '', SCREEN); });
    expect(view.result.current.turns).toEqual([failed]);
    expect(view.result.current.error).toBe('Daily question limit reached. Try again tomorrow.');
  });
});

describe('conversation et profil', () => {
  it('« New conversation » change d\'identifiant et vide le fil', async () => {
    invoke.mockResolvedValue(answer('answered'));
    const view = mount();
    await ask(view, 'One');
    act(() => { view.result.current.newConversation(); });
    expect(view.result.current.turns).toEqual([]);
    await ask(view, 'Two');
    expect(call(1).body.conversation_id).not.toBe(call(0).body.conversation_id);
  });

  it('repart de zéro quand un autre employé se connecte', async () => {
    invoke.mockResolvedValue(answer('answered'));
    const view = mount();
    await ask(view, 'Mine');
    act(() => { view.result.current.setDraft('draft of A'); });
    act(() => { financialTestAuth.setState({ user: { id: 'profile-b', full_name: 'B', role_code: 'CASHIER', employee_code: 'B' } }); });
    expect(view.result.current.turns).toEqual([]);
    expect(view.result.current.draft).toBe('');
    await ask(view, 'Theirs');
    expect(call(1).body.conversation_id).not.toBe(call(0).body.conversation_id);
  });

  it('garde la conversation quand le panneau se démonte sans changement de profil', async () => {
    invoke.mockResolvedValue(answer('answered'));
    const view = mount();
    await ask(view, 'Kept');
    view.unmount();
    expect(mount().result.current.turns.map((t) => t.question)).toEqual(['Kept']);
  });

  it('se vide à la déconnexion, même si la barre se démonte aussitôt et que le même employé revient', async () => {
    invoke.mockResolvedValue(answer('answered'));
    const view = mount();
    await ask(view, 'Before logout');
    // La déconnexion démonte la barre dans le même rendu : seul l'abonnement la voit.
    act(() => {
      // Le magasin de test ne type pas `user: null` ; le vrai magasin le pose à la déconnexion.
      financialTestAuth.setState({ user: null, sessionToken: null } as unknown as Parameters<typeof financialTestAuth.setState>[0]);
      view.unmount();
    });
    resetFinancialSession();
    expect(mount().result.current.turns).toEqual([]);
  });

  it('ignore une réponse arrivée après un changement de profil', async () => {
    const gate = deferred<unknown>();
    invoke.mockReturnValueOnce(gate.promise);
    const view = mount();
    act(() => { view.result.current.setDraft('Slow'); });
    let pending!: Promise<void>;
    act(() => { pending = view.result.current.ask(SCREEN); });
    act(() => { financialTestAuth.setState({ user: { id: 'profile-b', full_name: 'B', role_code: 'CASHIER', employee_code: 'B' } }); });
    await act(async () => { gate.resolve(answer('answered', 'Late')); await pending; });
    expect(view.result.current.turns).toEqual([]);
    expect(view.result.current.pending).toBe(false);
  });
});
