// apps/backoffice/src/features/btob/components/AdjustB2bBalanceModal.tsx
//
// S76 — inventaire ⚫ #13 : ajustement manuel d'encours B2B (JE + PIN manager).
// Mirrors the RecordB2bPaymentModal structure (single-screen Dialog form,
// useId-scoped labels, inline alert on error).
// ADR-055 règle 6 : un passage en perte au-delà de 1 000 000 IDR exige un
// second profil, choisi ici et vérifié par le serveur.
// Revue 2026-12-16 : baisses seulement. L'opérateur saisit le montant à passer
// en perte (positif), envoyé comme delta négatif ; une hausse passe par une
// commande B2B (le serveur refuse adjustment_increase_not_supported).

import { useEffect, useId, useState, type JSX } from 'react';
import { Dialog, DialogDescription, Input } from '@breakery/ui';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { SecondApproverField } from '@/components/SecondApproverField.js';
import { PIN_LENGTH } from '@/components/PinField.js';
import { needsSecondApprover } from '@/lib/secondApprover.js';
import { adjustB2bBalanceErrorMessage, B2B_INCREASE_HINT } from '../adjustB2bBalanceErrors.js';
import { useAdjustB2bBalance } from '../hooks/useAdjustB2bBalance.js';

export interface AdjustB2bBalanceModalProps {
  customerId:   string;
  customerName: string;
  open:         boolean;
  onClose:      () => void;
}

export function AdjustB2bBalanceModal({
  customerId, customerName, open, onClose,
}: AdjustB2bBalanceModalProps): JSX.Element {
  const reactId  = useId();
  const amountId = `${reactId}-amount`;
  const hintId   = `${reactId}-amount-hint`;
  const reasonId = `${reactId}-reason`;
  const pinId    = `${reactId}-pin`;

  const [amountRaw, setAmountRaw] = useState('');
  const [reason,   setReason]   = useState('');
  const [pin,      setPin]      = useState('');
  const [approverId,  setApproverId]  = useState('');
  const [approverPin, setApproverPin] = useState('');
  const adjust = useAdjustB2bBalance(customerId);
  const resetMutation = adjust.reset;

  // Open-keyed reset (mirrors RecordB2bPaymentModal) — the modal stays
  // mounted with only `open` toggling, so without this the typed PIN /
  // amount / reason (and any stale error) would survive Cancel and
  // reappear on reopen.
  useEffect(() => {
    if (open) {
      setAmountRaw('');
      setReason('');
      setPin('');
      setApproverId('');
      setApproverPin('');
      resetMutation();
    }
  }, [open, resetMutation]);

  const amount = Number(amountRaw);
  const amountValid = amountRaw.trim() !== '' && Number.isFinite(amount) && amount > 0;
  const needsApprover = amountValid && needsSecondApprover(amount);
  const valid = amountValid
    && reason.trim() !== ''
    && /^\d{6}$/.test(pin)
    && (!needsApprover || (approverId !== '' && approverPin.length === PIN_LENGTH));

  function handleClose(): void {
    onClose();
  }

  function submit(): void {
    if (!valid || adjust.isPending) return;
    adjust.mutate(
      {
        delta: -amount, reason: reason.trim(), managerPin: pin,
        ...(needsApprover ? { approverId, approverPin } : {}),
      },
      {
        onSuccess: () => {
          setAmountRaw('');
          setReason('');
          setPin('');
          setApproverId('');
          setApproverPin('');
          onClose();
        },
        onError: () => {
          setApproverPin('');
        },
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="max-w-md">
        <DialogTitle>Adjust B2B balance — {customerName}</DialogTitle>
        <DialogDescription className="sr-only">
          Write down part of what the customer owes. Requires a manager PIN and posts a journal entry.
        </DialogDescription>

        <form
          onSubmit={(e) => { e.preventDefault(); submit(); }}
          noValidate
          className="space-y-4"
        >
          {adjust.error && (
            <div role="alert" className="rounded-md border border-red bg-red-soft p-2 text-xs text-red-as-text">
              {adjustB2bBalanceErrorMessage(adjust.error.message)}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor={amountId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
              Write-down amount (IDR)
            </label>
            <Input
              id={amountId}
              type="number"
              inputMode="decimal"
              min="1"
              step="1"
              value={amountRaw}
              onChange={(e) => setAmountRaw(e.target.value)}
              aria-invalid={amountRaw !== '' && !amountValid}
              aria-describedby={hintId}
            />
            <p id={hintId} className="text-xs text-text-secondary">
              Lowers what the customer owes and settles their oldest open invoices. {B2B_INCREASE_HINT}
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor={reasonId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
              Reason
            </label>
            <Input
              id={reasonId}
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Write-off, correction, manual reconciliation…"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={pinId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
              Manager PIN
            </label>
            <Input
              id={pinId}
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </div>

          {needsApprover && (
            <SecondApproverField
              permission="b2b.balance.adjust"
              approverId={approverId}
              onApproverIdChange={setApproverId}
              pin={approverPin}
              onPinChange={setApproverPin}
            />
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={handleClose}>Cancel</Button>
            <Button type="submit" variant="ink" disabled={!valid || adjust.isPending}>
              {adjust.isPending ? 'Adjusting…' : 'Adjust balance'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
