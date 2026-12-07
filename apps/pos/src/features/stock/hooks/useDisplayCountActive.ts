// apps/pos/src/features/stock/hooks/useDisplayCountActive.ts
//
// ADR-058 (spécification 058x, sections 6.2 et 8) — état de l'interrupteur
// `business_config.display_count_blocks_close`, qui choisit l'écran de comptage :
// - éteint : l'ancien comptage (reste et perte saisis) ; le nouveau refuse avec
//   `display_count_not_active` ;
// - allumé : le comptage aveugle neuf ; l'ancien refuse avec `pos_update_required`.
//
// La ligne `business_config` est lisible par tout utilisateur authentifié
// (politique `auth_read`). Aucun repli : tant que l'état n'est pas connu, la
// caisse n'ouvre aucun des deux écrans (un mauvais choix serait refusé).
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export const DISPLAY_COUNT_ACTIVE_KEY = ['display-count-active'] as const;

export async function readDisplayCountActive(): Promise<boolean> {
  const { data, error } = await supabase
    .from('business_config')
    .select('display_count_blocks_close')
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data === null || typeof data.display_count_blocks_close !== 'boolean') {
    throw new Error('The display count setting could not be read.');
  }
  return data.display_count_blocks_close;
}

export function useDisplayCountActive(enabled = true) {
  return useQuery({
    queryKey: DISPLAY_COUNT_ACTIVE_KEY,
    enabled,
    staleTime: 30_000,
    queryFn: readDisplayCountActive,
  });
}
