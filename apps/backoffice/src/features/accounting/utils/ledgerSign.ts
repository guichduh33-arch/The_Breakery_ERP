// apps/backoffice/src/features/accounting/utils/ledgerSign.ts
//
// Lot F6-06 (audit Finance 2026-11-30) — solde de clôture et sens d'un solde
// au grand livre.
//
// `get_general_ledger_v5` rend un `opening_balance` signé selon le sens normal
// du compte (`balance_type`) : débit − crédit pour un compte débiteur, crédit −
// débit pour un compte créditeur. Les totaux de période (`total_debit`,
// `total_credit`) portent sur la période ENTIÈRE, pas sur la page chargée :
// la clôture se calcule donc sans attendre « Load more ».

export function ledgerClosingBalance(
  opening: number, totalDebit: number, totalCredit: number, balanceType: string,
): number {
  const net = balanceType === 'debit' ? totalDebit - totalCredit : totalCredit - totalDebit;
  return Math.round((Number(opening) + net) * 100) / 100;
}

/**
 * Ce que veut dire le signe d'un solde pour ce type de compte — une phrase
 * lisible par un non-comptable.
 */
export function ledgerSignNote(accountClass: number, balanceType: string): string {
  const side = balanceType === 'debit' ? 'debit' : 'credit';
  const base = `Balances read on the ${side} side, the normal side of this account.`;
  const negative: Record<number, string> = {
    1: 'A negative balance means more has left this account than came in — an overdrawn wallet or an uncounted movement.',
    2: 'A negative balance means more has been paid than is owed — an advance to settle.',
    3: 'A negative balance means accumulated losses exceed the capital and profits kept.',
    4: 'A negative balance means returns, discounts or corrections exceed the revenue of the period.',
    5: 'A negative balance means reversals and corrections exceed the cost of the period.',
    6: 'A negative balance means refunds and corrections exceed the expense of the period.',
  };
  // Un compte « contre » (sens opposé à sa classe) se lit à l'envers : on dit
  // seulement le sens, sans prêter à sa classe une lecture qui ne vaut pas.
  const classNormal = accountClass === 1 || accountClass === 5 || accountClass === 6 ? 'debit' : 'credit';
  const detail = side === classNormal ? negative[accountClass] : undefined;
  return detail === undefined ? `${base} A negative balance means the account has crossed to its other side.` : `${base} ${detail}`;
}
