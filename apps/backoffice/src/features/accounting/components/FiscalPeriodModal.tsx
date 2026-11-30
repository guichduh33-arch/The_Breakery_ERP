// apps/backoffice/src/features/accounting/components/FiscalPeriodModal.tsx
// Session 26b / Wave 5 — Close (or lock) a fiscal period.
//   Step 1 : period selector + "lock backdating" checkbox + summary
//   Step 2 : PIN entry + confirm.
//   Gate : permission accounting.period.close (enforced by RPC).

import { useEffect, useRef, useState, type JSX } from 'react';
import { Input, Select, Dialog, DialogDescription } from '@breakery/ui';
import { Button, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/BackofficeUi.js';
import { useFiscalPeriods, type FiscalPeriodRow } from '../hooks/useFiscalPeriods.js';
import { useCloseFiscalPeriod } from '../hooks/useCloseFiscalPeriod.js';
import { fiscalPeriodLabel } from '../utils/fiscalPeriodLabel.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { fiscalPeriodStatusLabel } from '../utils/financeLabels.js';
import { PERIOD_CLOSE_ERRORS, rpcErrorCopy } from '../utils/rpcErrorCopy.js';
import { todayIsoDate } from '@breakery/utils';

export interface FiscalPeriodModalProps {
  onClose: () => void;
  /** Optionally pre-select a period (passed from list). */
  initialPeriodId?: string | undefined;
  /** Ouvre directement en mode verrouillage (bouton « Lock » d'une période close). */
  initialLock?: boolean | undefined;
}

export function FiscalPeriodModal({
  onClose, initialPeriodId, initialLock,
}: FiscalPeriodModalProps): JSX.Element {
  const periods = useFiscalPeriods();
  const closePeriod = useCloseFiscalPeriod();

  const [step, setStep]           = useState<1 | 2>(1);
  const [periodId, setPeriodId]   = useState<string>(initialPeriodId ?? '');
  const [lock, setLock]           = useState(initialLock === true);
  const [pin, setPin]             = useState('');
  const [error, setError]         = useState<string | null>(null);

  // « Next → » remplace tout le corps du dialogue, mais Radix laisse le focus
  // sur un bouton de pied qui a changé de sens sous les doigts : l'opérateur
  // arrivait à l'étape du PIN sans savoir qu'un champ l'attendait, et devait
  // tabuler à l'aveugle depuis le bas (WCAG 2.4.3). Le seul champ de l'étape 2
  // prend donc le focus, ce qui fait AUSSI annoncer son étiquette.
  const pinRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (step === 2) pinRef.current?.focus();
  }, [step]);

  const openable: FiscalPeriodRow[] = (periods.data ?? []).filter(
    (p) => p.status === 'open' || (p.status === 'closed' && true /* allow re-lock */),
  );
  const selectedPeriod = (periods.data ?? []).find((p) => p.id === periodId) ?? null;
  // Le contrôle de période est appelé par tous les émetteurs d'écriture,
  // vente comprise : fermer le mois en cours arrête la caisse. On le dit
  // avant le PIN, pas après le premier ticket refusé.
  const today = todayIsoDate();
  const closesCurrentPeriod = selectedPeriod !== null
    && selectedPeriod.status === 'open'
    && selectedPeriod.period_start <= today
    && today <= selectedPeriod.period_end;

  function handleNext() {
    setError(null);
    if (periodId === '') {
      setError('Pick a period.');
      return;
    }
    if (selectedPeriod?.status === 'locked') {
      setError('This period is already locked.');
      return;
    }
    if (selectedPeriod?.status === 'closed' && !lock) {
      setError('This period is already closed. Tick "lock" to lock it.');
      return;
    }
    setStep(2);
  }

  function handleSubmit() {
    setError(null);
    if (pin.length !== 6 || !/^\d{6}$/.test(pin)) {
      setError('PIN must be exactly 6 digits.');
      return;
    }
    closePeriod.mutate(
      { periodId, managerPin: pin, lock },
      {
        onSuccess: () => onClose(),
        // Lot F3 : le refus de la RPC se dit en phrase, jamais en code brut.
        onError:   (e) => setError(rpcErrorCopy(e.message, PERIOD_CLOSE_ERRORS)),
      },
    );
  }

  return (
    <Dialog open={true} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{lock ? 'Lock' : 'Close'} fiscal period</DialogTitle>
          <DialogDescription>Step {step} of 2</DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-4">
            <label className="flex flex-col text-sm">
              Period
              <Select
                value={periodId}
                onChange={(e) => {
                  // Lot F1 : la case « lock » suit la période choisie. Sans cela, un
                  // modal ouvert par « Lock » sur une période close, puis repointé
                  // sur une période ouverte, la fermait ET la verrouillait d'un geste.
                  setPeriodId(e.target.value);
                  setLock((periods.data ?? []).find((p) => p.id === e.target.value)?.status === 'closed');
                }}
                className="mt-1"
                data-testid="fp-modal-period-select"
              >
                <option value="">— select a period —</option>
                {openable.map((p) => (
                  <option key={p.id} value={p.id}>
                    {fiscalPeriodLabel(p.period_start, p.period_end)} ({fiscalPeriodStatusLabel(p.status)})
                  </option>
                ))}
              </Select>
            </label>

            {/* Le `<label>` implicite englobait le paragraphe entier : le nom
                accessible de la case devenait « Lock (no backdating) Once
                locked, no JE can be inserted… », soit deux phrases annoncées à
                chaque passage sur le contrôle. L'étiquette se réduit au nom du
                geste, l'explication est rattachée par `aria-describedby` — elle
                se lit une fois, à la demande. */}
            <div className="flex items-start gap-2 text-sm">
              <input
                id="fp-modal-lock"
                type="checkbox"
                checked={lock}
                onChange={(e) => setLock(e.target.checked)}
                className={`mt-1 ${FOCUS_RING}`}
                aria-describedby="fp-modal-lock-help"
                data-testid="fp-modal-lock-checkbox"
              />
              <div>
                <label htmlFor="fp-modal-lock" className="font-semibold">
                  Lock (no backdating)
                </label>
                <div id="fp-modal-lock-help" className="text-xs text-text-secondary">
                  Once locked, nothing can be posted with a date in this period —
                  not even by an admin. Use it to seal a closed period for good.
                </div>
              </div>
            </div>

            {selectedPeriod && (
              <div className="rounded border border-border-subtle bg-bg-overlay px-3 py-2 text-xs">
                <div>Period: {fiscalPeriodLabel(selectedPeriod.period_start, selectedPeriod.period_end)}</div>
                <div>Current status: <span className="font-semibold">{fiscalPeriodStatusLabel(selectedPeriod.status)}</span></div>
                <div>New status: <span className="font-semibold">{fiscalPeriodStatusLabel(lock ? 'locked' : 'closed')}</span></div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            {/* `role="alert"` : cet avertissement n'existe pas au montage, il
                APPARAÎT au passage à l'étape 2 — et il annonce le geste le plus
                irréversible de l'application. Sans rôle, il ne se lit qu'en
                revenant en arrière dans le document ; avec, il est annoncé au
                moment où il paraît (WCAG 4.1.3). */}
            <div
              role="alert"
              className="rounded border border-warning bg-warning-soft px-3 py-2 text-xs text-warning"
            >
              You are about to <strong>{lock ? 'LOCK' : 'CLOSE'}</strong> period{' '}
              <strong>
                {selectedPeriod === null
                  ? '—'
                  : fiscalPeriodLabel(selectedPeriod.period_start, selectedPeriod.period_end)}
              </strong>.
              {lock
                ? 'This action is audit-logged. A locked period can never be reopened.'
                : 'This action is audit-logged. Only the business owner can reopen a closed period.'}
            </div>
            {closesCurrentPeriod && (
              <div
                role="alert"
                className="rounded border border-red bg-red-soft px-3 py-2 text-xs text-red"
                data-testid="fp-modal-current-period-warning"
              >
                This period contains today. While it is closed, the POS cannot
                record sales, and no purchase, expense or stock entry can be posted.
              </div>
            )}
            <label className="flex flex-col text-sm">
              Manager PIN (6 digits)
              <Input
                ref={pinRef}
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                data-testid="fp-modal-pin"
              />
            </label>
          </div>
        )}

        {error !== null && (
          <div
            role="alert"
            className="rounded border border-red bg-red-soft px-3 py-2 text-sm text-red"
            data-testid="fp-modal-error"
          >
            {error}
          </div>
        )}

        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={closePeriod.isPending}>
            Cancel
          </Button>
          {step === 1 && (
            <Button variant="ink" onClick={handleNext} data-testid="fp-modal-next">Next →</Button>
          )}
          {step === 2 && (
            <>
              <Button variant="ghost" onClick={() => setStep(1)} disabled={closePeriod.isPending}>
                ← Back
              </Button>
              <Button
                variant="ink"
                onClick={handleSubmit}
                disabled={closePeriod.isPending}
                data-testid="fp-modal-submit"
              >
                {/* Lot F3 : le bouton final nomme le geste, pas « Confirm ». */}
                {closePeriod.isPending
                  ? (lock ? 'Locking…' : 'Closing…')
                  : (lock ? 'Lock period' : 'Close period')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
