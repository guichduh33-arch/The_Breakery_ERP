// Messages des refus d'ajustement d'encours B2B (adjust_b2b_balance_v5).
// Le serveur ne fait que des baisses (revue 2026-12-16) : une hausse de ce que
// doit le client passe par une commande B2B. Certains refus portent un détail
// après leur code (`adjustment_exceeds_open_invoices (open: …, amount: …)`) :
// on les reconnaît par leur préfixe.

import { formatCurrency } from '@breakery/utils';
import { B2B_ADJUST_ERRORS } from '@/lib/secondApprover.js';

export const B2B_INCREASE_HINT = 'To increase what a customer owes, create a B2B order.';

export function adjustB2bBalanceErrorMessage(message: string): string {
  const exact = B2B_ADJUST_ERRORS[message];
  if (exact !== undefined) return exact;
  if (message.startsWith('adjustment_increase_not_supported')) {
    return `Only write-downs are allowed here. ${B2B_INCREASE_HINT}`;
  }
  if (message.startsWith('adjustment_exceeds_open_invoices')) {
    const open = /open:\s*(-?\d+(?:\.\d+)?)/.exec(message)?.[1];
    return open !== undefined
      ? `The write-down is larger than the customer's open invoices (${formatCurrency(Number(open))}).`
      : "The write-down is larger than the customer's open invoices.";
  }
  if (message.startsWith('balance_underflow')) {
    return 'The write-down is larger than what the customer owes.';
  }
  return message;
}
