// apps/backoffice/src/features/accounting/utils/trialBalanceRows.ts
//
// Lot F6-01 (audit Finance 2026-11-30) — la balance en quatre colonnes :
// Opening · Debit · Credit · Closing, sous-totaux par classe de compte.
//
// CONVENTION DE SIGNE — lue dans le corps de `get_trial_balance_v6`
// (migration 20261118000001_s1_08_stock_and_statements_reads.sql) :
//   • `opening_balance` = cumul strictement AVANT la date de début, signé
//     selon le sens normal du compte (`balance_type`) : débit − crédit pour un
//     compte à solde débiteur, crédit − débit pour un compte à solde créditeur.
//     L'écriture technique de clôture annuelle (`year_close`) y est INCLUSE.
//   • `total_debit` / `total_credit` = mouvements de la période, `year_close`
//     EXCLUE (l'invariant Σ débit = Σ crédit de la période reste vrai).
//   • `balance` : comptes permanents (classes 1/2/3) = cumul à la date de fin,
//     `year_close` incluse ; comptes de résultat (4/5/6) = net de la PÉRIODE.
//
// D'où la clôture affichée, toujours au sens normal du compte :
//   Closing = Opening + (Debit − Credit)   pour un compte à solde débiteur
//   Closing = Opening + (Credit − Debit)   pour un compte à solde créditeur
// Un solde NÉGATIF signifie que le compte est passé du « mauvais » côté
// (une caisse à découvert, un fournisseur payé d'avance).
//
// Pour un compte permanent, cette clôture égale `balance` de la RPC — sauf si
// une écriture de clôture annuelle tombe DANS la période : elle est dans le
// cumul mais hors des colonnes Debit/Credit. On garde alors le solde de la RPC
// (vrai solde du bilan) et la ligne le dit (`includesYearClose`), plutôt que
// de recalculer un chiffre faux ou de masquer l'écart.
// Pour un compte de résultat, la RPC rend le net de période ; la clôture
// cumule l'ouverture (résultat de l'exercice avant la période) et ce net.
//
// Revue F6 (M2) — quand une clôture annuelle tombe DANS la période (repérée
// par un compte permanent dont le solde RPC s'écarte du calcul), la clôture
// d'un compte de résultat mélangerait deux exercices : avant la clôture, le
// cumul de l'ancien ; après, celui du nouveau. Aucune donnée de la RPC ne
// sépare les deux : la ligne est SIGNALÉE et sa clôture laissée vide (`null`),
// ainsi que le sous-total de sa classe, plutôt qu'un chiffre faux.

import type { TrialBalanceLine } from '../hooks/useTrialBalance.js';

export const ACCOUNT_CLASS_LABELS: Record<number, string> = {
  1: 'Asset', 2: 'Liability', 3: 'Equity', 4: 'Revenue', 5: 'COGS', 6: 'Expense',
};

/** Sens normal de chaque classe : débiteur pour actif, coûts et charges. */
const CLASS_NORMAL_SIDE: Record<number, 'debit' | 'credit'> = {
  1: 'debit', 2: 'credit', 3: 'credit', 4: 'credit', 5: 'debit', 6: 'debit',
};

export interface TrialBalanceRow {
  line:     TrialBalanceLine;
  opening:  number;
  debit:    number;
  credit:   number;
  /** `null` : compte de résultat sur une période qui chevauche une clôture. */
  closing:  number | null;
  /** Une clôture annuelle de la période est dans le solde, pas dans les colonnes. */
  includesYearClose: boolean;
}

export interface TrialBalanceClassGroup {
  accountClass: number;
  label:        string;
  /** Sens dans lequel les sous-totaux Opening/Closing sont exprimés. */
  normalSide:   'debit' | 'credit';
  rows:         TrialBalanceRow[];
  opening:      number;
  debit:        number;
  credit:       number;
  closing:      number | null;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

function isDebitNormal(line: TrialBalanceLine): boolean {
  return line.balance_type === 'debit';
}

/** Mouvement net de la période, au sens normal du compte. */
export function periodNet(line: TrialBalanceLine): number {
  const raw = line.total_debit - line.total_credit;
  return isDebitNormal(line) ? raw : -raw;
}

function isPermanent(line: TrialBalanceLine): boolean {
  return line.account_class >= 1 && line.account_class <= 3;
}

function computedClosing(line: TrialBalanceLine): number {
  return round2(Number(line.opening_balance ?? 0) + periodNet(line));
}

/** Vrai si une clôture annuelle tombe dans la période (signal : un compte
 *  permanent dont le cumul RPC diffère d'ouverture + mouvements). */
export function periodHasYearClose(lines: readonly TrialBalanceLine[]): boolean {
  return lines.some((l) => isPermanent(l) && Math.abs(computedClosing(l) - l.balance) >= 0.01);
}

export function trialBalanceRow(line: TrialBalanceLine, yearCloseInPeriod = false): TrialBalanceRow {
  const opening = Number(line.opening_balance ?? 0);
  const computed = computedClosing(line);
  const permanent = isPermanent(line);
  const includesYearClose = permanent
    ? Math.abs(computed - line.balance) >= 0.01
    : yearCloseInPeriod;
  return {
    line,
    opening,
    debit:   line.total_debit,
    credit:  line.total_credit,
    closing: !includesYearClose ? computed : permanent ? line.balance : null,
    includesYearClose,
  };
}

/** Lignes de la balance, signal de clôture annuelle compris. */
export function trialBalanceRows(lines: readonly TrialBalanceLine[]): TrialBalanceRow[] {
  const yearClose = periodHasYearClose(lines);
  return lines.map((l) => trialBalanceRow(l, yearClose));
}

/**
 * Regroupe les lignes par classe et calcule les sous-totaux.
 * Les soldes d'un compte « contre » (sens opposé à sa classe, p. ex. un
 * amortissement cumulé créditeur en classe 1) sont retournés avant somme,
 * pour que le sous-total soit exprimé dans le sens normal de la classe.
 */
export function groupTrialBalance(lines: readonly TrialBalanceLine[]): TrialBalanceClassGroup[] {
  const byClass = new Map<number, TrialBalanceRow[]>();
  for (const row of trialBalanceRows(lines)) {
    const rows = byClass.get(row.line.account_class) ?? [];
    rows.push(row);
    byClass.set(row.line.account_class, rows);
  }
  return [...byClass.entries()]
    .sort(([a], [b]) => a - b)
    .map(([accountClass, rows]) => {
      const normalSide = CLASS_NORMAL_SIDE[accountClass] ?? 'debit';
      const toClassSide = (r: TrialBalanceRow, v: number): number =>
        r.line.balance_type === normalSide ? v : -v;
      return {
        accountClass,
        label: ACCOUNT_CLASS_LABELS[accountClass] ?? `Class ${accountClass}`,
        normalSide,
        rows,
        opening: round2(rows.reduce((s, r) => s + toClassSide(r, r.opening), 0)),
        debit:   round2(rows.reduce((s, r) => s + r.debit, 0)),
        credit:  round2(rows.reduce((s, r) => s + r.credit, 0)),
        closing: rows.some((r) => r.closing === null)
          ? null
          : round2(rows.reduce((s, r) => s + toClassSide(r, r.closing ?? 0), 0)),
      };
    });
}
