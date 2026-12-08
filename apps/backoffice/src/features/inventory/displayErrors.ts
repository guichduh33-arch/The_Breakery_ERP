// apps/backoffice/src/features/inventory/displayErrors.ts
//
// ADR-058, lot L3 — traduction des refus des RPC de vitrine du back-office
// (réglages produit, drapeau Delight, revue, correction, activation).
//
// Même doctrine que `lib/mutationErrorText.ts` : aucun jeton machine ni
// « [object Object] » à l'écran. Les jetons connus ont leur phrase ; le reste
// retombe sur `mutationErrorText`, qui tait ce qu'il ne sait pas traduire.

import { mutationErrorText } from '@/lib/mutationErrorText.js';

/** Erreur de RPC qui garde `code` et `details` de la PostgrestError. */
export class DisplayRpcError extends Error {
  readonly code: string;
  readonly details: string;
  constructor(message: string, code: string, details: string) {
    super(message);
    this.name = 'DisplayRpcError';
    this.code = code;
    this.details = details;
  }
}

/** Une PostgrestError est un objet nu : on en garde les trois champs utiles. */
export function toDisplayRpcError(error: { message?: unknown; code?: unknown; details?: unknown }): DisplayRpcError {
  return new DisplayRpcError(
    typeof error.message === 'string' ? error.message : '',
    typeof error.code === 'string' ? error.code : '',
    typeof error.details === 'string' ? error.details : '',
  );
}

const PHRASES: Readonly<Record<string, string>> = {
  owner_required: 'Only the owner can do this.',
  permission_denied: 'You do not have permission to see the display count.',
  product_not_found: 'This product no longer exists.',
  not_display_item: 'This product is not a display-case item. Save it as a display-case item first.',
  not_combo: 'Only a combo can be a Morning Delight combo.',
  display_settings_required: 'Choose a day-end rule, a feed and a count mode.',
  invalid_display_max_age: 'The maximum age must be a whole number of hours greater than zero, or blank for none.',
  delight_flag_required: 'Choose whether this combo is a Morning Delight combo.',
  business_day_required: 'Choose a business day.',
  correction_identity_and_reason_required: 'Enter a correction reason of at least 3 characters.',
  display_counts_required: 'Enter at least one remaining quantity.',
  correction_cannot_change_waste: 'A correction cannot change declared losses. Review them in Stock declarations.',
  invalid_display_count: 'Each remaining quantity must be zero or more, with at most three decimals.',
  idempotency_conflict: 'This correction was already sent with different values. Reload the day and try again.',
  display_count_not_found: 'This count no longer exists. Reload the day.',
  display_count_changed_reload: 'Someone corrected this count in the meantime. Reload the day and enter the correction again.',
  correction_products_must_match: 'The correction must cover every product of the count. Reload the day and try again.',
  reserve_already_used: 'Part of the Morning Delight reserve created by this count was already sold or expired, so it cannot be lowered that much.',
  reserve_already_expired: 'The Morning Delight reserve created by this count has already expired, so it cannot be raised.',
  invalid_business_day: 'Activation must use yesterday’s or today’s count.',
  display_bootstrap_count_required: 'No end-of-day count was recorded for this day. Record the count at the POS first.',
  display_bootstrap_stale: 'Display sales were recorded after this count. Correct the count with the current remaining quantities, then activate.',
};

/** Phrase lisible pour un refus de RPC de vitrine. */
export function displayErrorText(e: unknown): string {
  const message = typeof e === 'object' && e !== null && typeof (e as { message?: unknown }).message === 'string'
    ? (e as { message: string }).message.trim() : typeof e === 'string' ? e.trim() : '';
  if (message === 'display_bootstrap_incomplete') {
    // DETAIL liste « nom (uuid) » : on n'affiche que les noms.
    const details = e instanceof DisplayRpcError ? e.details : '';
    const names = details.replace(/\s*\([0-9a-f-]{36}\)/gi, '').trim();
    return 'Activation stopped: some display products still hold a display quantity but were not in this count'
      + (names === '' ? '.' : `: ${names}.`)
      + ' Nothing was changed.';
  }
  const phrase = PHRASES[message];
  if (phrase !== undefined) return phrase;
  return mutationErrorText(e);
}
