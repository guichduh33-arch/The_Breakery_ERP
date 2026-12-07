// apps/backoffice/src/features/products/hooks/useSetProductDisplaySettings.ts
//
// ADR-058, lot L3 — enregistre les réglages de vitrine d'un produit par
// `set_product_display_settings_v1` (propriétaire seul, `owner_required`).
// À part de `update_product_v6` : `authenticated` n'a aucun droit d'écriture
// sur ces colonnes (migration 20261207000019).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Database } from '@breakery/supabase';
import { supabase } from '@/lib/supabase.js';
import { toDisplayRpcError } from '@/features/inventory/displayErrors.js';
import type { ProductDisplaySettings } from '../displaySettings.js';

export interface SetProductDisplaySettingsArgs {
  productId: string;
  settings: ProductDisplaySettings;
}

type MaxAgeArg = Database['public']['Functions']['set_product_display_settings_v1']['Args']['p_max_age_hours'];

/**
 * Durée maximale telle que la RPC l'attend. Le générateur de types écrit
 * `p_max_age_hours: number` : il ne sait pas exprimer qu'un argument de
 * fonction Postgres accepte NULL. La fonction, elle, lit NULL comme « aucune
 * durée » (migration 20261207000021). Seul endroit où ce mensonge du type est
 * contourné ; le test « blank age as null » vérifie que NULL part bien tel quel.
 */
function maxAgeArg(hours: number | null): MaxAgeArg {
  return hours as unknown as MaxAgeArg;
}

export function useSetProductDisplaySettings() {
  const qc = useQueryClient();
  return useMutation<{ changed: boolean }, Error, SetProductDisplaySettingsArgs>({
    mutationFn: async ({ productId, settings }) => {
      const { data, error } = await supabase.rpc('set_product_display_settings_v1', {
        p_product_id: productId,
        p_day_end_rule: settings.day_end_rule,
        p_max_age_hours: maxAgeArg(settings.max_age_hours),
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
