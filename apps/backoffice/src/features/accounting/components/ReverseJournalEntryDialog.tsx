// apps/backoffice/src/features/accounting/components/ReverseJournalEntryDialog.tsx
//
// ADR-052, décisions 1 à 3 — contre-passer une écriture manuelle.
//
// La conséquence se lit AVANT le PIN (panneau commun du lot F1) : chaque ligne
// de l'originale, débit et crédit échangés, la date du jour, et
// l'irréversibilité. Le motif est obligatoire (3 à 500 caractères, comme le
// serveur) : tant qu'il manque, le bouton reste verrouillé et le dit.

import { useState, type JSX } from 'react';
import { Dialog, DialogDescription } from '@breakery/ui';
import { Button, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/BackofficeUi.js';
import { PinField } from '@/components/PinField.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { formatDateMediumWita, todayIsoDate } from '@breakery/utils';
import { ConsequencePanel, type ConsequenceRow } from './ConsequencePanel.js';
import type { JournalEntryRow } from '../hooks/useJournalEntries.js';
import type { JournalEntryLineRow } from '../hooks/useJournalEntryLines.js';
import {
  isReversalReasonValid,
  useReverseManualJournalEntry,
  type ReverseManualJeResult,
} from '../hooks/useReverseManualJournalEntry.js';
import { REVERSAL_ERRORS, rpcErrorCopy } from '../utils/rpcErrorCopy.js';

export interface ReverseJournalEntryDialogProps {
  entry:   Pick<JournalEntryRow, 'id' | 'entry_number'>;
  lines:   readonly JournalEntryLineRow[];
  onClose: () => void;
  onReversed: (result: ReverseManualJeResult) => void;
}

/** Lignes de la contre-passation : chaque débit devient un crédit, et inversement. */
export function reversalRows(lines: readonly JournalEntryLineRow[]): ConsequenceRow[] {
  return lines
    .filter((l) => l.debit > 0 || l.credit > 0)
    .map((l): ConsequenceRow => {
      const account = { code: l.account_code === '' ? null : l.account_code, name: l.account_name };
      // Un débit de l'originale part au crédit : même sens que « Paid from »
      // dans les autres panneaux (−) ; un crédit part au débit (+).
      return l.debit > 0
        ? { id: l.id, role: 'Credit', account, amount: l.debit, direction: 'out' }
        : { id: l.id, role: 'Debit', account, amount: l.credit, direction: 'in' };
    });
}

const LABEL = 'block text-sm font-medium';

export function ReverseJournalEntryDialog({
  entry, lines, onClose, onReversed,
}: ReverseJournalEntryDialogProps): JSX.Element {
  const reverse = useReverseManualJournalEntry();
  const [reason, setReason] = useState('');
  const [pin, setPin]       = useState('');
  const [error, setError]   = useState<string | null>(null);

  const rows = reversalRows(lines);
  const today = formatDateMediumWita(todayIsoDate());
  const reasonOk = isReversalReasonValid(reason);
  const pinOk = /^\d{6}$/.test(pin);
  // Une seule raison à la fois, la première qui manque : c'est elle qu'il faut lever.
  const blocker = rows.length === 0
    ? 'The lines of this entry are not loaded, so the reversal cannot be shown.'
    : !reasonOk
      ? 'Give a reason of 3 to 500 characters to reverse this entry.'
      : !pinOk
        ? 'Enter your 6-digit PIN to confirm.'
        : null;

  function handleSubmit(): void {
    if (blocker !== null || reverse.isPending) return;
    setError(null);
    reverse.mutate(
      { entryId: entry.id, reason, managerPin: pin },
      {
        onSuccess: (result) => onReversed(result),
        onError: (e) => {
          // Un PIN faux se ressaisit : seul le PIN est vidé, le motif reste.
          if (e.message === 'invalid_pin') setPin('');
          setError(rpcErrorCopy(e.message, REVERSAL_ERRORS));
        },
      },
    );
  }

  return (
    <Dialog open={true} onOpenChange={(o) => { if (!o && !reverse.isPending) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Reverse {entry.entry_number}</DialogTitle>
          <DialogDescription>
            Posts a new entry dated today that cancels this one. The original stays in the journal,
            linked to its reversal.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <ConsequencePanel
            testId="je-reverse-consequence"
            rows={rows}
            footnote={
              <>
                Dated <span className="font-data tabular-nums" data-testid="je-reverse-date">{today}</span>.
                {' '}This cannot be undone: {entry.entry_number} cannot be reversed again, and the
                reversal itself cannot be reversed. Post a new entry for the correct amounts.
              </>
            }
          />

          <div>
            <label htmlFor="je-reverse-reason" className={LABEL}>Reason</label>
            <textarea
              id="je-reverse-reason"
              value={reason}
              maxLength={500}
              rows={2}
              onChange={(e) => setReason(e.target.value)}
              className={`mt-1 w-full rounded border border-border-strong p-2 text-sm placeholder:text-text-muted ${FOCUS_RING}`}
              placeholder="Why this entry is cancelled"
              data-testid="je-reverse-reason"
            />
          </div>

          <div>
            <label htmlFor="je-reverse-pin" className={LABEL}>Your PIN (6 digits)</label>
            <PinField
              id="je-reverse-pin"
              value={pin}
              onValueChange={setPin}
              className="mt-1"
              data-testid="je-reverse-pin"
            />
          </div>
        </div>

        {error !== null && (
          <p role="alert" className="text-sm text-danger-as-text" data-testid="je-reverse-error">{error}</p>
        )}

        <DialogFooter className="items-center">
          {blocker !== null && (
            <p id="je-reverse-blocker" className="mr-auto text-xs text-text-muted" data-testid="je-reverse-blocker">
              {blocker}
            </p>
          )}
          <Button variant="secondary" onClick={onClose} disabled={reverse.isPending}>Cancel</Button>
          <Button
            variant="ink"
            onClick={handleSubmit}
            disabled={blocker !== null || reverse.isPending}
            aria-describedby={blocker === null ? undefined : 'je-reverse-blocker'}
            data-testid="je-reverse-submit"
          >
            {reverse.isPending ? 'Reversing…' : 'Reverse entry'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
