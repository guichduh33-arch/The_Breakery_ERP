// apps/backoffice/src/features/accounting/utils/financeLabels.ts
//
// Lot F3 (audit Finance du 2026-11-30) — « un langage pour le gérant ».
// Dictionnaire UNIQUE des libellés de la Finance : sources d'écriture,
// statuts (dépense, période fiscale, Z-report), rôles, moyens de paiement et
// caisses. Avant lui, chaque écran rendait l'enum brut à sa façon
// (`purchase_return`, `closed`, `SUPER_ADMIN`, `transfer`).
//
// Règle commune : une valeur inconnue reçoit un libellé LISIBLE par défaut
// (`purchase_return` → « Purchase return »), jamais l'enum brut. Les tables
// indexées par un enum Postgres le sont par son type généré (`satisfies
// Record<…>`) : une valeur ajoutée côté base casse le build, pas l'écran.
// Les colonnes bornées par une contrainte CHECK (et non par un enum) n'ont pas
// de type généré : leur table est un `Record<string, string>` daté.

import type { Database } from '@breakery/supabase';
import { roleLabel } from '@/lib/roleLabels.js';
import type { ExpenseStatus } from '@/features/expenses/hooks/useExpensesList.js';
import { JOURNAL_SOURCE_OPTIONS } from './journalSources.js';

type Enums = Database['public']['Enums'];

/**
 * Repli lisible d'un code : `purchase_return` → « Purchase return »,
 * `SUPER_ADMIN` → « Super admin ». Un code vide rend un tiret.
 */
export function humanizeCode(code: string): string {
  const spaced = code.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (spaced === '') return '—';
  const lower = spaced.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function lookup(table: Readonly<Record<string, string>>, code: string): string {
  return Object.prototype.hasOwnProperty.call(table, code) ? table[code]! : humanizeCode(code);
}

// ── Sources d'écriture (`journal_entries.reference_type`) ─────────────────
const SOURCE_LABEL: Readonly<Record<string, string>> = Object.fromEntries(
  JOURNAL_SOURCE_OPTIONS.map((o) => [o.value, o.label]),
);

/** Libellé de la famille qui a émis une écriture. */
export function journalSourceLabel(referenceType: string): string {
  return lookup(SOURCE_LABEL, referenceType);
}

// ── Statuts ────────────────────────────────────────────────────────────────
// `fiscal_periods.status` : contrainte CHECK (draft, open, closed, locked),
// relue le 2026-11-30.
const FISCAL_PERIOD_STATUS_LABEL: Readonly<Record<string, string>> = {
  draft:  'Draft',
  open:   'Open',
  closed: 'Closed',
  locked: 'Locked',
};

export function fiscalPeriodStatusLabel(status: string): string {
  return lookup(FISCAL_PERIOD_STATUS_LABEL, status);
}

const EXPENSE_STATUS_LABEL = {
  draft:     'Draft',
  submitted: 'Submitted',
  approved:  'Approved',
  rejected:  'Rejected',
  paid:      'Paid',
} as const satisfies Record<ExpenseStatus, string>;

export function expenseStatusLabel(status: string): string {
  return lookup(EXPENSE_STATUS_LABEL, status);
}

const Z_REPORT_STATUS_LABEL = {
  draft:  'Draft',
  signed: 'Signed',
  voided: 'Voided',
} as const satisfies Record<Enums['z_report_status'], string>;

export function zReportStatusLabel(status: string): string {
  return lookup(Z_REPORT_STATUS_LABEL, status);
}

// ── Rôles ──────────────────────────────────────────────────────────────────
// La table des rôles système vit dans `lib/roleLabels.ts` (lot 8 de l'audit
// UX du 2026-08-13) ; le dictionnaire la réexpose pour que la Finance n'ait
// qu'une porte d'entrée.
export { roleLabel };

// ── Moyens de paiement ────────────────────────────────────────────────────
const PAYMENT_METHOD_LABEL = {
  cash:         'Cash',
  card:         'Card',
  qris:         'QRIS',
  edc:          'Card terminal (EDC)',
  transfer:     'Bank transfer',
  store_credit: 'Store credit',
  gopay:        'GoPay',
  ovo:          'OVO',
  dana:         'DANA',
} as const satisfies Record<Enums['payment_method'], string>;

/** Moyen d'encaissement d'une vente (enum `payment_method`). */
export function paymentMethodLabel(method: string): string {
  return lookup(PAYMENT_METHOD_LABEL, method);
}

/**
 * Moyens de règlement d'une DÉPENSE (`expenses.payment_method`, contrainte
 * CHECK, pas l'enum des ventes : `credit` y signifie « à payer plus tard »).
 * Un seul mot par moyen pour la colonne, le filtre et le formulaire.
 */
export const EXPENSE_PAYMENT_METHOD_OPTIONS = [
  { value: 'cash',     label: 'Cash' },
  { value: 'transfer', label: 'Bank transfer' },
  { value: 'card',     label: 'Card' },
  { value: 'credit',   label: 'Credit (pay later)' },
] as const;

export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHOD_OPTIONS)[number]['value'];

export function expensePaymentMethodLabel(method: string): string {
  return EXPENSE_PAYMENT_METHOD_OPTIONS.find((o) => o.value === method)?.label ?? humanizeCode(method);
}

// ── Comptes ───────────────────────────────────────────────────────────────
// Les noms des caisses (décision D2 : « Cash to deposit », « Safe ») vivent
// dans `accountRefs.ts` (`WALLET_LABELS`), là où leurs appelants les lisent.

/**
 * Format UNIQUE d'un compte à l'écran : « 1112 · Bank Mandiri ». Le code
 * d'abord, parce que c'est par lui qu'on trie et qu'on cherche ; le nom seul
 * quand le code manque, le code seul quand le nom manque.
 */
export function formatAccountLabel(code: string | null | undefined, name: string | null | undefined): string {
  const c = code?.trim() ?? '';
  const n = name?.trim() ?? '';
  if (c === '') return n === '' ? '—' : n;
  return n === '' ? c : `${c} · ${n}`;
}
