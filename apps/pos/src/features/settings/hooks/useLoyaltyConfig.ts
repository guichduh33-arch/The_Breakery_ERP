// apps/pos/src/features/settings/hooks/useLoyaltyConfig.ts
//
// ADR-064 — réglages du programme de fidélité, lus sur business_config
// (loyalty_tranche_amount, loyalty_points_per_voucher, loyalty_voucher_value ;
// politique auth_read). Même patron que useTaxConfig : lecture directe sous le
// JWT PIN, long staleTime, repli sur les valeurs de l'ADR pendant le chargement
// ou en cas d'erreur — une lecture de configuration ne bloque jamais une vente.
// La clé vit sous ['business-config'] : useSettingsRealtime l'invalide quand le
// propriétaire change un réglage au back-office.
//
// Le serveur reste l'autorité : la caisse ne poste que des points, la valeur du
// bon et les points gagnés sont recalculés par les fonctions de paiement.

import { useQuery } from '@tanstack/react-query';
import { DEFAULT_LOYALTY_CONFIG, normalizeLoyaltyConfig, type LoyaltyConfig } from '@breakery/domain';
import { LOYALTY_SETTING_KEYS } from '@breakery/supabase';
import { supabase } from '@/lib/supabase';
import { useSaleQueryEnabled } from '@/features/lan/hooks/useSaleQueryEnabled';
import { LOYALTY_CONFIG_KEY } from '../loyaltyConfigCache';

export { LOYALTY_CONFIG_KEY, readLoyaltyConfig } from '../loyaltyConfigCache';

export function useLoyaltyConfig(): LoyaltyConfig {
  const enabled = useSaleQueryEnabled();
  const { data } = useQuery({
    enabled,
    queryKey: LOYALTY_CONFIG_KEY,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<LoyaltyConfig> => {
      const { data, error } = await supabase
        .from('business_config')
        .select(LOYALTY_SETTING_KEYS.join(', '))
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return normalizeLoyaltyConfig(data as Record<string, unknown> | null);
    },
  });
  return data ?? DEFAULT_LOYALTY_CONFIG;
}
