// apps/backoffice/src/features/accounting/utils/journalReversal.ts
//
// ADR-052 — quand le tiroir d'une écriture propose « Reverse entry ».
//
// Miroir des refus de `reverse_manual_je_v1` que l'écran peut connaître avant
// l'appel : type manuel, statut posté ou verrouillé, aucun lien de
// contre-passation (ni contre-passée, ni contre-passation), et le droit de
// créer une écriture manuelle. Le serveur reste l'autorité ; ce filtre évite
// seulement de proposer un geste voué au refus. Un lien NON LU (`undefined`)
// ferme le geste : on ne propose pas ce qu'on ne sait pas autorisé.

import type { JournalEntryRow } from '../hooks/useJournalEntries.js';

export const REVERSIBLE_STATUSES: ReadonlySet<string> = new Set(['posted', 'locked']);

export function canReverseEntry(
  entry: Pick<JournalEntryRow, 'reference_type' | 'status' | 'reverses' | 'reversed_by'>,
  canCreateManual: boolean,
): boolean {
  return canCreateManual
    && entry.reference_type === 'manual'
    && REVERSIBLE_STATUSES.has(entry.status)
    && entry.reverses === null
    && entry.reversed_by === null;
}
