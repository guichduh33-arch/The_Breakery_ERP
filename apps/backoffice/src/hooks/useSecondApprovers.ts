// apps/backoffice/src/hooks/useSecondApprovers.ts
//
// ADR-055 règle 6 : liste des seconds profils possibles pour un geste (famille
// `list_second_approvers`). Profils actifs, autres que l'appelant, porteurs de
// la même permission. Seuil et messages : `@/lib/secondApprover`.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

/** Permissions pour lesquelles le serveur liste des seconds profils. */
export type SecondApproverPermission =
  | 'accounting.je.create_manual'
  | 'accounting.cash.write'
  | 'b2b.balance.adjust';

export interface SecondApprover {
  id:            string;
  full_name:     string;
  employee_code: string;
  role_code:     string;
}

export const SECOND_APPROVERS_KEY = ['second-approvers'] as const;

export function useSecondApprovers(permission: SecondApproverPermission, enabled: boolean) {
  return useQuery<SecondApprover[], Error>({
    queryKey: [...SECOND_APPROVERS_KEY, permission],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_second_approvers_v1', { p_permission: permission });
      if (error !== null) throw new Error(error.message);
      return Array.isArray(data) ? data : [];
    },
  });
}
