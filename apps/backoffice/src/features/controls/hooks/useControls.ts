// apps/backoffice/src/features/controls/hooks/useControls.ts
//
// ADR-060 — lecture des contrôles (calcul en direct, aucune photo gardée) et
// pose/retrait des notes « déjà expliqué ». Les quatre RPC lèvent P0003
// `super_admin_only` hors propriétaire : la garde de route n'est que la
// première ligne.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { parseDailyPayload, parseWeeklyPayload, type ControlsResult } from '../controlsContract.js';

export type ControlsView = 'daily' | 'weekly';

/** Racine commune : une note posée invalide les deux vues d'un coup. */
export const CONTROLS_KEY = ['owner-controls'] as const;

export function controlsQueryKey(view: ControlsView, date: string) {
  return [...CONTROLS_KEY, view, date] as const;
}

export function useControls(view: ControlsView, date: string) {
  return useQuery<ControlsResult>({
    queryKey: controlsQueryKey(view, date),
    // Calcul en direct : on relit à chaque ouverture, pas de cache durable.
    staleTime: 0,
    queryFn: async () => {
      if (view === 'daily') {
        const { data, error } = await supabase.rpc('controls_daily_v1', { p_day: date });
        if (error !== null) throw error;
        return parseDailyPayload(data);
      }
      const { data, error } = await supabase.rpc('controls_weekly_v1', { p_end: date });
      if (error !== null) throw error;
      return parseWeeklyPayload(data);
    },
  });
}

export interface ExplainInput {
  controlKey: string;
  note: string;
  /** `null` = note permanente (valable tous les jours). */
  businessDay: string | null;
}

export function useExplainFinding() {
  const qc = useQueryClient();
  return useMutation<string, unknown, ExplainInput>({
    mutationFn: async ({ controlKey, note, businessDay }) => {
      // Permanente : on omet `p_business_day`, dont le défaut SQL est NULL.
      const args = businessDay === null
        ? { p_control_key: controlKey, p_note: note }
        : { p_control_key: controlKey, p_note: note, p_business_day: businessDay };
      const { data, error } = await supabase.rpc('control_explanation_set_v1', args);
      if (error !== null) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CONTROLS_KEY }),
  });
}

export function useRemoveExplanation() {
  const qc = useQueryClient();
  return useMutation<boolean, unknown, string>({
    mutationFn: async (id) => {
      const { data, error } = await supabase.rpc('control_explanation_remove_v1', { p_id: id });
      if (error !== null) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CONTROLS_KEY }),
  });
}
