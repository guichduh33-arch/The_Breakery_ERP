// apps/backoffice/src/features/inventory/components/displayReviewFormat.ts
//
// ADR-058, lot L3 — petits formats partagés par les tableaux de la revue du
// comptage de vitrine.

import { formatQuantity } from '@breakery/utils';

/** Colonne numérique : alignée à droite, chiffres tabulaires. */
export const NUM_CELL = 'whitespace-nowrap p-2 text-right font-mono tabular-nums';
export const NUM_HEAD = 'whitespace-nowrap p-2 text-right font-semibold';
export const TEXT_HEAD = 'whitespace-nowrap p-2 text-left font-semibold';

export function qty(value: number | null, unit: string | null = null): string {
  return value === null ? '—' : formatQuantity(value, unit);
}

const DECLARATION_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: 'Pending approval',
  approved: 'Approved',
  rejected: 'Rejected',
};

export function declarationStatusLabel(status: string | null): string {
  if (status === null) return 'Not declared';
  return DECLARATION_STATUS_LABELS[status] ?? status;
}
