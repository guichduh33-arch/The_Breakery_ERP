// apps/backoffice/src/features/accounting/hooks/useFiscalPeriods.ts
// Session 26b / Wave 5 — SELECT fiscal_periods ORDER BY period_start DESC.
//
// ADR-052, décision 5 — l'écran des périodes dit QUI a clôturé ou verrouillé,
// et pourquoi on a verrouillé. Les noms viennent d'embeds `user_profiles` par
// clé étrangère nommée (`fiscal_periods_closed_by_fkey`,
// `fiscal_periods_locked_by_fkey`, relues dans les types générés) : `full_name`
// est dans les colonnes lisibles par `authenticated`, et la policy `auth_read`
// masque un profil supprimé — l'embed revient alors vide, et l'écran écrit un
// tiret au lieu d'un nom inventé.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

export interface FiscalPeriodRow {
  id:           string;
  period_start: string;
  period_end:   string;
  /** `open`, `closed` ou `locked` (contrainte CHECK) ; typé `string`, la base fait foi. */
  status:       string;
  closed_at:    string | null;
  locked_at:    string | null;
  /** Nom de l'auteur de la clôture ; `null` = absent ou illisible. */
  closed_by_name?: string | null;
  /** Nom de l'auteur du verrouillage ; `null` = absent ou illisible. */
  locked_by_name?: string | null;
  /** Motif du verrouillage (ADR-052) ; `null` pour les verrouillages antérieurs. */
  lock_reason?: string | null;
}

export const FISCAL_PERIODS_KEY = ['accounting', 'fiscal-periods'] as const;

const COLUMNS =
  'id, period_start, period_end, status, closed_at, locked_at, lock_reason, '
  + 'closer:user_profiles!fiscal_periods_closed_by_fkey(full_name), '
  + 'locker:user_profiles!fiscal_periods_locked_by_fkey(full_name)';

/** Nom lisible d'un embed `user_profiles` (objet, tableau ou vide). */
function nameOf(embed: unknown): string | null {
  const one: unknown = Array.isArray(embed) ? embed[0] : embed;
  if (typeof one !== 'object' || one === null) return null;
  const name = (one as { full_name?: unknown }).full_name;
  return typeof name === 'string' && name.trim() !== '' ? name : null;
}

function textOrNull(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

/** Ligne brute → ligne d'écran ; les champs neufs absents deviennent `null`. */
export function toFiscalPeriodRow(raw: Record<string, unknown>): FiscalPeriodRow {
  return {
    id:             String(raw.id),
    period_start:   String(raw.period_start),
    period_end:     String(raw.period_end),
    status:         String(raw.status),
    closed_at:      textOrNull(raw.closed_at),
    locked_at:      textOrNull(raw.locked_at),
    closed_by_name: nameOf(raw.closer),
    locked_by_name: nameOf(raw.locker),
    lock_reason:    textOrNull(raw.lock_reason),
  };
}

export function useFiscalPeriods() {
  return useQuery<FiscalPeriodRow[]>({
    queryKey: FISCAL_PERIODS_KEY,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fiscal_periods')
        .select(COLUMNS)
        .order('period_start', { ascending: false })
        .limit(48);
      if (error) throw error;
      return ((data ?? []) as unknown as Record<string, unknown>[]).map(toFiscalPeriodRow);
    },
  });
}
