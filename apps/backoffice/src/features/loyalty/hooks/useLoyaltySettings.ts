// apps/backoffice/src/features/loyalty/hooks/useLoyaltySettings.ts
//
// ADR-064 — les trois réglages du programme de fidélité. Lecture directe des
// colonnes de business_config (politique auth_read, comme la caisse), écriture
// par la seule RPC set_loyalty_settings_v1 (garde settings.update, audit
// setting.update catégorie loyalty). La caisse relit ses réglages par
// useSettingsRealtime ; ici on invalide la lecture et les écrans qui valorisent
// les points.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { normalizeLoyaltyConfig, type LoyaltyConfig } from '@breakery/domain';
import { LOYALTY_SETTING_KEYS } from '@breakery/supabase';
import { supabase } from '@/lib/supabase.js';
import { SETTINGS_QUERY_KEY } from '@/features/settings/hooks/useSettings.js';

export const LOYALTY_SETTINGS_KEY = [...SETTINGS_QUERY_KEY, 'loyalty'] as const;

/** Bornes de set_loyalty_settings_v1 (miroir client, le serveur fait foi). */
export const LOYALTY_SETTINGS_BOUNDS = {
  trancheAmount:    { min: 1_000, max: 100_000_000 },
  pointsPerVoucher: { min: 1,     max: 1_000 },
  voucherValue:     { min: 1_000, max: 100_000_000 },
} as const;

export type LoyaltySettingsErrorCode = 'forbidden' | 'invalid' | 'unknown';

export class LoyaltySettingsError extends Error {
  constructor(public code: LoyaltySettingsErrorCode, message: string) {
    super(message);
    this.name = 'LoyaltySettingsError';
  }
}

const ERROR_COPY: Record<LoyaltySettingsErrorCode, string> = {
  forbidden: 'You do not have permission to change loyalty settings.',
  invalid:   'One of the values is out of range. Check the limits under each field.',
  unknown:   'The loyalty settings could not be saved. Please retry.',
};

export function classifyLoyaltySettingsError(code: string | undefined): LoyaltySettingsError {
  const kind: LoyaltySettingsErrorCode = code === '42501' ? 'forbidden' : code === '22023' ? 'invalid' : 'unknown';
  return new LoyaltySettingsError(kind, ERROR_COPY[kind]);
}

/** Valeurs entières dans les bornes de la RPC ; sinon le message du champ fautif. */
export function loyaltySettingsFieldError(field: keyof LoyaltyConfig, value: number): string | null {
  const { min, max } = LOYALTY_SETTINGS_BOUNDS[field];
  if (!Number.isInteger(value) || value < min || value > max) {
    return `Whole number between ${min.toLocaleString('id-ID')} and ${max.toLocaleString('id-ID')}.`;
  }
  return null;
}

export function useLoyaltySettings() {
  return useQuery({
    queryKey: LOYALTY_SETTINGS_KEY,
    queryFn: async (): Promise<LoyaltyConfig> => {
      const { data, error } = await supabase
        .from('business_config')
        .select(LOYALTY_SETTING_KEYS.join(', '))
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return normalizeLoyaltyConfig(data as Record<string, unknown> | null);
    },
  });
}

export function useSetLoyaltySettings() {
  const qc = useQueryClient();
  return useMutation<void, LoyaltySettingsError, LoyaltyConfig>({
    meta: { errorHandled: true },
    mutationFn: async (next) => {
      const { error } = await supabase.rpc('set_loyalty_settings_v1', {
        p_tranche_amount: next.trancheAmount,
        p_points_per_voucher: next.pointsPerVoucher,
        p_voucher_value: next.voucherValue,
      });
      if (error) throw classifyLoyaltySettingsError(error.code);
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: LOYALTY_SETTINGS_KEY }),
        qc.invalidateQueries({ queryKey: ['reports'] }),
      ]);
    },
  });
}
