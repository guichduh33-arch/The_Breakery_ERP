// apps/backoffice/src/features/combos/hooks/useSetDelightCombo.ts
//
// ADR-058, lot L3 — pose ou retire le drapeau « Morning Delight combo »
// (`products.is_delight_combo`) par `set_delight_combo_v1`, réservée au
// propriétaire (`owner_required`). À part de l'enregistrement du combo :
// `upsert_combo` n'écrit pas ce drapeau.
//
// Après succès, seul `is_delight_combo` change dans le cache du détail, par
// `setQueryData` : pas de refetch, qui ramènerait le combo enregistré pendant
// que le formulaire de la page porte une saisie non encore sauvée.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { toDisplayRpcError } from '@/features/inventory/displayErrors.js';
import type { ComboDetailMeta } from './useComboDetail.js';

export interface SetDelightComboArgs {
  comboId: string;
  isDelight: boolean;
}

export function useSetDelightCombo() {
  const qc = useQueryClient();
  return useMutation<{ isDelight: boolean }, Error, SetDelightComboArgs>({
    mutationFn: async ({ comboId, isDelight }) => {
      const { data, error } = await supabase.rpc('set_delight_combo_v1', {
        p_combo_id: comboId,
        p_is_delight: isDelight,
      });
      if (error !== null) throw toDisplayRpcError(error);
      const value = typeof data === 'object' && data !== null && !Array.isArray(data)
        ? (data as { is_delight_combo?: unknown }).is_delight_combo : undefined;
      if (typeof value !== 'boolean') throw new Error('The server did not confirm the Morning Delight setting.');
      return { isDelight: value };
    },
    onSuccess: ({ isDelight }, { comboId }) => {
      qc.setQueryData<ComboDetailMeta | null>(['combos', 'detail', comboId],
        (current) => (current == null ? current : { ...current, is_delight_combo: isDelight }));
    },
  });
}
