// apps/backoffice/src/features/assistant/hooks/useAssistantHistory.ts
//
// ADR-071 décision 4 — lecture de l'historique de l'assistant. Les deux RPC
// lèvent 42501 `super_admin_only` hors propriétaire : la garde de route n'est
// que la première ligne. Le profil entre dans la clé de cache : un autre
// opérateur ne relit jamais le cache du précédent.

import { useInfiniteQuery, useQuery, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { useAuthStore } from '@/stores/authStore.js';
import {
  HistoryLoadError,
  parseConversationList,
  parseConversationMessages,
  type ConversationMessage,
  type ConversationSummary,
} from '../historyContract.js';

export const ASSISTANT_HISTORY_KEY = ['assistant-history'] as const;
export const HISTORY_PAGE_SIZE = 50;

function loadError(error: { code?: string; message?: string }): HistoryLoadError {
  return new HistoryLoadError(error.code ?? 'unknown', error.message ?? 'unknown');
}

export function useAssistantConversations() {
  const profile = useAuthStore((s) => s.user?.id ?? null);
  return useInfiniteQuery<ConversationSummary[], HistoryLoadError, InfiniteData<ConversationSummary[], string | null>, QueryKey, string | null>({
    queryKey: [...ASSISTANT_HISTORY_KEY, 'list', profile],
    enabled: profile !== null,
    retry: false,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => {
      const args = pageParam === null
        ? { p_limit: HISTORY_PAGE_SIZE }
        : { p_limit: HISTORY_PAGE_SIZE, p_before: pageParam };
      const { data, error } = await supabase.rpc('list_staff_assistant_conversations_v1', args);
      if (error !== null) throw loadError(error);
      return parseConversationList(data);
    },
    // Page pleine : il peut en rester. Le curseur est la dernière activité affichée.
    getNextPageParam: (last) => (last.length < HISTORY_PAGE_SIZE ? undefined : last[last.length - 1]?.lastAt),
  });
}

export function useAssistantConversation(conversationId: string | null) {
  const profile = useAuthStore((s) => s.user?.id ?? null);
  return useQuery<ConversationMessage[], HistoryLoadError>({
    queryKey: [...ASSISTANT_HISTORY_KEY, 'conversation', conversationId, profile],
    enabled: conversationId !== null && profile !== null,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_staff_assistant_conversation_v1', {
        p_conversation_id: conversationId ?? '',
      });
      if (error !== null) throw loadError(error);
      return parseConversationMessages(data);
    },
  });
}
