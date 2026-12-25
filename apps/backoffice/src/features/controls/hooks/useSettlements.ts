import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { useAuthStore } from '@/stores/authStore.js';
import { isIsoDay, shiftIsoDay } from '../controlsContract.js';
import { parseSettlements } from '../settlements.js';
import { CONTROLS_KEY } from './useControls.js';

export function useSettlements(start: string, end: string, summary: boolean) {
  const user = useAuthStore(s => s.user);
  const exp = useAuthStore(s => s.authSnapshot?.expires_at);
  const signedIn = useAuthStore(s => s.isAuthenticated);
  const [expired, setExpired] = useState<number>();
  useEffect(() => {
    if (exp === undefined) return;
    const timer = window.setTimeout(() => setExpired(exp), Math.max(0, exp * 1000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [exp]);
  const owner = user?.role_code === 'SUPER_ADMIN' && signedIn && exp !== undefined
    && exp !== expired && exp * 1000 > Date.now();
  const valid = isIsoDay(start) && isIsoDay(end) && start <= end;
  // clearSessionCache purge au changement de session. Aucun jeton dans les clés.
  const query = useQuery({
    queryKey: [...CONTROLS_KEY, 'settlements', owner ? user?.id : null, owner ? exp : null, start, end, summary],
    enabled: owner && valid,
    staleTime: 0, gcTime: 0, retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('controls_settlements_v1', {
        p_from: start, p_until: shiftIsoDay(end, 1), p_summary: summary,
      }).abortSignal(signal);
      if (error) throw error;
      if (!summary) return { rows: parseSettlements(data), deductions: null };
      if (!data || typeof data !== 'object' || Array.isArray(data)
        || typeof data.deductions !== 'number' || !Number.isFinite(data.deductions)) throw new Error('Unavailable');
      return { rows: [], deductions: data.deductions };
    },
  });
  return { owner, valid, loading: query.isFetching,
    result: owner && valid && query.isSuccess && !query.isFetching ? query.data : undefined };
}
