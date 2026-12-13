// ADR-071 — contrat de l'appel à l'EF `staff-assistant` : corps strict, en-têtes,
// lecture de la réponse et traduction des refus.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { financialTestAuth, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: vi.fn(), functions: { invoke } } }));
vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));

import {
  AssistantRequestError,
  assistantErrorMessage,
  buildAskBody,
  parseAssistantAnswer,
  requestAssistantAnswer,
  shouldRetainKey,
  type AssistantScreenContext,
} from '../assistantContract.js';

const CONV = '00000000-0000-4000-8000-0000000000aa';
const KEY = '00000000-0000-4000-8000-0000000000bb';
const PO = '00000000-0000-4000-8000-0000000000cc';
const screen = (over: Partial<AssistantScreenContext> = {}): AssistantScreenContext => ({
  route: '/backoffice/purchasing/purchase-orders/' + PO,
  pageTitle: 'PO-0042',
  errors: ['Receiving is blocked'],
  entity: { type: 'purchase_order', id: PO },
  ...over,
});
const httpError = (status: number, error: string | null) => ({ data: null, error: { context: Response.json({ error }, { status }) } });

beforeEach(() => { invoke.mockReset(); resetFinancialSession(); });

describe('corps de la question', () => {
  it('ne porte que les clés admises par l\'EF, question nettoyée', () => {
    const body = buildAskBody(CONV, '  Kenapa tidak bisa?  ', screen());
    expect(Object.keys(body).sort()).toEqual(['conversation_id', 'entity', 'errors', 'page_title', 'question', 'route']);
    expect(body).toEqual({
      conversation_id: CONV,
      question: 'Kenapa tidak bisa?',
      route: '/backoffice/purchasing/purchase-orders/' + PO,
      page_title: 'PO-0042',
      errors: ['Receiving is blocked'],
      entity: { type: 'purchase_order', id: PO },
    });
  });

  it('omet un titre absent et garde une fiche nulle', () => {
    const body = buildAskBody(CONV, 'Why?', screen({ pageTitle: null, errors: [], entity: null }));
    expect(Object.keys(body).sort()).toEqual(['conversation_id', 'entity', 'errors', 'question', 'route']);
    expect(body.entity).toBeNull();
  });
});

describe('réponse de l\'EF', () => {
  it('valide la forme et garde le texte tel quel', () => {
    expect(parseAssistantAnswer({ message_id: 'm-1', answer: '<b>x</b>', outcome: 'refused', replay: true }))
      .toEqual({ messageId: 'm-1', answer: '<b>x</b>', outcome: 'refused', replay: true });
  });
  it.each([
    [null],
    [[]],
    [{ answer: 'a', outcome: 'answered' }],
    [{ message_id: 'm', answer: 1, outcome: 'answered' }],
    [{ message_id: 'm', answer: 'a', outcome: 'done' }],
  ])('refuse une réponse d\'une autre forme (%#)', (data) => {
    expect(() => parseAssistantAnswer(data)).toThrow('invalid_response');
  });
});

describe('traduction des refus', () => {
  it.each([
    ['session_expired', 401, 'Your session expired. Sign in again.'],
    ['active_profile_required', 401, 'Your session expired. Sign in again.'],
    ['session_token_required', null, 'Your session expired. Sign in again.'],
    ['rate_limited', 429, 'Too many questions in a minute. Wait a moment and try again.'],
    ['daily_limit_reached', 429, 'Daily question limit reached. Try again tomorrow.'],
    ['conversation_too_long', 409, 'This conversation is full. Start a new conversation.'],
    ['conversation_not_found', 404, 'This conversation is no longer available. Start a new conversation.'],
    ['assistant_busy', 409, 'Your previous question is still being answered. Wait a moment.'],
    ['invalid_body', 400, 'The question could not be sent. Shorten it and try again.'],
    ['question_invalid', 400, 'The question could not be sent. Shorten it and try again.'],
    ['assistant_unavailable', 503, 'The assistant is unavailable right now. Try again in a moment.'],
    ['session_unavailable', 503, 'The assistant is unavailable right now. Try again in a moment.'],
    ['permission_denied', 403, 'The assistant is unavailable right now. Try again in a moment.'],
    ['network', null, 'The assistant is unavailable right now. Try again in a moment.'],
  ])('%s (%s)', (code, status, text) => {
    expect(assistantErrorMessage(code, status)).toBe(text);
  });
});

describe('appel de l\'EF', () => {
  it('envoie le corps tel quel, la session et la clé en en-têtes', async () => {
    invoke.mockResolvedValue({ data: { message_id: 'm-1', answer: 'Jawaban', outcome: 'answered', replay: false }, error: null });
    const body = buildAskBody(CONV, 'Why?', screen());
    await expect(requestAssistantAnswer(body, KEY)).resolves.toEqual({ messageId: 'm-1', answer: 'Jawaban', outcome: 'answered', replay: false });
    expect(invoke).toHaveBeenCalledOnce();
    const [name, options] = invoke.mock.calls[0] as [string, { body: unknown; headers: Record<string, string> }];
    expect(name).toBe('staff-assistant');
    expect(options.body).toBe(body);
    expect(options.headers).toEqual({ 'x-session-token': 'session-a-secret', 'x-idempotency-key': KEY });
  });

  it('sans session, ne lance aucun appel', async () => {
    financialTestAuth.setState({ sessionToken: '' });
    const error = await requestAssistantAnswer(buildAskBody(CONV, 'Why?', screen()), KEY).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AssistantRequestError);
    expect((error as AssistantRequestError).message).toBe('Your session expired. Sign in again.');
    expect((error as AssistantRequestError).retainKey).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each([
    ['un refus HTTP', () => Promise.resolve(httpError(429, 'rate_limited')), 'rate_limited', false],
    ['une limite du jour', () => Promise.resolve(httpError(429, 'daily_limit_reached')), 'daily_limit_reached', false],
    ['une session expirée', () => Promise.resolve(httpError(401, 'session_expired')), 'session_expired', false],
    ['un tour encore en cours', () => Promise.resolve(httpError(409, 'assistant_busy')), 'assistant_busy', true],
    ['une panne serveur', () => Promise.resolve(httpError(503, 'assistant_unavailable')), 'assistant_unavailable', true],
    ['une erreur 500 sans corps lisible', () => Promise.resolve(httpError(500, null)), 'unknown', true],
    ['une coupure réseau', () => Promise.reject(new TypeError('Failed to fetch')), 'network', true],
    ['une erreur sans réponse', () => Promise.resolve({ data: null, error: { context: new Error('relay') } }), 'network', true],
    ['une réponse illisible', () => Promise.resolve({ data: { ok: true }, error: null }), 'invalid_response', true],
  ])('classe %s (clé gardée ou non)', async (_label, outcome, code, retain) => {
    invoke.mockImplementation(outcome);
    const error = await requestAssistantAnswer(buildAskBody(CONV, 'Why?', screen()), KEY).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AssistantRequestError);
    expect((error as AssistantRequestError).code).toBe(code);
    expect((error as AssistantRequestError).retainKey).toBe(retain);
  });
});

describe('rétention de la clé', () => {
  it.each([
    ['network', null, true],
    ['assistant_unavailable', 503, true],
    ['unknown', 502, true],
    ['assistant_busy', 409, true],
    ['assistant_key_conflict', 409, false],
    ['conversation_too_long', 409, false],
    ['rate_limited', 429, false],
    ['session_expired', 401, false],
    ['invalid_body', 400, false],
  ])('%s (%s) → %s', (code, status, retain) => {
    expect(shouldRetainKey(code, status)).toBe(retain);
  });
});
