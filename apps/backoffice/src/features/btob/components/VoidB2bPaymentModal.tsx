// apps/backoffice/src/features/btob/components/VoidB2bPaymentModal.tsx
//
// Annulation d'un règlement B2B (void_b2b_payment_v1) : motif d'au moins
// 10 caractères contenant une lettre, PIN manager. Une ouverture de modale =
// une clé d'idempotence (renouvelée à la fermeture, motif de CancelB2bOrderModal).
// Les refus serveur reçoivent un texte qui dit quoi faire, en particulier un
// règlement déjà rapproché en banque.

import { useId, useRef, useState, type JSX } from 'react';
import { Dialog, DialogDescription, Input } from '@breakery/ui';
import { formatCurrency } from '@breakery/utils';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { PIN_LENGTH } from '@/components/PinField.js';
import { useVoidB2bPayment, VoidB2bPaymentError, type VoidB2bPaymentErrorCode } from '../hooks/useVoidB2bPayment.js';

const REASON_MIN_LENGTH = 10;

/** Miroir du contrôle serveur : 10 caractères utiles, au moins une lettre. */
export function isVoidReasonValid(reason: string): boolean {
  const trimmed = reason.trim();
  return trimmed.length >= REASON_MIN_LENGTH && trimmed.length <= 1000 && /\p{L}/u.test(trimmed);
}

export const VOID_PAYMENT_ERROR_COPY: Record<VoidB2bPaymentErrorCode, string> = {
  payment_reconciled:       'This payment is matched to a bank statement line. Unmatch it in Bank reconciliation first, then void it.',
  payment_in_transit:       'This payment is marked as in transit in Bank reconciliation. Remove the transit mark first, then void it.',
  cash_already_deposited:   'Cash has left the undeposited cash wallet since this payment (deposit, transfer or withdrawal). Correct it with a cash movement instead.',
  bank_period_finalized:    'The bank reconciliation period of this payment is finalized. It can no longer be voided here.',
  payment_already_voided:   'This payment was already voided.',
  payment_not_found:        'This payment no longer exists. Refresh the list.',
  journal_entry_not_posted: 'The journal entry of this payment is not posted. It cannot be voided until it is.',
  no_journal_entry:         'This payment has no journal entry. It needs an accounting correction instead.',
  dedicated_workflow:       'This imported payment requires a dedicated correction workflow.',
  fiscal_period_closed:     'The current fiscal period is closed.',
  idempotency_key_reused:   'This void attempt was already used for another payment. Close this form and start again.',
  reason_required:          'Enter a reason of at least 10 characters, including letters.',
  pin_required:             'Enter your 6-digit manager PIN.',
  invalid_pin:              'Incorrect PIN. Please try again.',
  permission_denied:        'You do not have permission to void B2B payments (needs b2b.payment.void).',
  not_authenticated:        'Your session has expired. Sign in again.',
  unknown:                  'Something went wrong. Check the payment before retrying.',
};

export interface VoidB2bPaymentModalProps {
  open:    boolean;
  payment: { id: string; payment_number: string; customer_id: string; amount: number } | null;
  onClose: () => void;
}

export function VoidB2bPaymentModal({ open, payment, onClose }: VoidB2bPaymentModalProps): JSX.Element {
  const voidMut = useVoidB2bPayment();
  const reactId = useId();
  const reasonId = `${reactId}-reason`;
  const pinId = `${reactId}-pin`;
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());
  const [reason, setReason] = useState('');
  const [pin, setPin]       = useState('');
  const [error, setError]   = useState<string | null>(null);

  function handleClose(): void {
    idempotencyKeyRef.current = crypto.randomUUID(); // nouvelle modale = nouvelle clé
    setReason('');
    setPin('');
    setError(null);
    onClose();
  }

  async function handleConfirm(): Promise<void> {
    if (payment === null) return;
    setError(null);
    if (!isVoidReasonValid(reason)) { setError(VOID_PAYMENT_ERROR_COPY.reason_required); return; }
    if (pin.length !== PIN_LENGTH)  { setError(VOID_PAYMENT_ERROR_COPY.pin_required); return; }
    try {
      await voidMut.mutateAsync({
        paymentId: payment.id,
        customerId: payment.customer_id,
        reason: reason.trim(),
        managerPin: pin,
        idempotencyKey: idempotencyKeyRef.current,
      });
      handleClose();
    } catch (err) {
      const code = err instanceof VoidB2bPaymentError ? err.code : 'unknown';
      if (code === 'invalid_pin') setPin('');
      setError(VOID_PAYMENT_ERROR_COPY[code]);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="max-w-md">
        <DialogTitle>Void payment {payment?.payment_number ?? ''}</DialogTitle>
        <DialogDescription className="sr-only">
          Voids a recorded B2B payment: reverses its journal entry, reopens its invoices and restores the customer balance.
        </DialogDescription>
        <div className="space-y-3">
          <div className="rounded border border-red bg-red-soft px-3 py-2 text-xs text-red">
            This reverses the payment journal entry{payment !== null ? ` (${formatCurrency(payment.amount)})` : ''},
            reopens the invoices it settled and restores the customer balance. It cannot be undone.
          </div>
          <div className="space-y-1">
            <label htmlFor={reasonId} className="text-sm">Reason (min. 10 characters)</label>
            <textarea
              id={reasonId}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={1000}
              className={`w-full rounded-md border border-border-strong bg-bg-input p-2 text-sm text-text-primary ${FOCUS_RING}`}
              data-testid="vb2b-reason"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={pinId} className="text-sm">Manager PIN</label>
            <Input
              id={pinId}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={PIN_LENGTH}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
              data-testid="vb2b-pin"
            />
          </div>
          {error !== null && (
            <div role="alert" className="rounded border border-red bg-red-soft px-3 py-2 text-sm text-red" data-testid="vb2b-error">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={handleClose} disabled={voidMut.isPending}>
              Keep payment
            </Button>
            <Button
              type="button"
              variant="ink"
              onClick={() => { void handleConfirm(); }}
              disabled={payment === null || voidMut.isPending || !isVoidReasonValid(reason) || pin.length !== PIN_LENGTH}
              data-testid="vb2b-confirm"
            >
              {voidMut.isPending ? 'Voiding…' : 'Void payment'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
