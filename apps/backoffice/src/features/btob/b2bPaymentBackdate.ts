// apps/backoffice/src/features/btob/b2bPaymentBackdate.ts
//
// record_b2b_payment_v8 refuse une date de paiement de plus de 30 jours en
// arrière sans `p_confirm_backdate` (`paid_at_backdate_confirmation_required`).
// La modale anticipe ce refus pour demander la confirmation avant l'envoi ; le
// serveur reste l'autorité (jour métier Asia/Makassar) et sa réponse affiche
// aussi la case quand ce calcul local ne l'a pas vue.

export const B2B_PAYMENT_BACKDATE_DAYS = 30;

/** Jour calendaire local `YYYY-MM-DD` → nombre de jours depuis l'époque. */
function dayNumber(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

/**
 * Vrai quand la saisie `datetime-local` (`YYYY-MM-DDTHH:mm`) tombe plus de
 * 30 jours avant aujourd'hui. Une saisie illisible rend faux : le serveur tranche.
 */
export function isB2bPaymentBackdated(paidAt: string, now: Date = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(paidAt.trim());
  if (m === null) return false;
  const paid = dayNumber(Number(m[1]), Number(m[2]), Number(m[3]));
  const today = dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate());
  return Number.isFinite(paid) && paid < today - B2B_PAYMENT_BACKDATE_DAYS;
}

export const B2B_PAYMENT_BACKDATE_CONFIRM_LABEL =
  'This payment is dated more than 30 days ago. Confirm the date is correct.';
