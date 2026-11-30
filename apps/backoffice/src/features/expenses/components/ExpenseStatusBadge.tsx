// apps/backoffice/src/features/expenses/components/ExpenseStatusBadge.tsx
import { Badge } from '@breakery/ui';
import type { ExpenseStatus } from '../hooks/useExpensesList.js';
import { expenseStatusLabel } from '@/features/accounting/utils/financeLabels.js';

const STATUS_VARIANT: Record<ExpenseStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  draft:     'outline',
  submitted: 'secondary',
  approved:  'default',
  rejected:  'destructive',
  paid:      'default',
};

export interface ExpenseStatusBadgeProps {
  /** Un `ExpenseStatus`, ou une valeur inconnue venue de la base (repli lisible). */
  status: string;
}

export function ExpenseStatusBadge({ status }: ExpenseStatusBadgeProps): JSX.Element {
  // Lot F3 : le libellé vient du dictionnaire de la Finance. Un statut inconnu
  // gardait la teinte ET le mot « Draft » — il garde la teinte neutre, mais
  // reçoit désormais son propre libellé lisible.
  const variant = Object.prototype.hasOwnProperty.call(STATUS_VARIANT, status)
    ? STATUS_VARIANT[status as ExpenseStatus]
    : 'outline';
  return (
    <Badge variant={variant}>
      {expenseStatusLabel(status)}
    </Badge>
  );
}
