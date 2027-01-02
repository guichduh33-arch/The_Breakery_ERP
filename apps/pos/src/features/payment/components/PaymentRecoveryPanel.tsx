// Un encaissement au résultat inconnu bloque la caisse, à raison : encaisser une
// deuxième fois coûte plus cher qu'attendre. Ce panneau donne la sortie — un
// manager fait vérifier par le serveur, puis l'écran dit quoi faire.
import { useState, type JSX } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button, Currency, PinVerificationModal } from '@breakery/ui';
import { usePaymentRecovery, type RecoveryResult } from '../hooks/usePaymentRecovery';

function explain({ status, order_number: number }: RecoveryResult, readable: boolean): string {
  const order = number ? `Order ${number}` : 'This order';
  if (!readable) return 'The saved payment could not be read, so no order was checked. Look for the sale in the Back Office before taking any payment again.';
  switch (status) {
    case 'recorded': return `${order} is recorded. Do not charge the customer again.`;
    case 'settled_otherwise': return `${order} was already settled by another payment. Do not charge again. If the customer paid twice, refund one payment.`;
    case 'queued': return 'This sale is saved on this till and will sync by itself. Do not charge the customer again.';
    case 'set_aside': return 'This sale is kept on this till, but the ERP refused it. Do not charge the customer again. A manager must review it from the alert on the till screen.';
    case 'order_voided': return `${order} was voided and this payment is not recorded. If the customer paid, refund them.`;
    case 'not_recorded': return 'No payment is recorded for this order. If the card terminal or QRIS already took the money, record it again with the same method, without charging again.';
  }
}

export function PaymentRecoveryPanel({ disabled = false, readable = true }: { disabled?: boolean; readable?: boolean }): JSX.Element {
  const [pinOpen, setPinOpen] = useState(false);
  const { result, verify, closeTicket, payAgain } = usePaymentRecovery();
  const payable = result?.status === 'not_recorded';
  return (
    <div className="mb-4 rounded-md border border-border-subtle bg-bg-elevated p-3 text-sm" data-testid="payment-recovery-panel">
      {result ? (
        <div role="status" className="space-y-2">
          <p className="text-text-primary">{explain(result, readable)}</p>
          {result.total !== undefined && (
            <p className="text-text-secondary">
              Total <Currency amount={result.total} /> · Paid <Currency amount={result.amount_paid ?? 0} />
            </p>
          )}
          <Button variant="gold" size="md" onClick={payable ? payAgain : closeTicket} data-testid="payment-recovery-continue">
            {!payable ? 'Close this ticket' : readable ? 'Return to payment' : 'Unlock this till'}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-text-secondary">Retry does not work, or the original cashier is away? A manager can check what was recorded.</p>
          <Button variant="secondary" size="md" className="mt-2" disabled={disabled} onClick={() => setPinOpen(true)} data-testid="payment-recovery-check">
            <ShieldCheck className="h-4 w-4 mr-1.5" aria-hidden /> Check with a manager
          </Button>
        </>
      )}
      <PinVerificationModal
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        onVerified={() => setPinOpen(false)}
        verifyFn={verify}
        prompt="Enter manager PIN to check this payment"
      />
    </div>
  );
}
