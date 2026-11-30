// apps/backoffice/src/features/cash-register/hooks/useZReports.ts
//
// S29 Wave 6.A.1 — list Z-Reports with optional status + date range filter.

import { useQuery } from '@tanstack/react-query';
import { toLocalDayStartUTC, toLocalDayEndUTC } from '@breakery/domain';
import { supabase } from '@/lib/supabase.js';

export type ZReportStatus = 'draft' | 'signed' | 'voided';

export interface ZReportListRow {
  id:                  string;
  shift_id:            string;
  generated_at:        string;
  signed_at:           string | null;
  signed_by:           string | null;
  signed_by_name:      string | null;
  voided_at:           string | null;
  voided_by:           string | null;
  void_reason:         string | null;
  pdf_storage_path:    string | null;
  status:              ZReportStatus;
  /**
   * Chiffres de la session de caisse rattachée — attendu, compté, écart.
   *
   * Ils sont joints à la LISTE et non réservés au PDF pour une raison de
   * contrôle : une signature est irréversible, donc l'écart doit se voir AVANT
   * de signer, pas en rouvrant l'archive après. Un rapport dont l'écart n'est
   * lisible qu'après signature ne protège personne.
   *
   * `null` quand la session n'est pas lisible par le rôle courant (RLS) : la
   * colonne se rend alors en tiret plutôt qu'en zéro — un écart inconnu n'est
   * pas un écart nul.
   */
  expected_cash:       number | null;
  counted_cash:        number | null;
  variance_total:      number | null;
  /**
   * Lot F7-04 (audit Finance 2026-11-30) — l'IDENTITÉ du service, pour qu'une
   * ligne se reconnaisse sans ouvrir le PDF : ouverture et fermeture du
   * service, caissier qui l'a ouvert (et qui l'a fermé s'il diffère), poste.
   * `null` quand la session ou le poste n'est pas lisible par le rôle (RLS) :
   * la cellule rend un tiret, jamais un nom deviné.
   */
  shift_opened_at:     string | null;
  shift_closed_at:     string | null;
  opened_by_name:      string | null;
  closed_by_name:      string | null;
  terminal_name:       string | null;
}

/**
 * Plafond de lecture. Environ un rapport par jour : 200 couvrent plus de six
 * mois. Au-delà, la page le DIT (compte exact contre lignes reçues) et demande
 * de resserrer la période — elle ne présente plus 200 lignes comme le tout.
 */
export const Z_REPORTS_LIMIT = 200;

export interface ZReportsResult {
  rows:  ZReportListRow[];
  /** Rapports qui EXISTENT sous ces filtres ; `rows.length` peut être moindre. */
  total: number;
}

export interface ZReportsFilters {
  status?:        ZReportStatus;
  startDate?:     string; // YYYY-MM-DD, filters generated_at >= startDate
  endDate?:       string; // Jour métier inclus ; borne supérieure exclusive au minuit suivant.
}

export const Z_REPORTS_QK = ['z_reports'] as const;

export function useZReports(filters: ZReportsFilters = {}) {
  return useQuery<ZReportsResult>({
    queryKey: [...Z_REPORTS_QK, 'list', filters] as const,
    staleTime: 30_000,
    queryFn: async () => {
      let q = supabase
        .from('z_reports')
        .select(
          'id, shift_id, generated_at, signed_at, signed_by, voided_at, voided_by, void_reason, pdf_storage_path, status, '
          + 'signed_by_profile:user_profiles!z_reports_signed_by_fkey(full_name), '
          + 'shift:pos_sessions!z_reports_shift_id_fkey(expected_cash, closing_cash, variance_total, opened_at, closed_at, '
          + 'opener:user_profiles!pos_sessions_opened_by_fkey(full_name), '
          + 'closer:user_profiles!pos_sessions_closed_by_fkey(full_name), '
          + 'terminal:lan_devices!pos_sessions_terminal_id_fkey(name))',
          { count: 'exact' },
        )
        .order('generated_at', { ascending: false })
        .order('id', { ascending: true })
        .limit(Z_REPORTS_LIMIT);
      if (filters.status)    q = q.eq('status', filters.status);
      if (filters.startDate) q = q.gte('generated_at', toLocalDayStartUTC(filters.startDate).toISOString());
      if (filters.endDate) {
        // PostgreSQL conserve les microsecondes : [minuit, minuit suivant).
        const nextMidnight = new Date(toLocalDayEndUTC(filters.endDate).getTime() + 1);
        q = q.lt('generated_at', nextMidnight.toISOString());
      }
      const { data, error, count } = await q;
      if (error) throw error;
      interface RawName { full_name?: string | null; name?: string | null }
      type OneOf<T> = T | T[] | null | undefined;
      interface RawShift {
        expected_cash?:  number | null;
        closing_cash?:   number | null;
        variance_total?: number | null;
        opened_at?:      string | null;
        closed_at?:      string | null;
        opener?:         OneOf<RawName>;
        closer?:         OneOf<RawName>;
        terminal?:       OneOf<RawName>;
      }
      type RawRow = ZReportListRow & {
        signed_by_profile?: { full_name?: string } | null;
        // PostgREST rend un embed 1-1 comme objet, mais certaines versions le
        // rendent en tableau d'un élément — on accepte les deux plutôt que de
        // parier sur l'une.
        shift?: RawShift | RawShift[] | null;
      };
      const one = <T,>(raw: OneOf<T>): T | null =>
        raw == null ? null : Array.isArray(raw) ? raw[0] ?? null : raw;
      const shiftOf = (raw: RawRow['shift']): RawShift | null => one<RawShift>(raw);

      const rows = (data as unknown as RawRow[] | null ?? []).map((r): ZReportListRow => {
        const shift = shiftOf(r.shift);
        return {
          id:               r.id,
          shift_id:         r.shift_id,
          generated_at:     r.generated_at,
          signed_at:        r.signed_at,
          signed_by:        r.signed_by,
          signed_by_name:   r.signed_by_profile?.full_name ?? null,
          voided_at:        r.voided_at,
          voided_by:        r.voided_by,
          void_reason:      r.void_reason,
          pdf_storage_path: r.pdf_storage_path,
          status:           r.status,
          expected_cash:    shift?.expected_cash ?? null,
          counted_cash:     shift?.closing_cash ?? null,
          variance_total:   shift?.variance_total ?? null,
          shift_opened_at:  shift?.opened_at ?? null,
          shift_closed_at:  shift?.closed_at ?? null,
          opened_by_name:   one(shift?.opener)?.full_name ?? null,
          closed_by_name:   one(shift?.closer)?.full_name ?? null,
          terminal_name:    one(shift?.terminal)?.name ?? null,
        };
      });
      return { rows, total: count ?? rows.length };
    },
  });
}
