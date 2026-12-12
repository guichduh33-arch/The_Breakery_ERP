// apps/backoffice/src/features/assistant/useAssistantChat.ts
//
// ADR-071 — liaison du panneau d'aide à la session. Monté par le bouton de la
// barre du haut, toujours présent tant qu'un employé est connecté :
//   · au montage, une conversation d'un autre profil est abandonnée ;
//   · l'abonnement au magasin d'auth voit la déconnexion AVANT que la barre ne
//     se démonte, et vide la conversation.
// Tant que le magasin n'est pas réaligné, rien de l'ancien profil ne s'affiche.

import { useEffect } from 'react';
import { useAuthStore } from '@/stores/authStore.js';
import type { AssistantScreenContext } from './assistantContract.js';
import {
  askAssistant,
  retryAssistantTurn,
  setAssistantDraft,
  startNewConversation,
  syncAssistantOwner,
  useAssistantStore,
  type AssistantTurn,
} from './assistantStore.js';

const NO_TURNS: readonly AssistantTurn[] = [];

export interface AssistantChat {
  turns: readonly AssistantTurn[];
  draft: string;
  pending: boolean;
  error: string | null;
  /** Toasts à ne jamais transmettre (antérieurs à l'employé courant). */
  toastFloor: ReadonlySet<string | number>;
  setDraft: (draft: string) => void;
  ask: (screen: AssistantScreenContext) => Promise<void>;
  retry: (turnId: string, screen: AssistantScreenContext) => Promise<void>;
  newConversation: () => void;
}

export function useAssistantChat(): AssistantChat {
  const profileId = useAuthStore((s) => s.user?.id ?? null);
  const state = useAssistantStore();

  useEffect(() => { syncAssistantOwner(profileId); }, [profileId]);
  useEffect(() => useAuthStore.subscribe((next, prev) => {
    const id = next.user?.id ?? null;
    if (id !== (prev.user?.id ?? null)) syncAssistantOwner(id);
  }), []);

  const mine = state.profileId === profileId;
  return {
    turns: mine ? state.turns : NO_TURNS,
    draft: mine ? state.draft : '',
    pending: mine && state.pending,
    error: mine ? state.error : null,
    toastFloor: state.toastFloor,
    setDraft: setAssistantDraft,
    ask: askAssistant,
    retry: retryAssistantTurn,
    newConversation: startNewConversation,
  };
}
