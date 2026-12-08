// apps/pos/src/features/shift/components/CloseShiftModal.tsx
// Session 13 / Phase 3.C — full-screen modal to count cash, preview
// variance, and post the close via close_shift_v16.
//
// LOT 4 (POS P0 hardening, audit 2026-06-25) — BLIND CASH COUNT. The cashier
// must enter the physically-counted cash WITHOUT seeing the system-expected
// amount or the live variance. Otherwise they can tune their count to match
// the expected figure, masking a till skim. The expected/variance are only
// revealed AFTER the count is submitted (step 'review'). The above-threshold
// note requirement still applies, on the review step.

import { useMemo, useState, type JSX } from 'react';
import { Button, Currency, FullScreenModal, Select } from '@breakery/ui';
// Critique run 2 (2026-08-14 P2) — une seule notation des milliers sur le
// parcours d'argent : formatIdr, le formatteur unique (id-ID depuis
// l'arbitrage du 2026-08-13, voir packages/utils/src/idr.ts), jamais un
// toLocaleString local qui divergerait à la prochaine bascule de locale.
import { formatIdr } from '@breakery/utils';
import { toast } from 'sonner';
import { sumDenominations } from '@breakery/domain';
import { DisplayCountRequiredError, useCloseShift } from '../hooks/useCloseShift';
import { DisplayCountRequiredNotice } from './DisplayCountRequiredNotice';
import { useDenominationCountEnabled } from '../hooks/useDenominationCountEnabled';
import { DenominationGrid } from './DenominationGrid';
import { OpenCashDrawerButton } from './OpenCashDrawerButton';
import { useLoginUsers } from '@/features/auth/hooks/useLoginUsers';
import { useEnabledPaymentMethods } from '@/features/settings/hooks/useEnabledPaymentMethods';
import { VarianceWarningBadge, shouldShowWarning } from './VarianceWarningBadge';

// S66 (12 D2.1) — role NAMES (list_login_users_v1 exposes roles.name, not the
// code) whose holders can approve a large variance. Kept in sync with the
// shift.variance.approve seed (_118: MANAGER/ADMIN/SUPER_ADMIN); the server
// re-checks the permission regardless, so a drift here only mis-filters the
// picker, never bypasses the gate.
const APPROVER_ROLE_NAMES = ['Manager', 'Admin', 'Super Admin'];

export interface CloseShiftModalProps {
  open:               boolean;
  sessionId:          string;
  /** Computed from server hint: opening + cash sales + cash_in - cash_out. */
  expectedCash:       number;
  thresholdAbs:       number;
  thresholdPct:       number;
  /** S66 — manager-PIN thresholds (higher tier than the note thresholds). */
  pinThresholdAbs:    number;
  pinThresholdPct:    number;
  onClose:            () => void;
  onClosed?:          (variance: number) => void;
}

type Step = 'count' | 'review';

export function CloseShiftModal({
  open,
  sessionId,
  expectedCash,
  thresholdAbs,
  thresholdPct,
  pinThresholdAbs,
  pinThresholdPct,
  onClose,
  onClosed,
}: CloseShiftModalProps): JSX.Element {
  const [amountStr, setAmountStr] = useState('');
  // S67 (12 D2.2/D2.3) — three-way count: QRIS/card terminal totals, entered
  // blind alongside cash (no expected shown for any volet on this step).
  const [qrisStr, setQrisStr] = useState('');
  const [cardStr, setCardStr] = useState('');
  // S67 — closing-cash denomination grid, opt-in via business_config flag.
  const [denoms, setDenoms] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  // Blind count: stay on 'count' until the cashier commits their figure; the
  // expected cash and variance are hidden entirely on this step.
  const [step, setStep] = useState<Step>('count');
  // S66 — manager approval on large variances.
  const [approverId, setApproverId] = useState('');
  const [managerPin, setManagerPin] = useState('');
  // S72 audit P1: the blind count hides the non-cash expected amounts, so the
  // client cannot replicate the server's 3-volet OR for the note/PIN gates
  // (close_shift_v16). When a QRIS/card-only variance trips a server gate, reveal
  // the matching section from the server's rejection instead of dead-locking on
  // a toast with no field to fill.
  const [serverPinRequired, setServerPinRequired] = useState(false);
  const [serverNoteRequired, setServerNoteRequired] = useState(false);
  // Lot 2 harden — l'échec serveur ne sortait qu'en toast (4 s) : il vit
  // aussi inline, au-dessus des boutons (WCAG 3.3.1).
  const [submitError, setSubmitError] = useState<string | null>(null);
  // ADR-058 — refus faute de comptage de vitrine : accès direct au comptage.
  const [countRequired, setCountRequired] = useState(false);
  const closeMut = useCloseShift();
  const loginUsers = useLoginUsers();
  const denomEnabled = useDenominationCountEnabled();
  const enabledMethods = useEnabledPaymentMethods();
  // Lot B (ADR-006 déc. 9) — le volet QRIS agrège aussi les e-wallets
  // (bucket serveur close_shift_v16) : le champ de comptage doit apparaître
  // dès qu'un tender du bucket est activé, même si 'qris' seul ne l'est pas.
  const qrisVisible = enabledMethods.has('qris') || enabledMethods.has('gopay')
    || enabledMethods.has('ovo') || enabledMethods.has('dana');
  const cardVisible = enabledMethods.has('card') || enabledMethods.has('edc');

  const counted = denomEnabled ? sumDenominations(denoms) : Number(amountStr || '0');
  const variance = useMemo(() => counted - expectedCash, [counted, expectedCash]);

  // S67 — cash volet is "empty" per the active input mode; the two non-cash
  // volets (when visible) are required-but-zero-allowed, per the "blind
  // count" invariant — nothing here reveals an expected amount.
  const cashEmpty = denomEnabled
    ? counted <= 0 && Object.keys(denoms).length === 0
    : amountStr === '';
  const nonCashIncomplete = (qrisVisible && qrisStr === '') || (cardVisible && cardStr === '');

  // P1-2 (S43): above-threshold variance requires an explanatory note before
  // the shift can be closed. Same predicate as the VarianceWarningBadge so the
  // note requirement kicks in exactly when the badge shows.
  const overThreshold = shouldShowWarning(variance, expectedCash, thresholdAbs, thresholdPct);
  // A note is required when the cash variance trips the local threshold OR the
  // server rejected a prior submit for a non-cash volet variance (S72).
  const noteRequired = step === 'review' && (overThreshold || serverNoteRequired) && notes.trim() === '';

  // S66 (12 D2.1): above the higher PIN thresholds, a designated manager must
  // approve. Same predicate shape as the note guard, mirrored server-side in
  // close_shift_v16 (pin_approval_required) — the UI block is a convenience,
  // the RPC is the authority. S72: also honoured when the server rejected a
  // prior submit (a QRIS/card-only variance the blind client can't see).
  const pinRequired = step === 'review'
    && (shouldShowWarning(variance, expectedCash, pinThresholdAbs, pinThresholdPct) || serverPinRequired);
  const approvers = (loginUsers.data ?? []).filter((u) => APPROVER_ROLE_NAMES.includes(u.role));
  const pinIncomplete = pinRequired && (approverId === '' || !/^\d{6}$/.test(managerPin));

  function handleConfirmCount(): void {
    if (cashEmpty) {
      toast.error('Enter the counted cash amount.');
      return;
    }
    if (nonCashIncomplete) {
      toast.error('Enter every counted tender total (0 is allowed).');
      return;
    }
    setStep('review');
  }

  async function handleSubmit(): Promise<void> {
    if (cashEmpty) {
      toast.error('Enter the counted cash amount.');
      return;
    }
    if (nonCashIncomplete) {
      toast.error('Enter every counted tender total (0 is allowed).');
      return;
    }
    setSubmitError(null);
    try {
      const payload: {
        session_id: string;
        counted_cash: number;
        notes?: string;
        approver_id?: string;
        manager_pin?: string;
        counted_qris?: number;
        counted_card?: number;
        denominations?: Record<string, number>;
      } = {
        session_id: sessionId,
        counted_cash: counted,
      };
      if (notes !== '') payload.notes = notes;
      if (pinRequired) {
        payload.approver_id = approverId;
        payload.manager_pin = managerPin;
      }
      if (qrisVisible) payload.counted_qris = Number(qrisStr || '0');
      if (cardVisible) payload.counted_card = Number(cardStr || '0');
      if (denomEnabled) payload.denominations = denoms;
      const result = await closeMut.mutateAsync(payload);
      // Idempotent replay (double-submit race) returns a slim envelope without
      // `variance` — never dereference it blindly.
      const resultVariance = result.variance ?? 0;
      toast.success(
        resultVariance === 0
          ? 'Shift closed (balanced).'
          : `Shift closed — variance ${resultVariance > 0 ? '+' : ''}${formatIdr(resultVariance)}.`,
      );
      onClosed?.(resultVariance);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to close shift';
      // S72 audit P1: a non-cash volet variance the blind client couldn't see
      // trips a server gate — reveal the matching field so the cashier can
      // resubmit instead of looping on a toast.
      if (msg.includes('Manager approval is required')) setServerPinRequired(true);
      if (msg.includes('A note is required')) setServerNoteRequired(true);
      setCountRequired(err instanceof DisplayCountRequiredError);
      setSubmitError(msg);
      toast.error(msg);
    }
  }

  return (
    <FullScreenModal open={open} onOpenChange={(o) => { if (!o) onClose(); }} accessibleTitle="Close shift">
      {/* max-h + scroll : sur un écran tablette (~800px) le contenu (numpad +
          notes + footer) dépasse le viewport et le bouton Close devenait
          inatteignable (constaté à l'audit POS 2026-06-12). */}
      <div className="m-auto min-h-0 bg-bg-overlay rounded-xl p-4 sm:p-8 max-w-md w-full shadow-modal space-y-6 max-h-[92dvh] overflow-y-auto">
        <header className="flex items-center justify-between">
          <h2 className="font-semibold text-2xl">Close Shift</h2>
          {/* Variance badge is part of the reveal — never shown during the
              blind count step. */}
          {step === 'review' && (
            <VarianceWarningBadge
              variance={variance}
              expectedCash={expectedCash}
              thresholdAbs={thresholdAbs}
              thresholdPct={thresholdPct}
            />
          )}
        </header>

        {step === 'count' && <OpenCashDrawerButton />}

        {step === 'count' && (
          <p className="text-xs text-text-secondary">
            Count the physical cash in the drawer and enter the total. The
            expected amount stays hidden until you confirm your count.
          </p>
        )}

        <section className="space-y-3 rounded-md bg-bg-input p-3 text-sm">
          {/* Expected cash is hidden during the blind count to prevent the
              cashier tuning their count to the system figure (LOT 4). */}
          {step === 'review' && (
            <Row label="Expected cash" value={<Currency amount={expectedCash} emphasis="normal" />} />
          )}
          <Row
            label="Counted cash"
            value={
              <span className="font-mono tabular-nums text-text-primary">
                {formatIdr(denomEnabled ? counted : Number(amountStr || '0'))}
              </span>
            }
          />
          {step === 'review' && (
            <Row
              label="Variance"
              value={
                <span
                  data-testid="variance-preview"
                  className={
                    variance === 0
                      ? 'font-mono tabular-nums text-text-primary'
                      : variance > 0
                        ? 'font-mono tabular-nums text-green'
                        : 'font-mono tabular-nums text-red-as-text'
                  }
                >
                  {variance > 0 ? '+' : ''}{formatIdr(variance)}
                </span>
              }
            />
          )}
          {/* S67 — non-cash volets: counted-only on review, no client-side
              expected/variance (the RPC is the authority; see review-step
              note below). Cash stays the sole volet with a client-computed
              variance, since it's the one the note/PIN gates key off. */}
          {step === 'review' && qrisVisible && (
            <Row
              label="QRIS + e-wallets counted"
              value={<span className="font-mono tabular-nums text-text-primary">{formatIdr(Number(qrisStr || '0'))}</span>}
            />
          )}
          {step === 'review' && cardVisible && (
            <Row
              label="Card + EDC counted"
              value={<span className="font-mono tabular-nums text-text-primary">{formatIdr(Number(cardStr || '0'))}</span>}
            />
          )}
        </section>

        {step === 'review' && (qrisVisible || cardVisible) && (
          <p className="text-xs text-text-secondary">
            Non-cash tenders are reconciled server-side at close; any large variance
            will ask for a note or manager approval.
          </p>
        )}

        {/* 2026-09-01 — le cash avait son PROPRE pavé numérique en ligne, alors
            que QRIS et Card ouvrent le clavier virtuel du bas : deux pavés
            identiques s'affichaient en même temps dès qu'on touchait un volet
            non-cash. Le cash devient un champ comme les deux autres, servi par
            l'unique clavier du bas. La saisie par dénominations garde sa
            grille dédiée — ce n'est pas un pavé, il n'y a pas de doublon. */}
        {step === 'count' && (
          denomEnabled
            ? <DenominationGrid value={denoms} onChange={setDenoms} />
            : (
              <section className="space-y-1">
                <label htmlFor="counted_cash" className="text-xs uppercase tracking-wide text-text-secondary">
                  Cash total (drawer count)
                </label>
                <input
                  id="counted_cash"
                  data-testid="counted-cash-input"
                  data-vkp="numeric"
                  type="text"
                  inputMode="numeric"
                  aria-required="true"
                  placeholder="0"
                  className="w-full min-h-[44px] bg-bg-input border border-border-subtle rounded-md p-3 text-sm font-mono tabular-nums focus:outline-none focus:border-gold min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value.replace(/\D/g, ''))}
                />
              </section>
            )
        )}

        {/* S67 — blind entry for the non-cash volets: no expected shown here
            either. Required-when-visible (0 accepted) before Confirm count. */}
        {step === 'count' && qrisVisible && (
          <section className="space-y-1">
            <label htmlFor="counted_qris" className="text-xs uppercase tracking-wide text-text-secondary">
              QRIS + e-wallets total (terminal report)
            </label>
            <input
              id="counted_qris"
              data-testid="counted-qris-input"
              data-vkp="numeric"
              type="text"
              inputMode="numeric"
              aria-required="true"
              placeholder="0"
              className="w-full min-h-[44px] bg-bg-input border border-border-subtle rounded-md p-3 text-sm font-mono tabular-nums focus:outline-none focus:border-gold min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
              value={qrisStr}
              onChange={(e) => setQrisStr(e.target.value.replace(/\D/g, ''))}
            />
          </section>
        )}
        {step === 'count' && cardVisible && (
          <section className="space-y-1">
            <label htmlFor="counted_card" className="text-xs uppercase tracking-wide text-text-secondary">
              Card + EDC total (terminal report)
            </label>
            <input
              id="counted_card"
              data-testid="counted-card-input"
              data-vkp="numeric"
              type="text"
              inputMode="numeric"
              aria-required="true"
              placeholder="0"
              className="w-full min-h-[44px] bg-bg-input border border-border-subtle rounded-md p-3 text-sm font-mono tabular-nums focus:outline-none focus:border-gold min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
              value={cardStr}
              onChange={(e) => setCardStr(e.target.value.replace(/\D/g, ''))}
            />
          </section>
        )}

        {step === 'review' && (
          <section className="space-y-2">
            <label htmlFor="close_notes" className="text-xs uppercase tracking-wide text-text-secondary">
              Notes {overThreshold || serverNoteRequired
                ? '(required — variance above threshold)'
                : '(optional — variance reason, manager override)'}
            </label>
            <textarea
              id="close_notes"
              data-vkp="qwerty"
              className="w-full bg-bg-input border border-border-subtle rounded-md p-3 text-sm focus:outline-none focus:border-gold min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add notes..."
              aria-invalid={noteRequired}
              {...(noteRequired ? { 'aria-describedby': 'close-notes-error' } : {})}
            />
            {noteRequired && (
              <p id="close-notes-error" className="text-xs text-danger-as-text" role="alert">
                Variance above threshold — a note explaining the difference is required.
              </p>
            )}
          </section>
        )}

        {/* S66 (12 D2.1) — large variance: a designated manager approves with
            their 6-digit PIN. Server-enforced by close_shift_v16; this section
            just collects approver + PIN. */}
        {pinRequired && (
          <section className="space-y-2" data-testid="manager-approval-section">
            <label htmlFor="approver_select" className="text-xs uppercase tracking-wide text-text-secondary">
              Manager approval (required — variance above manager threshold)
            </label>
            {/* Audit ui-kit finding F2 : l'anneau de focus était explicitement
                supprimé (`focus:outline-none`) et remplacé par un changement de
                couleur de bordure keyé sur `:focus`, pas `:focus-visible` — le
                motif retiré des alternatives conformes le 2026-08-21. Sur LE
                champ où un manager approuve un écart de caisse. Le primitif
                porte l'anneau or `focus-visible` et `border-border-strong`. */}
            <Select
              id="approver_select"
              className="w-full min-h-[44px]"
              value={approverId}
              onChange={(e) => setApproverId(e.target.value)}
              aria-invalid={approverId === ''}
              {...(pinIncomplete ? { 'aria-describedby': 'approver-error' } : {})}
            >
              <option value="">Select manager…</option>
              {approvers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.display_name} ({u.role})
                </option>
              ))}
            </Select>
            <input
              id="approver_pin"
              data-vkp="numeric"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              // Audit 2026-08-24 (a11y P1) — le placeholder n'est pas un nom
              // accessible : il disparaît à la première frappe.
              aria-label="Manager PIN (6 digits)"
              placeholder="Manager PIN (6 digits)"
              className="w-full min-h-[44px] bg-bg-input border border-border-subtle rounded-md p-3 text-sm font-mono tracking-[0.5em] focus:outline-none focus:border-gold min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
              value={managerPin}
              onChange={(e) => setManagerPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              aria-invalid={!/^\d{6}$/.test(managerPin)}
              {...(pinIncomplete ? { 'aria-describedby': 'approver-error' } : {})}
            />
            {pinIncomplete && (
              <p id="approver-error" className="text-xs text-danger-as-text" role="alert">
                Select the approving manager and enter their 6-digit PIN.
              </p>
            )}
          </section>
        )}

        {submitError && countRequired && <DisplayCountRequiredNotice message={submitError} />}
        {submitError && !countRequired && (
          <p role="alert" className="text-xs text-danger-as-text">
            {submitError}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          {step === 'count' ? (
            <>
              <Button variant="secondary" size="lg" onClick={onClose} disabled={closeMut.isPending}>
                Cancel
              </Button>
              <Button
                variant="gold"
                size="lg"
                disabled={cashEmpty || nonCashIncomplete}
                onClick={handleConfirmCount}
              >
                Confirm count
              </Button>
            </>
          ) : (
            <>
              {/* Back lets the cashier re-edit a mistyped count; it returns to
                  the blind step (expected/variance hidden again). */}
              <Button
                variant="secondary"
                size="lg"
                onClick={() => setStep('count')}
                disabled={closeMut.isPending}
              >
                Back
              </Button>
              <Button
                variant="gold"
                size="lg"
                disabled={closeMut.isPending || cashEmpty || nonCashIncomplete || noteRequired || pinIncomplete}
                onClick={() => { void handleSubmit(); }}
              >
                {closeMut.isPending ? 'Closing…' : 'Close Shift'}
              </Button>
            </>
          )}
        </div>
      </div>
    </FullScreenModal>
  );
}

function Row({ label, value }: { label: string; value: JSX.Element }): JSX.Element {
  return (
    <div className="flex items-center justify-between">
      <span className="text-text-secondary">{label}</span>
      <span>{value}</span>
    </div>
  );
}
