// apps/backoffice/src/features/accounting/components/exportTrialBalanceCsv.ts
// Session 26b / Wave 4 — CSV export for the Trial Balance.
//
// Lot F6-01 (audit Finance 2026-11-30) — mêmes colonnes que l'écran :
// opening · debit · credit · closing (convention de signe : trialBalanceRows.ts).
//
// Revue F6 (M4c) — passe désormais par le builder commun `buildCsv` de
// `@breakery/domain` : BOM, CRLF, montants en IDR entiers bruts (`idr`), et surtout
// neutralisation d'un texte qui commencerait par `=`, `+`, `-` ou `@` (un nom
// de compte devenait sinon une formule dans le tableur). Le builder maison
// d'origine n'existait que pour garder des fins de ligne `\n` exigées par
// l'ancien test ; le test suit le nouveau format sans s'affaiblir.
// Une clôture inconnue (compte de résultat sur une période qui chevauche une
// clôture annuelle) sort en cellule vide, jamais en zéro.
// Filename : trial-balance_YYYY-MM-DD_to_YYYY-MM-DD.csv

import { buildCsv, downloadCsv, type CsvColumn } from '@breakery/domain';
import type { TrialBalancePayload } from '../hooks/useTrialBalance.js';
import { ACCOUNT_CLASS_LABELS, trialBalanceRows } from '../utils/trialBalanceRows.js';

interface TbCsvRow {
  code:    string;
  name:    string;
  class:   string;
  opening: number | null;
  debit:   number;
  credit:  number;
  closing: number | null;
}

const COLUMNS: CsvColumn<TbCsvRow>[] = [
  { header: 'code',    accessor: (r) => r.code,    format: 'text' },
  { header: 'name',    accessor: (r) => r.name,    format: 'text' },
  { header: 'class',   accessor: (r) => r.class,   format: 'text' },
  { header: 'opening', accessor: (r) => r.opening, format: 'idr' },
  { header: 'debit',   accessor: (r) => r.debit,   format: 'idr' },
  { header: 'credit',  accessor: (r) => r.credit,  format: 'idr' },
  { header: 'closing', accessor: (r) => r.closing, format: 'idr' },
];

export function buildTrialBalanceCsv(payload: TrialBalancePayload): string {
  const rows: TbCsvRow[] = trialBalanceRows(payload.lines).map((r) => ({
    code:    r.line.code,
    name:    r.line.name,
    class:   ACCOUNT_CLASS_LABELS[r.line.account_class] ?? String(r.line.account_class),
    opening: r.opening,
    debit:   r.debit,
    credit:  r.credit,
    closing: r.closing,
  }));
  // Pied : seules les colonnes de période s'additionnent toutes classes confondues.
  rows.push({
    code: '', name: 'TOTAL', class: '', opening: null,
    debit: payload.total_debit, credit: payload.total_credit, closing: null,
  });
  return buildCsv(rows, COLUMNS);
}

export function downloadTrialBalanceCsv(payload: TrialBalancePayload): void {
  const csv = buildTrialBalanceCsv(payload);
  downloadCsv(csv, `trial-balance_${payload.period.start}_to_${payload.period.end}.csv`);
}
