// apps/backoffice/src/features/accounting/utils/cashOnHand.ts
//
// Lot F6-03 (audit Finance 2026-11-30) — UNE définition de « Cash on hand »
// pour le tableau de bord et pour « Cash & safe ».
//
// Constat dans le code, sans RPC nouvelle :
//   • tuile du tableau de bord : `_dashboard_cash_on_hand_v3` (migration
//     20261130000001_cash_safe_wallet.sql) somme les comptes 1110, 11101,
//     1111 et 1117, débit − crédit, écritures `posted` des sessions CLÔTURÉES ;
//   • « Cash & safe » : `get_cash_wallet_balances_v5` (même migration) rend
//     les mêmes soldes, même source, même filtre — plus 1118 (réserve en
//     banque) et 1119 (tiroir-caisse).
// Les deux totaux viennent donc de la MÊME source ; ils ne différaient que par
// le périmètre. Ce périmètre est nommé ici et partagé : le tiroir (1119) n'y
// entre pas — le tableau de bord le DÉDUIT des sessions de caisse ouvertes —
// et la réserve bancaire (1118) non plus : ce n'est pas de l'espèce.

import { WALLET_LABELS } from './accountRefs.js';

/** Comptes qui composent « Cash on hand », dans l'ordre d'affichage. */
export const CASH_ON_HAND_CODES = ['1110', '11101', '1111', '1117'] as const;

export interface CashOnHandPart {
  code:    string;
  label:   string;
  balance: number;
}

interface WalletLike { code: string; name?: string; balance: number }

/** Décomposition par caisse, comptes absents comptés à zéro. */
export function cashOnHandParts(wallets: readonly WalletLike[]): CashOnHandPart[] {
  return CASH_ON_HAND_CODES.map((code) => {
    const w = wallets.find((x) => x.code === code);
    return { code, label: WALLET_LABELS[code] ?? w?.name ?? code, balance: Number(w?.balance ?? 0) };
  });
}

export function cashOnHandTotal(wallets: readonly WalletLike[]): number {
  return Math.round(cashOnHandParts(wallets).reduce((s, p) => s + p.balance, 0) * 100) / 100;
}

/** Phrase de définition, identique sur les deux écrans. */
export const CASH_ON_HAND_DEFINITION =
  'Cash to deposit + Safe + Petty Cash + Small Money, from the journal of closed shifts. '
  + 'The Cash Drawer and the bank reserve accounts are not included.';
