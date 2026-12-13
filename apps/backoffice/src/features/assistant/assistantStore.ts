// apps/backoffice/src/features/assistant/assistantStore.ts
//
// ADR-071 — la conversation du panneau d'aide, hors du composant : elle survit
// à la fermeture du panneau, et repart de zéro quand le profil connecté change
// (déconnexion, connexion d'un autre employé). Rien n'est persisté.
//
// Idempotence : une clé par question envoyée. Elle n'est gardée que si la
// question a pu rester enregistrée sans réponse (réseau, réponse illisible,
// panne serveur 5xx, `assistant_busy`) : le nouvel essai de la MÊME question,
// dans la même conversation et pour le même employé, reprend ou rejoue alors ce
// tour au lieu d'en ouvrir un autre. Tout autre refus, et tout succès,
// l'abandonne. Une réponse `failed` est une réponse : « Try again » part donc
// avec une nouvelle clé, comme l'exige le serveur.
//
// Un seul envoi à la fois. Un résultat arrivé après un changement de profil ou
// de conversation (`generation`) est ignoré.

import { create } from 'zustand';
import {
  ASSISTANT_UNAVAILABLE_MESSAGE,
  AssistantRequestError,
  MAX_QUESTION_CHARS,
  buildAskBody,
  requestAssistantAnswer,
  type AssistantOutcome,
  type AssistantScreenContext,
} from './assistantContract.js';
import { currentToastIds } from './assistantContext.js';

export type AssistantTurnState = 'pending' | AssistantOutcome;

export interface AssistantTurn {
  id: string;
  question: string;
  state: AssistantTurnState;
  /** Texte brut de la réponse ; `null` tant qu'elle n'est pas arrivée. */
  answer: string | null;
}

interface RetainedKey {
  profileId: string;
  conversationId: string;
  question: string;
  value: string;
}

export interface AssistantChatState {
  profileId: string | null;
  conversationId: string;
  turns: readonly AssistantTurn[];
  draft: string;
  pending: boolean;
  error: string | null;
  retainedKey: RetainedKey | null;
  generation: number;
  /** Toasts antérieurs à l'employé courant : jamais envoyés en contexte. */
  toastFloor: ReadonlySet<string | number>;
}

function freshState(profileId: string | null, generation: number): AssistantChatState {
  return {
    profileId,
    conversationId: crypto.randomUUID(),
    turns: [],
    draft: '',
    pending: false,
    error: null,
    retainedKey: null,
    generation,
    toastFloor: currentToastIds(),
  };
}

export const useAssistantStore = create<AssistantChatState>(() => freshState(null, 0));

const get = () => useAssistantStore.getState();
const set = useAssistantStore.setState;

/** Repart de zéro si la conversation appartient à un autre profil. */
export function syncAssistantOwner(profileId: string | null): void {
  const state = get();
  if (state.profileId === profileId) return;
  set(freshState(profileId, state.generation + 1));
}

export function setAssistantDraft(draft: string): void {
  set({ draft: draft.slice(0, MAX_QUESTION_CHARS) });
}

/** Nouvel identifiant de conversation, fil vidé ; le brouillon reste. */
export function startNewConversation(): void {
  const state = get();
  if (state.pending) return;
  set({
    conversationId: crypto.randomUUID(),
    turns: [],
    error: null,
    retainedKey: null,
    generation: state.generation + 1,
  });
}

type TurnMode = { kind: 'new' } | { kind: 'retry'; previous: AssistantTurn };

async function runTurn(turnId: string, question: string, screen: AssistantScreenContext, mode: TurnMode): Promise<void> {
  const start = get();
  const { profileId, conversationId, generation } = start;
  if (profileId === null) return;
  const retained = start.retainedKey;
  const key = retained !== null && retained.profileId === profileId
    && retained.conversationId === conversationId && retained.question === question
    ? retained.value
    : crypto.randomUUID();
  // La clé est retenue pendant l'appel : si la réponse se perd, elle reste.
  set({ pending: true, error: null, retainedKey: { profileId, conversationId, question, value: key } });
  try {
    const result = await requestAssistantAnswer(buildAskBody(conversationId, question, screen), key);
    if (get().generation !== generation) return;
    set((s) => ({
      pending: false,
      retainedKey: null,
      turns: s.turns.map((t) => (t.id === turnId ? { ...t, state: result.outcome, answer: result.answer } : t)),
    }));
  } catch (e) {
    if (get().generation !== generation) return;
    const error = e instanceof AssistantRequestError
      ? e : new AssistantRequestError('unknown', ASSISTANT_UNAVAILABLE_MESSAGE, false);
    set((s) => ({
      pending: false,
      error: error.message,
      retainedKey: error.retainKey ? s.retainedKey : null,
      // Une question nouvelle quitte le fil et revient dans la zone de saisie ;
      // un nouvel essai retrouve son échec précédent.
      turns: mode.kind === 'new'
        ? s.turns.filter((t) => t.id !== turnId)
        : s.turns.map((t) => (t.id === turnId ? mode.previous : t)),
      draft: mode.kind === 'new' && s.draft.trim() === '' ? question : s.draft,
    }));
  }
}

/** Envoie le brouillon. Sans effet pendant un envoi ou sans question. */
export async function askAssistant(screen: AssistantScreenContext): Promise<void> {
  const state = get();
  const question = state.draft.trim();
  if (state.pending || state.profileId === null || question === '' || question.length > MAX_QUESTION_CHARS) return;
  const turn: AssistantTurn = { id: crypto.randomUUID(), question, state: 'pending', answer: null };
  set({ turns: [...state.turns, turn], draft: '' });
  await runTurn(turn.id, question, screen, { kind: 'new' });
}

/** Renvoie la question d'une réponse en échec, avec une nouvelle clé. */
export async function retryAssistantTurn(turnId: string, screen: AssistantScreenContext): Promise<void> {
  const state = get();
  const turn = state.turns.find((t) => t.id === turnId);
  if (state.pending || turn?.state !== 'failed') return;
  set({ turns: state.turns.map((t) => (t.id === turnId ? { ...t, state: 'pending' as const } : t)) });
  await runTurn(turnId, turn.question, screen, { kind: 'retry', previous: turn });
}
