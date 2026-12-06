// ADR-057 : contre-passer une écriture posée par le rapprochement. Ce
// formulaire ne recueille que le motif ; le PIN est demandé à la confirmation,
// comme pour toute écriture bancaire (BankAttemptDialog).
import { useState } from 'react';
import { Dialog, DialogDescription, Input } from '@breakery/ui';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import type { BankReverseSnapshot } from '@/lib/bankAttemptSchema.js';

export function BankReverseDialog({ reconciliationId, entryId, entryLabel, onClose, onReady }: {
  reconciliationId: string; entryId: string; entryLabel: string; onClose: () => void; onReady: (payload: BankReverseSnapshot) => void;
}) {
  const [reason,setReason] = useState('');
  const trimmed = reason.trim();
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}><DialogContent className="max-w-lg">
    <DialogTitle>Reverse bank entry</DialogTitle>
    <DialogDescription>Posts the opposite journal entry, dated today, and frees its bank lines and ledger lines so they can be matched again.</DialogDescription>
    <p className="text-sm">{entryLabel}</p>
    <label className="space-y-1 text-sm">Reason for reversal<Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></label>
    <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Close</Button>
      <Button disabled={trimmed.length < 3} onClick={() => onReady({ kind: 'reverse',reconciliationId,entryId,entryLabel,reason: trimmed })}>Review reversal</Button></div>
  </DialogContent></Dialog>;
}
