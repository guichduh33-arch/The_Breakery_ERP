// apps/backoffice/src/lib/secondApprover.ts
//
// ADR-055 règle 6 (2026-12-05) : au-dessus de 1 000 000 IDR, une écriture
// manuelle, un dépôt bancaire depuis la caisse ou le coffre et le passage en
// perte d'une créance B2B exigent un second profil. Le serveur décide (familles
// `create_manual_je`, `record_cash_wallet_movement`, `adjust_b2b_balance`) ;
// l'écran montre seulement le champ au bon moment et traduit les refus.
//
// Module pur (sans client Supabase) : les tables d'erreurs l'importent sans
// tirer le réseau. Le seuil est une constante de l'ADR : le rendre réglable
// demande un nouvel ADR.

/** Seuil de la règle 6, en IDR : au-dessus (strictement), second profil. */
export const SECOND_APPROVER_THRESHOLD = 1_000_000;

/** Vrai quand le montant dépasse le seuil de la règle 6. */
export function needsSecondApprover(amount: number): boolean {
  return Number.isFinite(amount) && amount > SECOND_APPROVER_THRESHOLD;
}

/** Refus du second profil, en anglais pour l'écran. */
export const SECOND_APPROVER_ERRORS: Readonly<Record<string, string>> = {
  second_approver_required:     'Above IDR 1,000,000, a second person must approve. Pick them and enter their PIN.',
  second_approver_same_profile: 'The second person must be someone other than you.',
  second_approver_not_allowed:  'This person cannot approve this action. Pick someone with the same permission.',
  invalid_approver_pin:         'The second person\'s PIN is wrong.',
  // Le verrouillage peut viser l'appelant OU le second profil : le serveur ne les distingue pas.
  account_locked:               'Too many wrong PINs. Your account or the second person\'s is locked for a few minutes.',
};

/** Ajustement B2B : refus de PIN de l'appelant et du second profil. */
export const B2B_ADJUST_ERRORS: Readonly<Record<string, string>> = {
  invalid_pin:  'Invalid PIN.',
  pin_required: 'Enter your 6-digit manager PIN.',
  ...SECOND_APPROVER_ERRORS,
};
