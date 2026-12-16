import { cn } from '@breakery/ui';
import { B2B_VOIDED_STATUS, type B2bInvoiceRow } from '../hooks/useB2bInvoices.js';
import { settlementOf, B2B_SETTLEMENT_TONE } from '../paymentStatusMeta.js';

// Vocabulaire de retrait unique (lot D, 2026-12-16) : le bouton dit « Mark as
// collected », le statut dit « Collected ». « Delivered » n'est plus employé :
// le modèle B2B est le retrait sur place, il n'y a pas de livraison.
const PICKUP_LABEL = {
  collected: 'Collected',
  pending:   'Awaiting collection',
} as const;

export function B2bOrderStatus({ order }: { order: B2bInvoiceRow }) {
  const badge = 'inline-flex whitespace-nowrap rounded-sm px-2 py-1 text-sm font-medium';
  // Une commande annulée n'a plus ni retrait ni règlement à suivre.
  if (order.order_status === B2B_VOIDED_STATUS) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn(badge, 'bg-surface-4 text-text-secondary')}>Voided</span>
      </div>
    );
  }
  const payment = settlementOf(Number(order.outstanding), Number(order.amount_paid));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={cn(
          badge,
          order.b2b_delivered_at ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning',
        )}
      >
        {order.b2b_delivered_at ? PICKUP_LABEL.collected : PICKUP_LABEL.pending}
      </span>
      <span className={cn(badge, B2B_SETTLEMENT_TONE[payment])}>
        {payment === 'partial' ? 'Partially paid' : payment === 'paid' ? 'Paid' : 'Unpaid'}
      </span>
    </div>
  );
}
