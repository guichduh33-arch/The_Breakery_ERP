// apps/backoffice/src/features/controls/hooks/useDisplaySurplus.ts
//
// ADR-079 — pièces comptées en trop en vitrine, lues par le propriétaire
// (`controls_display_surplus_v1` refuse tout autre rôle). Une ligne mal formée
// fait échouer la lecture : une liste tronquée passerait pour « rien en trop ».

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { CONTROLS_KEY } from './useControls.js';
import { useOwnerScope } from './useOwnerScope.js';

export interface SurplusRow {
  business_day: string;
  product_id: string;
  product_name: string;
  unit: string | null;
  expected_qty: number;
  counted_qty: number;
  surplus_qty: number;
}
export interface DisplaySurplus { countedDays: number; rows: SurplusRow[] }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function parseDisplaySurplus(data: unknown, day: string, week: boolean): DisplaySurplus {
  if (!isObject(data) || data.day !== day || data.week !== week
    || typeof data.counted_days !== 'number' || !Array.isArray(data.rows)) throw new Error('Unavailable');
  const rows = data.rows.map((r: unknown): SurplusRow => {
    if (!isObject(r) || typeof r.business_day !== 'string' || typeof r.product_id !== 'string'
      || typeof r.product_name !== 'string' || typeof r.expected_qty !== 'number'
      || typeof r.counted_qty !== 'number' || typeof r.surplus_qty !== 'number') throw new Error('Unavailable');
    return {
      business_day: r.business_day, product_id: r.product_id, product_name: r.product_name,
      unit: typeof r.unit === 'string' ? r.unit : null,
      expected_qty: r.expected_qty, counted_qty: r.counted_qty, surplus_qty: r.surplus_qty,
    };
  });
  return { countedDays: data.counted_days, rows };
}

export function useDisplaySurplus(day: string, week: boolean) {
  const scope = useOwnerScope();
  return useQuery<DisplaySurplus>({
    queryKey: [...CONTROLS_KEY, 'display-surplus', day, week, scope],
    enabled: scope !== null,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .rpc('controls_display_surplus_v1', { p_day: day, p_week: week })
        .abortSignal(signal);
      if (error !== null) throw error;
      return parseDisplaySurplus(data, day, week);
    },
  });
}
