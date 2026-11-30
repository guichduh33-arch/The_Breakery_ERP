// apps/backoffice/src/features/expenses/components/ExpenseStatusBadge.tsx
import { StatusChip, type StatusTone } from '@/components/StatusChip.js';
import type { ExpenseStatus } from '../hooks/useExpensesList.js';
import { expenseStatusLabel } from '@/features/accounting/utils/financeLabels.js';

// Lot F8-03 (audit Finance 2026-11-30) : « approved » et « paid » partageaient
// la variante `default` du `Badge` partagé, soit le MÊME aplat d'or pour deux
// états. Chaque état a désormais son ton, sans aplat : brouillon et soumis en
// neutre (soumis se distingue par le libellé), approuvé en info (en attente de
// paiement), payé en succès (fin normale), refusé en danger.
const STATUS_TONE: Record<ExpenseStatus, StatusTone> = {
  draft:     'neutral',
  submitted: 'neutral',
  approved:  'info',
  rejected:  'danger',
  paid:      'success',
};

export interface ExpenseStatusBadgeProps {
  /** Un `ExpenseStatus`, ou une valeur inconnue venue de la base (repli lisible). */
  status: string;
}

export function ExpenseStatusBadge({ status }: ExpenseStatusBadgeProps): JSX.Element {
  // Lot F3 : le libellé vient du dictionnaire de la Finance. Un statut inconnu
  // garde la teinte neutre et reçoit son propre libellé lisible.
  const tone = Object.prototype.hasOwnProperty.call(STATUS_TONE, status)
    ? STATUS_TONE[status as ExpenseStatus]
    : 'neutral';
  return (
    <StatusChip tone={tone} data-status-tone={tone}>
      {expenseStatusLabel(status)}
    </StatusChip>
  );
}
