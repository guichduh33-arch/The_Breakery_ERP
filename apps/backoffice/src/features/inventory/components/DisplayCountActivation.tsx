// apps/backoffice/src/features/inventory/components/DisplayCountActivation.tsx
//
// ADR-058, lot L3 — allumage du comptage bloquant (spécification 058x, 6.2 et
// 8) par `activate_display_count_v2` : geste du propriétaire, DÉFINITIF. Il
// remet chaque produit de vitrine au reste compté du jour choisi (veille ou
// jour courant), puis allume `display_count_blocks_close`, dans la même
// transaction. Aucun geste du back-office ne l'éteint.
//
// Risque nommé par la spécification (section 8) : un shift ancien resté
// ouvert retire la garde au vrai dernier shift. La boîte le rappelle et
// demande une confirmation explicite.

import { useId, useState, type JSX } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogDescription } from '@breakery/ui';
import { formatDateMediumWita, todayIsoDate } from '@breakery/utils';
import { Button, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { displayErrorText } from '../displayErrors.js';
import { previousIsoDate } from '../displayDayReview.js';
import { useActivateDisplayCount } from '../hooks/useDisplayDayReview.js';

interface Props {
  active: boolean;
  owner: boolean;
  /** Jour métier affiché ; l'amorçage lit son comptage. */
  day: string;
  hasCount: boolean;
}

export function DisplayCountActivation({ active, owner, day, hasCount }: Props): JSX.Element {
  const id = useId();
  const mutation = useActivateDisplayCount();
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (active) {
    return (
      <p role="status" className="rounded-md border border-border-subtle px-3 py-2 text-sm" data-testid="display-count-active">
        <span className="font-semibold text-success">End-of-day count is active.</span>{' '}
        The last shift of the day cannot close before the display count.
      </p>
    );
  }
  if (!owner) {
    return <p className="text-sm text-text-secondary">End-of-day count is not active yet. Only the owner can activate it.</p>;
  }

  const today = todayIsoDate();
  const dayAllowed = day === today || day === previousIsoDate(today);
  const blocker = !dayAllowed
    ? 'Choose yesterday or today to activate from that day’s count.'
    : !hasCount ? 'No display count was recorded on this day. Activation starts from an evening count.' : null;

  function close(next: boolean): void {
    if (next || mutation.isPending) return;
    setOpen(false);
    setChecked(false);
    setError(null);
  }

  function confirm(): void {
    if (!checked || mutation.isPending) return;
    setError(null);
    mutation.mutate(day, {
      onSuccess: ({ adjusted }) => {
        setOpen(false);
        setChecked(false);
        toast.success(adjusted === null
          ? 'End-of-day count activated.'
          : `End-of-day count activated. ${adjusted} display product${adjusted === 1 ? '' : 's'} set to the counted remaining.`);
      },
      onError: (e) => { setError(displayErrorText(e)); },
    });
  }

  return (
    <div className="space-y-2 rounded-md border border-border-subtle px-3 py-3" data-testid="display-count-activation">
      <p className="text-sm">
        <span className="font-semibold">End-of-day count is not active.</span>{' '}
        Shifts still close without a display count.
      </p>
      <Button variant="secondary" size="sm" disabled={blocker !== null} aria-describedby={blocker === null ? undefined : `${id}-blocker`}
        onClick={() => { setOpen(true); }}>
        Activate end-of-day count
      </Button>
      {blocker !== null && <p id={`${id}-blocker`} className="text-xs text-text-muted">{blocker}</p>}

      <Dialog open={open} onOpenChange={close}>
        <DialogContent className="max-w-lg" data-testid="display-count-activation-dialog">
          <DialogHeader>
            <DialogTitle>Activate the end-of-day count</DialogTitle>
            <DialogDescription>
              Each display product is set to the remaining quantity counted on {formatDateMediumWita(day)}. From then on,
              the last shift of the day cannot close before the evening display count.
            </DialogDescription>
          </DialogHeader>
          <div role="note" className="space-y-2 rounded-md border border-danger bg-danger-soft px-3 py-2 text-sm text-text-primary">
            <p className="font-semibold text-danger-as-text">This cannot be undone from the back-office.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Do it in the evening, after that day&rsquo;s display count and before the next day opens.</li>
              <li>Every till and every waiter tablet must already run the updated version.</li>
              <li>Check that no old shift is still open on another till: a forgotten open shift lets the real last shift close without the count.</li>
            </ul>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={checked} disabled={mutation.isPending}
              onChange={(e) => { setChecked(e.target.checked); }}
              className={`mt-0.5 h-4 w-4 accent-gold ${FOCUS_RING}`} />
            <span>I checked that all tills and tablets are updated and that no old shift is still open.</span>
          </label>
          {error !== null && (
            <p role="alert" className="rounded-md border border-danger bg-danger-soft px-3 py-2 text-sm text-danger-as-text">{error}</p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => { close(false); }} disabled={mutation.isPending}>Cancel</Button>
            <Button variant="ink" onClick={confirm} disabled={!checked || mutation.isPending}>
              {mutation.isPending ? 'Activating…' : 'Activate now'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
