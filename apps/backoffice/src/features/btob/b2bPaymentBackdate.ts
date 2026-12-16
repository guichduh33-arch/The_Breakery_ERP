// apps/backoffice/src/features/btob/b2bPaymentBackdate.ts
//
// record_b2b_payment_v8 refuse une date de paiement postérieure au jour métier
// (`paid_at_in_future`) et une date de plus de 30 jours en arrière sans
// `p_confirm_backdate` (`paid_at_backdate_confirmation_required`). La saisie
// `datetime-local` part sans décalage : le serveur la lit dans son fuseau de
// session, Asia/Makassar. La modale anticipe donc ces refus sur le jour métier
// Asia/Makassar, jamais sur l'horloge du navigateur (revue 2026-12-16 M12) :
// un poste réglé sur un autre fuseau ne doit ni proposer demain ni rater la
// confirmation. Le serveur reste l'autorité ; sa réponse affiche aussi la case
// quand ce calcul ne l'a pas vue.

import { businessDateIso } from '@breakery/utils';

export const B2B_PAYMENT_BACKDATE_DAYS = 30;

/** Jour calendaire `YYYY-MM-DD` → nombre de jours depuis l'époque, ou NaN. */
function dayNumber(isoDay: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDay.trim());
  if (m === null) return Number.NaN;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

/** Jour métier (Asia/Makassar) de `now`, au format `YYYY-MM-DD`. */
export function b2bPaymentBusinessToday(now: Date = new Date()): string {
  return businessDateIso(now);
}

/** Borne haute du champ `datetime-local` : la fin du jour métier. */
export function b2bPaymentMaxPaidAt(now: Date = new Date()): string {
  return `${b2bPaymentBusinessToday(now)}T23:59`;
}

/** Vrai quand la saisie tombe après le jour métier. Une saisie illisible rend faux. */
export function isB2bPaymentInFuture(paidAt: string, now: Date = new Date()): boolean {
  const paid = dayNumber(paidAt);
  return Number.isFinite(paid) && paid > dayNumber(b2bPaymentBusinessToday(now));
}

/**
 * Vrai quand la saisie `datetime-local` (`YYYY-MM-DDTHH:mm`) tombe plus de
 * 30 jours avant le jour métier. Une saisie illisible rend faux : le serveur tranche.
 */
export function isB2bPaymentBackdated(paidAt: string, now: Date = new Date()): boolean {
  const paid = dayNumber(paidAt);
  return Number.isFinite(paid)
    && paid < dayNumber(b2bPaymentBusinessToday(now)) - B2B_PAYMENT_BACKDATE_DAYS;
}

export const B2B_PAYMENT_BACKDATE_CONFIRM_LABEL =
  'This payment is dated more than 30 days ago. Confirm the date is correct.';

export const B2B_PAYMENT_FUTURE_DATE_MESSAGE =
  'The payment date cannot be after today (Makassar time).';
