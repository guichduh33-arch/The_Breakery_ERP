// apps/backoffice/src/features/accounting/hooks/useJeSourceTarget.ts
//
// Lot F2 (audit Finance) — la pièce d'une écriture, y compris quand
// `reference_id` désigne une ligne intermédiaire (règle `lookup` de
// `resolveJeSourceEntity`) : un remboursement mène à sa commande, une
// réception ou un paiement fournisseur à son bon de commande, un mouvement
// d'avoir à son client.
//
// Une seule lecture, pour UNE écriture : c'est l'usage du tiroir. Les listes
// restent sur la résolution synchrone.
//
// Les tables lues ont leur propre RLS (réceptions : `purchasing.po.read`,
// avoirs : `customers.read`…). Une lecture refusée ou vide rend `null` :
// l'écran affiche alors le libellé sans lien. Il n'invente jamais une cible.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import {
  jeSourceRule,
  resolveJeSourceEntity,
  type JeSourceTarget,
} from '../utils/resolveJeSourceEntity.js';

export const JE_SOURCE_TARGET_KEY = ['accounting', 'je-source-target'] as const;

export interface JeSourceTargetState {
  target: JeSourceTarget | null;
  /** Vrai tant que la lecture intermédiaire est en cours. */
  pending: boolean;
}

export function useJeSourceTarget(
  referenceType: string | null,
  referenceId: string | null,
): JeSourceTargetState {
  const rule = jeSourceRule(referenceType);
  const lookup = rule?.kind === 'lookup' ? rule : null;

  const query = useQuery<string | null>({
    queryKey: [...JE_SOURCE_TARGET_KEY, referenceType, referenceId],
    enabled: lookup !== null && referenceId !== null && referenceId !== '',
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      if (lookup === null || referenceId === null) return null;
      const { table, column } = lookup.via;
      const { data, error } = await supabase
        .from(table)
        .select(column)
        .eq('id', referenceId)
        .maybeSingle();
      // Un refus RLS n'est pas une panne de l'écran : pas de lien, c'est tout.
      if (error) return null;
      const value = (data as Record<string, unknown> | null)?.[column];
      return typeof value === 'string' && value !== '' ? value : null;
    },
  });

  if (lookup === null) {
    return { target: resolveJeSourceEntity(referenceType, referenceId), pending: false };
  }
  return {
    target: query.data ? { entity: lookup.entity, id: query.data } : null,
    pending: query.isLoading,
  };
}
