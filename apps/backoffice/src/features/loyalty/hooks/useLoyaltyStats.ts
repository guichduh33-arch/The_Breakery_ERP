// apps/backoffice/src/features/loyalty/hooks/useLoyaltyStats.ts
//
// Session 14 / Phase 5.B — KPI tiles for the Loyalty page header.
// Aggregates members count, total points outstanding, lifetime points,
// from the active retail customer set. ADR-064 : plus de comptage par palier.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

export interface LoyaltyStats {
  members:        number;
  totalPoints:    number;
  lifetimePoints: number;
}

export const LOYALTY_STATS_QUERY_KEY = ['loyalty-stats-bo'] as const;

export function useLoyaltyStats() {
  return useQuery<LoyaltyStats>({
    queryKey: LOYALTY_STATS_QUERY_KEY,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('customers')
        .select('loyalty_points, lifetime_points')
        .is('deleted_at', null)
        .eq('customer_type', 'retail');
      if (error) throw error;
      const rows = (data ?? []) as { loyalty_points: number; lifetime_points: number }[];
      let totalPoints = 0;
      let lifetimePoints = 0;
      for (const r of rows) {
        totalPoints   += r.loyalty_points  ?? 0;
        lifetimePoints += r.lifetime_points ?? 0;
      }
      return {
        members: rows.length,
        totalPoints,
        lifetimePoints,
      };
    },
  });
}
