// apps/backoffice/src/features/products/hooks/useSetProductDisplaySettings.ts
//
// ADR-058, lot L3 — enregistre les réglages de vitrine d'un produit par
// `set_product_display_settings_v1` (propriétaire seul, `owner_required`).
// À part de `update_product_v6` : `authenticated` n'a aucun droit d'écriture
// sur ces colonnes (migration 20261207000019).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { toDisplayRpcError } from '@/features/inventory/displayErrors.js';
import type { ProductDisplaySettings } from '../displaySettings.js';

export interface SetProductDisplaySettingsArgs {
  productId: string;
  settings: ProductDisplaySettings;
}

export function useSetProductDisplaySettings() {
  const qc = useQueryClient();
  return useMutation<{ changed: boolean }, Error, SetProductDisplaySettingsArgs>({
    mutationFn: async ({ productId, settings }) => {
      const { data, error } = await supabase.rpc('set_product_display_settings_v1', {
        p_product_id: productId,
        p_day_end_rule: settings.day_end_rule,
        // Le type généré ne dit pas `| null` ; la fonction accepte NULL (= aucune durée).
        p_max_age_hours: settings.max_age_hours as unknown as number,
        p_feed: settings.feed,
        p_count_mode: settings.count_mode,
      });
      if (error !== null) throw toDisplayRpcError(error);
      const changed = typeof data === 'object' && data !== null && !Array.isArray(data)
        && (data as { changed?: unknown }).changed === true;
      return { changed };
    },
    onSuccess: async (_result, { productId }) => {
      await qc.invalidateQueries({ queryKey: ['products', 'detail', productId] });
    },
  });
}
