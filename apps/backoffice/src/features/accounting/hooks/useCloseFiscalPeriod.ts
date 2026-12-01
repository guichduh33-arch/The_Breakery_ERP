// apps/backoffice/src/features/accounting/hooks/useCloseFiscalPeriod.ts
// Session 26b / Wave 5 — clôture d'une période (famille `close_fiscal_period`).
// p_lock=true → status 'locked' (no more backdating) ; p_lock=false → 'closed'.
// ADR-052, décision 4 : le verrouillage exige un motif (3 à 500 caractères) ;
// la clôture simple n'en envoie pas.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { FISCAL_PERIODS_KEY } from './useFiscalPeriods.js';

export interface CloseFiscalPeriodArgs {
  periodId:   string;
  managerPin: string;
  lock:       boolean;
  /** Motif du verrouillage ; ignoré pour une clôture simple. */
  reason?:    string | undefined;
}

/** Motif admis par le serveur : 3 à 500 caractères après `trim`. */
export function isPeriodReasonValid(reason: string | undefined): boolean {
  const n = (reason ?? '').trim().length;
  return n >= 3 && n <= 500;
}

export function useCloseFiscalPeriod() {
  const qc = useQueryClient();
  return useMutation<unknown, Error, CloseFiscalPeriodArgs>({
    mutationFn: async ({ periodId, managerPin, lock, reason }) => {
      const { data, error } = await supabase.rpc('close_fiscal_period_v3', {
        p_period_id:   periodId,
        p_manager_pin: managerPin,
        p_lock:        lock,
        ...(lock ? { p_reason: (reason ?? '').trim() } : {}),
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
