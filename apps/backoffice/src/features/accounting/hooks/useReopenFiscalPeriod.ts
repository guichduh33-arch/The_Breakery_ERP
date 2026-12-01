// apps/backoffice/src/features/accounting/hooks/useReopenFiscalPeriod.ts
// S1-03 — rouvre une période `closed` (famille `reopen_fiscal_period`).
// Réservé au propriétaire, sous PIN ; `locked` reste irréversible côté serveur.
// ADR-052, décision 4 : le motif est obligatoire (3 à 500 caractères).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { FISCAL_PERIODS_KEY } from './useFiscalPeriods.js';

export interface ReopenFiscalPeriodArgs {
  periodId:   string;
  managerPin: string;
  reason:     string;
}

export function useReopenFiscalPeriod() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, ReopenFiscalPeriodArgs>({
    mutationFn: async ({ periodId, managerPin, reason }) => {
      const { data, error } = await supabase.rpc('reopen_fiscal_period_v2', {
        p_period_id:   periodId,
        p_manager_pin: managerPin,
        p_reason:      reason.trim(),
      });
      // Un refus retourné permet au serveur de commiter le compteur PIN.
      if (data && typeof data === 'object' && !Array.isArray(data) && data.ok === false) {
        throw new Error(typeof data.error === 'string' ? data.error : 'invalid_pin');
      }
      if (error !== null) throw new Error(error.message);
      return data;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: FISCAL_PERIODS_KEY });
    },
  });
}
