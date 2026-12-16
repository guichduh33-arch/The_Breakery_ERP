// apps/backoffice/src/features/btob/components/CancelB2bOrderModal.tsx
// Session 56 — DEV-S52-03 : cancel an unpaid b2b_pending invoice.
// Wraps cancel_b2b_order (contre-écriture, stock déjà retiré seulement, encours).
// Blocked server-side when any allocation exists (order_has_payments, or
// order_has_adjustments when a balance write-down covers the invoice).
// One modal opening = one idempotency key (rotated on close, S55 pattern).
// 2026-12-16 — cancel_b2b_order_v7 : PIN manager et motif exploitable
// (au moins 10 caractères dont une lettre), mêmes règles que le serveur.

import { useId, useRef, useState, type JSX } from 'react';
import { Dialog, DialogDescription, Input } from '@breakery/ui';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { useCancelB2bOrder, CancelB2bOrderError } from '../hooks/useCancelB2bOrder.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { PIN_LENGTH } from '@/components/PinField.js';

const REASON_MIN_LENGTH = 10;

/** Miroir du contrôle serveur : 10 caractères utiles, au moins une lettre. */
function isCancelReasonValid(reason: string): boolean {
  const trimmed = reason.trim();
  return trimmed.length >= REASON_MIN_LENGTH && /\p{L}/u.test(trimmed);
}

const ERROR_COPY: Record<string, string> = {
  order_has_payments:    'This invoice already has a payment allocated — handle the payment first.',
  order_has_adjustments: 'A balance write-down already covers part of this invoice, so it can no longer be cancelled.',
  order_not_cancellable: 'Only unpaid b2b_pending invoices can be cancelled.',
  delivered_owner_only:  'This order was already delivered or collected. Only the business owner can cancel it.',
  reason_required:       'Enter a reason of at least 10 characters, including letters.',
  pin_required:          'Enter your 6-digit manager PIN.',
  invalid_pin:           'Incorrect PIN. Please try again.',
  permission_denied:     'You do not have permission to cancel B2B invoices (needs b2b.order.cancel).',
  fiscal_period_closed:  'The fiscal period of this invoice is closed.',
  dedicated_workflow:    'This imported invoice requires a dedicated correction workflow.',
  stock_tracking_changed: 'Stock tracking changed after collection. This invoice requires a stock review before cancellation.',
  unknown:               'Something went wrong. Please retry.',
};

export interface CancelB2bOrderModalProps {
  open:        boolean;
  orderId:     string;
  orderNumber: string;
  onClose:     () => void;
  /** Appelé après une annulation réussie, avant la fermeture. */
  onCancelled?: () => void;
}

export function CancelB2bOrderModal({ open, orderId, orderNumber, onClose, onCancelled }: CancelB2bOrderModalProps): JSX.Element {
  const cancelMut = useCancelB2bOrder();
  const pinId = `${useId()}-pin`;
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());
  const [reason, setReason] = useState('');
  const [pin, setPin]       = useState('');
  const [error, setError]   = useState<string | null>(null);

  function handleClose(): void {
    idempotencyKeyRef.current = crypto.randomUUID(); // new modal = new key
    setReason('');
    setPin('');
    setError(null);
    onClose();
  }

  async function handleConfirm(): Promise<void> {
    setError(null);
    if (!isCancelReasonValid(reason)) {
      setError(ERROR_COPY.reason_required!);
      return;
    }
    if (pin.length !== PIN_LENGTH) {
      setError(ERROR_COPY.pin_required!);
      return;
    }
    try {
      await cancelMut.mutateAsync({
        orderId,
        reason: reason.trim(),
        managerPin: pin,
        idempotencyKey: idempotencyKeyRef.current,
      });
      onCancelled?.();
      handleClose();
    } catch (err) {
      const code = err instanceof CancelB2bOrderError ? err.code : 'unknown';
      if (code === 'invalid_pin') setPin('');
      setError(ERROR_COPY[code] ?? (err as Error).message);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="max-w-md">
        <DialogTitle>Cancel invoice {orderNumber}</DialogTitle>
        <DialogDescription className="sr-only">
          Cancels an unpaid B2B invoice: reverses its journal entry and decreases the customer balance. Stock is restored only if pickup was confirmed.
        </DialogDescription>
        <div className="space-y-3">
          <div className="rounded border border-red bg-red-soft px-3 py-2 text-xs text-red">
            This reverses the invoice journal entry and decreases the customer balance.
            Stock is restored only if pickup was confirmed. It cannot be undone via UI.
          </div>
          <label className="flex flex-col text-sm">
            Reason (min. 10 characters)
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              className={`mt-1 w-full rounded-md border border-border-strong bg-bg-input p-2 text-sm text-text-primary ${FOCUS_RING}`}
              data-testid="cb2b-reason"
            />
          </label>
          <div className="space-y-1">
            <label htmlFor={pinId} className="text-sm">
              Manager PIN
            </label>
            <Input
              id={pinId}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={PIN_LENGTH}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
              data-testid="cb2b-pin"
            />
          </div>
          {error !== null && (
            <div role="alert" className="rounded border border-red bg-red-soft px-3 py-2 text-sm text-red" data-testid="cb2b-error">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={handleClose} disabled={cancelMut.isPending}>
              Keep invoice
            </Button>
            <Button
              type="button"
              variant="ink"
              onClick={() => { void handleConfirm(); }}
              disabled={cancelMut.isPending || !isCancelReasonValid(reason) || pin.length !== PIN_LENGTH}
              data-testid="cb2b-confirm"
            >
              {cancelMut.isPending ? 'Cancelling…' : 'Cancel invoice'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
