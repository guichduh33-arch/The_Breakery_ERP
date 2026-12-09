// apps/pos/src/features/display/components/DisplayPhoneEntry.tsx
//
// ADR-064 décision 6 — côté ÉCRAN CLIENT LOCAL. Deux états :
//   * aucun client rattaché : une grande cible « Earn points » ouvre un pavé
//     numérique plein écran ; le numéro part à la caisse, qui répond par des
//     statuts (looking_up, confirm_on_till, not_found, attached, cancelled) ;
//   * client rattaché : « Hi <prénom> », les points que ce ticket donnera et le
//     montant qui manque pour le point suivant — chiffres calculés par la caisse.
// L'écran reste muet : il n'interroge rien, ne connaît que le prénom.
// Le pavé se ferme seul après 30 s sans geste, et disparaît avec le panier
// (le composant n'est monté que quand le panier a des lignes).

import { useCallback, useEffect, useState, type JSX } from 'react';
import { Currency, FullScreenModal, Numpad, cn } from '@breakery/ui';
import type { DisplayLoyalty } from '../hooks/useCartBroadcast';
import { isValidPhoneInput, PHONE_MAX_DIGITS, PHONE_MIN_DIGITS, type CustomerPhoneStatusMessage } from '../phoneEntry';

/** Fermeture automatique du pavé sans geste du client. */
export const PHONE_ENTRY_IDLE_MS = 30_000;
/** Durée du message de bienvenue avant de rendre l'écran au panier. */
const ATTACHED_CLOSE_MS = 2_500;

export interface DisplayPhoneEntryProps {
  customer: { name: string; loyalty: DisplayLoyalty | null } | null;
  phoneStatus: CustomerPhoneStatusMessage | null;
  submitPhone: (phone: string) => string | null;
}

const BUTTON = cn(
  'h-touch-large px-8 rounded-2xl text-xl font-semibold transition-colors active:scale-[0.98]',
  'motion-reduce:transition-none motion-reduce:active:scale-100 disabled:opacity-40 disabled:pointer-events-none',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
);
const PRIMARY = cn(BUTTON, 'bg-gold text-gold-fg hover:bg-gold-hover');
const SECONDARY = cn(BUTTON, 'bg-bg-overlay border border-border-subtle text-text-primary hover:bg-surface-4');

function LoyaltyGreeting({ name, loyalty }: { name: string; loyalty: DisplayLoyalty | null }): JSX.Element {
  return (
    <div className="mt-4 rounded-3xl border border-gold-soft bg-bg-elevated px-8 py-5 flex items-center justify-between gap-6"
      data-testid="display-loyalty-greeting">
      <p className="font-display text-3xl text-text-primary truncate">{name ? `Hi ${name}` : 'Hi there'}</p>
      {loyalty && (
        <div className="text-right space-y-1">
          <p className="font-mono text-2xl text-gold" data-testid="display-loyalty-points">
            {loyalty.points > 0
              ? `+${loyalty.points} point${loyalty.points === 1 ? '' : 's'} with this order`
              : 'No points yet on this order'}
          </p>
          <p className="text-lg text-text-secondary" data-testid="display-loyalty-next">
            <Currency amount={loyalty.to_next} className="text-text-primary" /> more for your next point
          </p>
        </div>
      )}
    </div>
  );
}

function statusText(status: CustomerPhoneStatusMessage | null): string {
  switch (status?.status) {
    case undefined: return 'Sending your number to the cashier…';
    case 'looking_up': return 'Looking up your number…';
    case 'confirm_on_till': return 'Please confirm your name with the cashier.';
    case 'not_found': return 'We could not find this number. Ask the cashier to create your loyalty card.';
    case 'attached': return status.firstName ? `Welcome, ${status.firstName}!` : 'Welcome!';
    case 'cancelled': return 'Your number was not attached. Ask the cashier for help.';
  }
}

function PhoneKeypadOverlay({ phoneStatus, submitPhone, onClose }: {
  phoneStatus: CustomerPhoneStatusMessage | null;
  submitPhone: (phone: string) => string | null;
  onClose: () => void;
}): JSX.Element {
  const [digits, setDigits] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const status = requestId !== null && phoneStatus?.requestId === requestId ? phoneStatus : null;
  const settled = status?.status === 'not_found' || status?.status === 'cancelled';

  // Inactivité : chaque frappe ou nouveau statut relance le délai.
  useEffect(() => {
    const timer = setTimeout(onClose, PHONE_ENTRY_IDLE_MS);
    return () => clearTimeout(timer);
  }, [digits, status?.status, onClose]);

  useEffect(() => {
    if (status?.status !== 'attached') return;
    const timer = setTimeout(onClose, ATTACHED_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [status?.status, onClose]);

  const valid = isValidPhoneInput(digits);
  return (
    <FullScreenModal open onOpenChange={(next) => { if (!next) onClose(); }} accessibleTitle="Enter your phone number"
      className="grid place-items-center p-8">
      <div className="w-full max-w-xl space-y-6" data-testid="display-phone-overlay">
        <h2 className="font-display text-4xl text-text-primary text-center">
          {requestId === null ? 'Enter your phone number' : 'Earn points'}
        </h2>
        {requestId === null ? (
          <>
            <p className="text-center font-mono text-5xl tabular-nums text-text-primary min-h-[4rem]" data-testid="display-phone-digits"
              aria-live="polite">
              {digits || <span className="text-text-muted">08…</span>}
            </p>
            <p className="text-center text-lg text-text-secondary">
              {PHONE_MIN_DIGITS} to {PHONE_MAX_DIGITS} digits — only the cashier sees your details.
            </p>
            <Numpad value={digits} onChange={setDigits} maxLength={PHONE_MAX_DIGITS} />
            <div className="grid grid-cols-2 gap-4">
              <button type="button" className={SECONDARY} onClick={onClose}>Cancel</button>
              <button type="button" className={PRIMARY} disabled={!valid}
                onClick={() => { const id = submitPhone(digits); if (id) setRequestId(id); }}>
                Submit
              </button>
            </div>
          </>
        ) : (
          <>
            <p role="status" className="text-center text-3xl text-text-primary" data-testid="display-phone-status"
              data-status={status?.status ?? 'sent'}>
              {statusText(status)}
            </p>
            <div className={cn('grid gap-4', settled ? 'grid-cols-2' : 'grid-cols-1')}>
              {settled && (
                <button type="button" className={SECONDARY} onClick={() => { setDigits(''); setRequestId(null); }}>
                  Try again
                </button>
              )}
              <button type="button" className={settled ? PRIMARY : SECONDARY} onClick={onClose}>Close</button>
            </div>
          </>
        )}
      </div>
    </FullScreenModal>
  );
}

export function DisplayPhoneEntry({ customer, phoneStatus, submitPhone }: DisplayPhoneEntryProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const attached = customer !== null;
  // Client rattaché (par l'écran ou par le caissier) : le pavé n'a plus lieu d'être,
  // sauf le temps d'afficher la bienvenue qui suit une saisie.
  useEffect(() => {
    if (attached && phoneStatus?.status !== 'attached') setOpen(false);
  }, [attached, phoneStatus?.status]);

  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      {customer ? (
        <LoyaltyGreeting name={customer.name} loyalty={customer.loyalty} />
      ) : (
        <button type="button" onClick={() => setOpen(true)} data-testid="display-phone-cta"
          className={cn(PRIMARY, 'mt-4 w-full')}>
          Earn points — enter your phone number
        </button>
      )}
      {open && <PhoneKeypadOverlay phoneStatus={phoneStatus} submitPhone={submitPhone} onClose={close} />}
    </>
  );
}
