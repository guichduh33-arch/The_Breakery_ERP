// apps/backoffice/src/features/accounting/components/ReopenFiscalPeriodModal.tsx
// S1-03 — rouvre une période `closed`. Le geste est réservé au propriétaire et
// confirmé par PIN ; le serveur refuse une période `locked` ou un exercice déjà
// clôturé annuellement.
// ADR-052, décision 4 : le motif est obligatoire (3 à 500 caractères) ; tant
// qu'il manque, le bouton reste verrouillé et le dit.

import { useState, type JSX } from 'react';
import { Dialog, DialogDescription } from '@breakery/ui';
import { PinField } from '@/components/PinField.js';
import { Button, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/BackofficeUi.js';
import type { FiscalPeriodRow } from '../hooks/useFiscalPeriods.js';
import { useReopenFiscalPeriod } from '../hooks/useReopenFiscalPeriod.js';
import { fiscalPeriodLabel } from '../utils/fiscalPeriodLabel.js';
import { isPeriodReasonValid } from '../hooks/useCloseFiscalPeriod.js';
import { FOCUS_RING } from '@/components/focusRing.js';
// La table locale de ce modal a rejoint `rpcErrorCopy` (ADR-052), avec le
// nouveau refus `reason_required`.
import { PERIOD_REOPEN_ERRORS, rpcErrorCopy } from '../utils/rpcErrorCopy.js';

export interface ReopenFiscalPeriodModalProps {
  period:  FiscalPeriodRow;
  onClose: () => void;
}

export function ReopenFiscalPeriodModal({
  period, onClose,
}: ReopenFiscalPeriodModalProps): JSX.Element {
  const reopen = useReopenFiscalPeriod();
  const [pin, setPin]       = useState('');
  const [reason, setReason] = useState('');
  const [error, setError]   = useState<string | null>(null);
  const label = fiscalPeriodLabel(period.period_start, period.period_end);
  const reasonMissing = !isPeriodReasonValid(reason);

  function handleSubmit() {
    setError(null);
    if (reasonMissing) return;
    if (!/^\d{6}$/.test(pin)) {
      setError('PIN must be exactly 6 digits.');
      return;
    }
    reopen.mutate(
      { periodId: period.id, managerPin: pin, reason },
      {
        onSuccess: () => onClose(),
        onError:   (e) => setError(rpcErrorCopy(e.message, PERIOD_REOPEN_ERRORS)),
      },
    );
  }

  return (
    <Dialog open={true} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Reopen fiscal period</DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded border border-warning bg-warning-soft px-3 py-2 text-xs text-warning">
            Reopening <strong>{label}</strong> lets journal entries be posted in
            this period again. This action is audit-logged.
          </div>

          <div>
            <label htmlFor="fp-reopen-reason" className="block text-sm">Reason</label>
            {/* Premier champ requis : il prend le focus (le PIN l'avait). */}
            <textarea
              autoFocus
              id="fp-reopen-reason"
              value={reason}
              maxLength={500}
              rows={2}
              onChange={(e) => setReason(e.target.value)}
              className={`mt-1 w-full rounded border border-border-strong p-2 text-sm placeholder:text-text-muted ${FOCUS_RING}`}
              placeholder="Why this period must take entries again"
              data-testid="fp-reopen-reason"
            />
          </div>

          <label className="flex flex-col text-sm">
            Owner PIN (6 digits)
            <PinField
              value={pin}
              onValueChange={setPin}
              data-testid="fp-reopen-pin"
            />
          </label>
        </div>

        {error !== null && (
          <div
            role="alert"
            className="rounded border border-red bg-red-soft px-3 py-2 text-sm text-red"
            data-testid="fp-reopen-error"
          >
            {error}
          </div>
        )}

        <DialogFooter className="items-center">
          {reasonMissing && (
            <p id="fp-reopen-reason-hint" className="mr-auto text-xs text-text-muted" data-testid="fp-reopen-reason-hint">
              Give a reason of 3 to 500 characters to reopen this period.
            </p>
          )}
          <Button variant="secondary" onClick={onClose} disabled={reopen.isPending}>
            Cancel
          </Button>
          <Button
            variant="ink"
            onClick={handleSubmit}
            disabled={reopen.isPending || reasonMissing}
            aria-describedby={reasonMissing ? 'fp-reopen-reason-hint' : undefined}
            data-testid="fp-reopen-submit"
          >
            {reopen.isPending ? 'Submitting…' : 'Reopen period'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
