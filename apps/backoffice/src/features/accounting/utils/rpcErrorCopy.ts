// apps/backoffice/src/features/accounting/utils/rpcErrorCopy.ts
//
// Lot F3 (audit Finance du 2026-11-30) — les refus des RPC comptables
// s'affichaient tels quels (`je_unbalanced`, `account_inactive`,
// `period_locked: date 2026-10-03 falls in locked period`). Modèle repris de
// la réouverture de période (`ReopenFiscalPeriodModal`) : un code connu donne
// une phrase claire ; un code inconnu donne un message générique qui GARDE le
// code en détail, pour qu'un support puisse encore le lire.
//
// Les codes viennent des corps des RPC appelées par ces écrans, relus le
// 2026-11-30 dans `supabase/migrations/` : `create_manual_je_v2` et
// `close_fiscal_period_v2` (migration `pin_accounting_refusal`), le contrôle de
// période `check_fiscal_period_open` (`fiscal_guard_fail_closed`), la
// vérification de PIN `_verify_pin_with_lockout` (`pin_login_atomic`) et
// `update_account_active_v1` (`guard_account_1151_reactivation…`).
// ADR-052 (2026-12-01) : codes de la contre-passation manuelle et des motifs de
// période, relus dans les migrations `reverse_manual_je` et
// `fiscal_period_reasons`.

import { SECOND_APPROVER_ERRORS } from '@/lib/secondApprover.js';

export type ErrorCopyTable = Readonly<Record<string, string>>;

/** Refus communs : PIN, droits, période. */
const COMMON: ErrorCopyTable = {
  invalid_pin:      'Invalid PIN.',
  pin_required:     'Enter your 6-digit manager PIN.',
  account_locked:   'Too many wrong PINs. This account is locked for a few minutes.',
  forbidden:        'You do not have the permission for this action.',
  period_undefined: 'No fiscal period covers this date. Run the annual close to prepare the next year.',
  period_locked:    'This date falls in a closed or locked period. Pick a date in an open period.',
};

export const MANUAL_ENTRY_ERRORS: ErrorCopyTable = {
  ...COMMON,
  ...SECOND_APPROVER_ERRORS,
  je_unbalanced:                 'Debits and credits do not add up to the same total.',
  account_inactive:              'One of the accounts is inactive. Activate it in the chart of accounts, or pick another.',
  account_not_found:             'One of the accounts no longer exists. Refresh the page.',
  account_not_postable:          'One of the accounts is a group heading. Pick an account below it.',
  description_required:          'Add a description of at least 3 characters.',
  entry_date_required:           'Pick the date of the entry.',
  line_account_id_required:      'Choose an account on every line.',
  line_amount_negative:          'Amounts cannot be negative.',
  line_must_be_debit_xor_credit: 'Each line takes one amount: a debit or a credit.',
  lines_array_required:          'Add at least two lines.',
  minimum_2_lines_required:      'Add at least two lines.',
};

/** Mouvement de caisse (famille `record_cash_wallet_movement`) : second profil (ADR-055 règle 6). */
export const CASH_MOVEMENT_ERRORS: ErrorCopyTable = {
  ...COMMON,
  ...SECOND_APPROVER_ERRORS,
};

export const PERIOD_CLOSE_ERRORS: ErrorCopyTable = {
  ...COMMON,
  period_id_required:    'Pick a period.',
  period_not_found:      'This period no longer exists. Refresh the page.',
  period_already_closed: 'This period is already closed. Refresh the page.',
  period_already_locked: 'This period is already locked. Refresh the page.',
  reason_required:       'Give a reason for locking the period, between 3 and 500 characters.',
  // ADR-055 règle 9 (2026-12-05).
  fiscal_lock_super_admin_only: 'Only the business owner can lock a period. A locked period can never be reopened.',
};

/** Réouverture de période (famille `reopen_fiscal_period`) : propriétaire seul, motif obligatoire. */
export const PERIOD_REOPEN_ERRORS: ErrorCopyTable = {
  ...COMMON,
  pin_required:               'PIN must be exactly 6 digits.',
  forbidden:                  'Only the business owner can reopen a period.',
  period_id_required:         'Pick a period.',
  period_not_found:           'This period no longer exists. Refresh the page.',
  period_locked_irreversible: 'This period is locked. A locked period cannot be reopened.',
  period_not_closed:          'This period is not closed. Refresh the page.',
  fiscal_year_already_closed: 'The fiscal year of this period is already closed. It cannot be reopened.',
  reason_required:            'Give a reason for reopening, between 3 and 500 characters.',
};

/**
 * Contre-passation d'une écriture manuelle (famille `reverse_manual_je`). Elle
 * est datée du jour : un refus de période parle du jour, pas d'une date choisie.
 */
export const REVERSAL_ERRORS: ErrorCopyTable = {
  ...COMMON,
  period_undefined:               'No fiscal period covers today, so the reversal cannot be dated. Run the annual close to prepare the year.',
  period_locked:                  'Today falls in a closed or locked period, so the reversal cannot be dated today. Ask the owner to reopen the current period.',
  invalid_request:                'This entry could not be identified. Refresh the page.',
  invalid_response:               'The server answer could not be read. Refresh the page to check whether the entry was reversed.',
  reason_required:                'Give a reason for the reversal, between 3 and 500 characters.',
  journal_entry_not_found:        'This entry no longer exists. Refresh the page.',
  not_manual_entry:               'Only manual entries can be reversed here. Correct this entry from the screen that posted it.',
  journal_entry_not_posted:       'Only posted entries can be reversed.',
  reversal_not_reversible:        'This entry is itself a reversal. It cannot be reversed.',
  journal_entry_already_reversed: 'This entry has already been reversed. Refresh the page.',
  bank_period_finalized:          'The bank reconciliation covering today is finalized for an account of this entry. The reversal would change it.',
};

export const ACCOUNT_TOGGLE_ERRORS: ErrorCopyTable = {
  forbidden:                    'You do not have the permission to change accounts.',
  account_id_required:          'This account could not be identified. Refresh the page.',
  account_not_found:            'This account no longer exists. Refresh the page.',
  is_active_required:           'The change could not be read. Please retry.',
  account_1151_reserved_non_pkp: 'This account stays inactive: the business is non-PKP and records no input tax.',
};

const GENERIC = 'The server refused this action.';

/**
 * Phrase claire pour un refus de RPC. Le code est le premier mot du message
 * (`period_locked: date … falls in …` → `period_locked`) ; à défaut, la plus
 * longue clé connue contenue dans le message (un code enveloppé par un autre
 * texte). Inconnu → message générique, code entre parenthèses.
 */
export function rpcErrorCopy(message: string, table: ErrorCopyTable): string {
  const head = /^[a-z][a-z0-9_]*/.exec(message.trim())?.[0];
  if (head !== undefined && Object.prototype.hasOwnProperty.call(table, head)) return table[head]!;
  const contained = Object.keys(table)
    .filter((k) => message.includes(k))
    .sort((a, b) => b.length - a.length)[0];
  if (contained !== undefined) return table[contained]!;
  const detail = message.trim() === '' ? 'no detail' : message.trim();
  return `${GENERIC} Please retry, or pass this detail on to your manager: ${detail}`;
}
