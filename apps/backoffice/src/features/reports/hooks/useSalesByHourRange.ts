// apps/backoffice/src/features/reports/hooks/useSalesByHourRange.ts
//
// Audit des rapports, lot A (2026-12-04) — enveloppe la famille
// `get_sales_by_hour_range` (p_date_start, p_date_end, p_filters?).
//
// Remplace, pour le back-office, `get_sales_by_hour_v5(p_date)` qui ne lisait
// qu'UN jour : la page prenait la borne haute de la période et taisait le
// reste. La v5 vit toujours, pour la caisse (indicateur de vitesse de service).
//
// Réponse : 168 cellules, jour ISO (1 = lundi … 7 = dimanche) × heure 0..23,
// zéro-remplies côté serveur. La réponse est VALIDÉE ici : une cellule hors
// grille ou un nombre illisible lève une erreur que la page affiche, au lieu
// de colorer une carte fausse.

import { useQuery } from '@tanstack/react-query';
import type { Json } from '@breakery/supabase';
import { supabase } from '@/lib/supabase.js';
import {
  salesFiltersKey, toRpcFilters, type SalesOrderFilters,
} from '../utils/salesFilters.js';

export interface SalesHourCell {
  /** Jour ISO : 1 = lundi … 7 = dimanche. */
  dow:         number;
  hour:        number;
  total:       number;
  order_count: number;
}

export const SALES_BY_HOUR_RANGE_QK = ['reports', 'sales-by-hour-range'] as const;

function toCell(r: { dow: unknown; hour: unknown; total: unknown; order_count: unknown }): SalesHourCell {
  const cell = {
    dow:         Number(r.dow),
    hour:        Number(r.hour),
    total:       Number(r.total),
    order_count: Number(r.order_count),
  };
  if (!Number.isInteger(cell.dow) || cell.dow < 1 || cell.dow > 7
    || !Number.isInteger(cell.hour) || cell.hour < 0 || cell.hour > 23
    || !Number.isFinite(cell.total) || !Number.isFinite(cell.order_count)) {
    throw new Error('Unexpected sales-by-hour response from the server.');
  }
  return cell;
}

export function useSalesByHourRange(
  dateStart: string,
  dateEnd:   string,
  filters?:  SalesOrderFilters,
) {
  return useQuery<SalesHourCell[]>({
    queryKey: [...SALES_BY_HOUR_RANGE_QK, dateStart, dateEnd, ...salesFiltersKey(filters)] as const,
    staleTime: 60_000,
    queryFn: async () => {
      // `exactOptionalPropertyTypes` : on omet l'argument optionnel plutôt que
      // de poser `undefined`.
      const args: { p_date_start: string; p_date_end: string; p_filters?: Json } = {
        p_date_start: dateStart,
        p_date_end:   dateEnd,
      };
      const rpcFilters = toRpcFilters(filters);
      if (rpcFilters !== null) args.p_filters = rpcFilters;
      const { data, error } = await supabase.rpc('get_sales_by_hour_range_v1', args);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('Unexpected sales-by-hour response from the server.');
      return data.map(toCell);
    },
  });
}
