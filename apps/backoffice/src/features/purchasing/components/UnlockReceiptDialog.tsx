// ADR-070 — déblocage de la réception d'un bon sans facture vérifiée.
//
// Réservé au super admin, sous son propre PIN et avec un motif (3 à 500
// caractères) ; le serveur re-vérifie le rôle, le PIN avec verrouillage et
// l'état de la facture. Une facture illisible ne se débloque jamais : elle se
// redépose. Patron de `CorrectOrderDialog` : un PIN faux vide le seul champ
// PIN et garde la clé d'idempotence de la demande.

import { useRef, useState, type JSX } from 'react';
import { Dialog, DialogDescription } from '@breakery/ui';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { useOverridePoInvoiceCheck } from '../hooks/usePoInvoiceCheck.js';
import { overrideErrorMessage } from '../poInvoiceCheck.js';

interface Props {
  poId:     string;
  poNumber: string;
  onClose:  () => void;
}

export function UnlockReceiptDialog({ poId, poNumber, onClose }: Props): JSX.Element {
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const idem = useRef(crypto.randomUUID());
  const m = useOverridePoInvoiceCheck();

  const reasonLength = reason.trim().length;
  const reasonOk = reasonLength >= 3 && reasonLength <= 500;
  const pinOk = /^\d{6}$/.test(pin);
  const canSubmit = reasonOk && pinOk && !m.isPending;

  const handleSubmit = async (): Promise<void> => {
    if (!canSubmit) return;
    try {
      await m.mutateAsync({ poId, reason, managerPin: pin, idempotencyKey: idem.current });
      onClose();
    } catch {
      // Un PIN faux se ressaisit : seul le PIN est vidé, la clé reste celle de la demande.
      setPin('');
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !m.isPending) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Unlock receipt — {poNumber}</DialogTitle>
        <DialogDescription>
          This lets the goods be received without a verified supplier invoice. The unlock is
          logged in the order history with your name and reason.
        </DialogDescription>

        <p className="rounded border border-border-gold bg-surface-inert p-3 text-sm text-text-secondary">
          Use it only when the invoice is right but the automatic check cannot confirm it. An
          unreadable invoice cannot be unlocked: upload a sharper photo or the original PDF instead.
        </p>

        <div>
          <label htmlFor="unlock-receipt-reason" className="block text-sm font-medium">Reason</label>
          <textarea
            id="unlock-receipt-reason"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            className={`mt-1 w-full rounded border border-border-strong p-2 text-sm placeholder:text-text-muted ${FOCUS_RING}`}
            placeholder="Example: supplier invoice checked by hand, totals match"
            aria-invalid={reason.length > 0 && !reasonOk}
            data-testid="unlock-receipt-reason"
          />
        </div>

        <div>
          <label htmlFor="unlock-receipt-pin" className="block text-sm font-medium">Your PIN</label>
          <input
            id="unlock-receipt-pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            className={`mt-1 h-touch-min w-full rounded border border-border-strong px-2 text-sm tracking-widest ${FOCUS_RING}`}
            aria-invalid={pin.length > 0 && !pinOk}
            aria-describedby="unlock-receipt-pin-hint"
            data-testid="unlock-receipt-pin"
          />
          <p id="unlock-receipt-pin-hint" className={`mt-1 text-xs ${pin.length > 0 && !pinOk ? 'text-danger-as-text' : 'text-text-muted'}`}>
            {pin.length > 0 && !pinOk ? 'Exactly 6 digits' : '6 digits'}
          </p>
        </div>

        {m.error && (
          <p role="alert" className="text-sm text-danger-as-text" data-testid="unlock-receipt-error">
            {overrideErrorMessage(m.error.code)}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={m.isPending}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="ink"
            size="sm"
            onClick={() => { void handleSubmit(); }}
            disabled={!canSubmit}
            data-testid="unlock-receipt-submit"
          >
            {m.isPending ? 'Unlocking…' : 'Unlock receipt'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
