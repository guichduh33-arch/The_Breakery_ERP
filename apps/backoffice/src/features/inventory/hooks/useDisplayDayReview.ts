// apps/backoffice/src/features/inventory/hooks/useDisplayDayReview.ts
//
// ADR-058, lot L3 — lecture de la revue d'un jour de comptage, et les deux
// gestes du propriétaire qui la modifient (correction, activation). Chaque
// geste invalide la revue et les projections de vitrine qu'il a pu déplacer.

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/authStore.js';
import {
  activateDisplayCount, correctDisplayDayCount, fetchDisplayDayReview,
  type DisplayCountCorrection, type DisplayDayReview,
} from '../displayDayReview.js';
import { DISPLAY_STOCK_QUERY_KEY } from './useDisplayStock.js';
import { DISPLAY_MOVEMENTS_QUERY_KEY } from './useDisplayMovements.js';

export const DISPLAY_DAY_REVIEW_QUERY_KEY = ['display-day-review'] as const;

export function useDisplayDayReview(day: string, enabled: boolean) {
  const profileId = useAuthStore((s) => s.user?.id);
  return useQuery<DisplayDayReview>({
    queryKey: [...DISPLAY_DAY_REVIEW_QUERY_KEY, profileId, day],
    enabled: enabled && day !== '',
    queryFn: () => fetchDisplayDayReview(day),
  });
}

async function invalidateDisplay(qc: QueryClient): Promise<void> {
  await Promise.all([
    qc.invalidateQueries({ queryKey: DISPLAY_DAY_REVIEW_QUERY_KEY }),
    qc.invalidateQueries({ queryKey: DISPLAY_STOCK_QUERY_KEY }),
    qc.invalidateQueries({ queryKey: DISPLAY_MOVEMENTS_QUERY_KEY }),
  ]);
}

export function useCorrectDisplayDayCount() {
  const qc = useQueryClient();
  return useMutation<{ revision: number | null }, Error, DisplayCountCorrection>({
    mutationFn: correctDisplayDayCount,
    onSuccess: () => invalidateDisplay(qc),
  });
}

export function useActivateDisplayCount() {
  const qc = useQueryClient();
  return useMutation<{ adjusted: number | null }, Error, string>({
    mutationFn: activateDisplayCount,
    onSuccess: () => invalidateDisplay(qc),
  });
}
