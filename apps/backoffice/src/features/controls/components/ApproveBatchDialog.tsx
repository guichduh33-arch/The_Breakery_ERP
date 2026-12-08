// apps/backoffice/src/features/controls/components/ApproveBatchDialog.tsx
//
// ADR-061 — confirmation puis exécution d'un lot d'éléments conformes.
// Trois temps : récapitulatif (nombre, total, PIN pour les dépenses) →
// exécution SÉQUENTIELLE avec progression → résumé « X approved, Y failed ».
// Le PIN est demandé UNE fois pour le lot ; au premier refus de PIN, le lot
// s'arrête : retenter les éléments suivants avec le même PIN compterait vers
// le verrouillage du compte.

import { useState, type JSX } from 'react';
import { Dialog, DialogDescription } from '@breakery/ui';
import { formatCurrency } from '@breakery/utils';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { PIN_LENGTH, PinField } from '@/components/PinField.js';
import { GROUP_TITLES, runSequential, type BatchOutcome, type ConformingKind } from '../conformingContract.js';

export interface BatchItem {
  id: string;
  label: string;
  amount: number;
  /** Valide UN élément ; reçoit le PIN du lot (ignoré hors dépenses). */
  run: (pin: string) => Promise<void>;
}

export interface BatchRequest {
  kind: ConformingKind;
  items: BatchItem[];
}

interface Props {
  request: BatchRequest | null;
  onClose: () => void;
  /** Appelé une fois le lot terminé (rafraîchissement des files). */
  onFinished: (kind: ConformingKind) => Promise<void> | void;
}

type Phase =
  | { step: 'confirm' }
  | { step: 'running'; done: number }
  | { step: 'done'; outcomes: BatchOutcome[]; stopped: string | null };

export function ApproveBatchDialog({ request, onClose, onFinished }: Props): JSX.Element {
  const [phase, setPhase] = useState<Phase>({ step: 'confirm' });
  const [pin, setPin] = useState('');
  const needsPin = request?.kind === 'expenses';
  const items = request?.items ?? [];
  const total = items.reduce((s, i) => s + i.amount, 0);
  const running = phase.step === 'running';

  const close = (): void => {
    if (running) return;
    setPhase({ step: 'confirm' }); setPin('');
    onClose();
  };

  const start = async (): Promise<void> => {
    if (request === null || items.length === 0) return;
    if (needsPin && pin.length !== PIN_LENGTH) return;
    const batchPin = pin;
    setPin('');
    setPhase({ step: 'running', done: 0 });
    const result = await runSequential(
      items,
      (i) => ({ id: i.id, label: i.label }),
      (i) => i.run(batchPin),
      (done) => setPhase({ step: 'running', done }),
    );
    setPhase({ step: 'done', ...result });
    await onFinished(request.kind);
  };

  const title = request === null ? '' : `Approve ${GROUP_TITLES[request.kind].toLowerCase()}`;

  return (
    <Dialog open={request !== null} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="max-w-lg" data-testid="controls-batch-dialog">
        <DialogTitle>{title}</DialogTitle>

        {phase.step === 'confirm' && (
          <>
            <DialogDescription data-testid="controls-batch-recap">
              {items.length} item{items.length === 1 ? '' : 's'} for a total of {formatCurrency(total)}. Each item is
              approved in your name, one at a time, through its usual approval.
            </DialogDescription>
            {needsPin && (
              <div>
                <label htmlFor="controls-batch-pin" className="block text-sm font-medium">Your PIN</label>
                <PinField id="controls-batch-pin" value={pin} onValueChange={setPin} className="mt-1 w-40" data-testid="controls-batch-pin" />
                <p className="mt-1 text-xs text-text-muted">
                  Asked once for the batch. A wrong PIN stops the batch at once.
                </p>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={close}>Cancel</Button>
              <Button
                type="button" variant="ink" size="sm"
                disabled={items.length === 0 || (needsPin && pin.length !== PIN_LENGTH)}
                onClick={() => { void start(); }}
                data-testid="controls-batch-confirm"
              >
                Approve {items.length}
              </Button>
            </div>
          </>
        )}

        {phase.step === 'running' && (
          <p role="status" className="text-sm text-text-secondary" data-testid="controls-batch-progress">
            Approving… {phase.done} of {items.length} done.
          </p>
        )}

        {phase.step === 'done' && <BatchSummary outcomes={phase.outcomes} stopped={phase.stopped} total={items.length} onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}

function BatchSummary({ outcomes, stopped, total, onClose }: {
  outcomes: BatchOutcome[]; stopped: string | null; total: number; onClose: () => void;
}): JSX.Element {
  const approved = outcomes.filter((o) => o.ok).length;
  const failed = outcomes.filter((o) => !o.ok);
  const skipped = total - outcomes.length;
  return (
    <>
      <p role="status" className="text-sm font-medium text-text-primary" data-testid="controls-batch-summary">
        {approved} approved, {failed.length} failed{skipped > 0 ? `, ${skipped} not processed` : ''}.
      </p>
      {stopped !== null && (
        <p role="alert" className="text-sm text-danger-as-text" data-testid="controls-batch-stopped">
          Batch stopped: {stopped}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="max-h-48 space-y-1 overflow-y-auto text-sm" data-testid="controls-batch-failures">
          {failed.map((o) => (
            <li key={o.id}>
              <span className="font-medium text-text-primary">{o.label}</span>
              <span className="text-text-secondary"> — {o.reason}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end">
        <Button type="button" variant="ink" size="sm" onClick={onClose} data-testid="controls-batch-close">Done</Button>
      </div>
    </>
  );
}
