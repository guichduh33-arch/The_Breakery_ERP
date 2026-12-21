// apps/backoffice/src/features/accounting/components/exportLedgerCsv.ts
//
// Lot F6-06 (audit Finance 2026-11-30) — exports CSV du journal et du grand
// livre. Par le builder commun `buildCsv` de `@breakery/domain` : BOM, CRLF,
// montants en IDR entiers bruts (format `idr`), dates métier telles quelles, et
// textes neutralisés contre l'injection de formule. Pas de pourcentage ici :
// l'exception CSV de `packages/utils/src/format.ts` (point décimal en CSV) ne
// s'applique donc à aucune colonne.
//
// Un export n'emporte que ce que l'écran a CHARGÉ : la liste est paginée
// (« Load more »). Le nom de fichier le dit quand d'autres lignes existent.

import { buildCsv, downloadCsv, type CsvColumn } from '@breakery/domain';
import type { JournalEntryRow } from '../hooks/useJournalEntries.js';
import { journalSourceLabel } from '../utils/financeLabels.js';

const JOURNAL_COLUMNS: CsvColumn<JournalEntryRow>[] = [
  { header: 'Date',            accessor: (r) => r.entry_date,                         format: 'date' },
  { header: 'Entry #',         accessor: (r) => r.entry_number,                       format: 'text' },
  { header: 'Description',     accessor: (r) => r.description ?? '',                  format: 'text' },
  { header: 'Debit accounts',  accessor: (r) => (r.accounts?.debit ?? []).join(' '),  format: 'text' },
  { header: 'Credit accounts', accessor: (r) => (r.accounts?.credit ?? []).join(' '), format: 'text' },
  // Revue F6 (M4a) : les deux totaux, pour qu'un écart se voie aussi au tableur.
  { header: 'Debit',           accessor: (r) => r.total_debit,                        format: 'idr' },
  { header: 'Credit',          accessor: (r) => r.total_credit,                       format: 'idr' },
  { header: 'Source',          accessor: (r) => (r.reference_type === null ? '' : journalSourceLabel(r.reference_type)), format: 'text' },
  { header: 'Status',          accessor: (r) => r.status,                             format: 'text' },
];

export function buildJournalCsv(rows: readonly JournalEntryRow[]): string {
  return buildCsv([...rows], JOURNAL_COLUMNS);
}

export function downloadJournalCsv(
  rows: readonly JournalEntryRow[], start: string, end: string, partial: boolean,
): void {
  downloadCsv(buildJournalCsv(rows), `journal_${start}_to_${end}${partial ? '_loaded-rows' : ''}.csv`);
}

/** Ligne du grand livre telle que l'écran la rend (solde courant compris). */
export interface LedgerRow {
  entry_date:      string;
  entry_number:    string;
  description:     string | null;
  debit:           number;
  credit:          number;
  running_balance: number;
}

const LEDGER_COLUMNS: CsvColumn<LedgerRow>[] = [
  { header: 'Date',        accessor: (r) => r.entry_date,      format: 'date' },
  { header: 'Entry #',     accessor: (r) => r.entry_number,    format: 'text' },
  { header: 'Description', accessor: (r) => r.description ?? '', format: 'text' },
  { header: 'Debit',       accessor: (r) => Number(r.debit),  format: 'idr' },
  { header: 'Credit',      accessor: (r) => Number(r.credit), format: 'idr' },
  { header: 'Balance',     accessor: (r) => r.running_balance, format: 'idr' },
];

/** Bornes du grand livre : solde d'ouverture et de clôture de la période. */
export interface LedgerBounds {
  start:   string;
  end:     string;
  opening: number;
  /** Clôture de la PÉRIODE entière (totaux RPC), pas des seules lignes chargées. */
  closing: number;
}

// Revue F6 (M4b) : une ligne d'ouverture en tête, une ligne de clôture en pied.
export function buildGeneralLedgerCsv(rows: readonly LedgerRow[], bounds: LedgerBounds): string {
  const opening: LedgerRow = {
    entry_date: bounds.start, entry_number: '', description: 'Opening balance',
    debit: 0, credit: 0, running_balance: bounds.opening,
  };
  const closing: LedgerRow = {
    entry_date: bounds.end, entry_number: '', description: 'Closing balance',
    debit: 0, credit: 0, running_balance: bounds.closing,
  };
  return buildCsv([opening, ...rows, closing], LEDGER_COLUMNS);
}

export function downloadGeneralLedgerCsv(
  rows: readonly LedgerRow[], accountCode: string, bounds: LedgerBounds, partial: boolean,
): void {
  downloadCsv(
    buildGeneralLedgerCsv(rows, bounds),
    `general-ledger_${accountCode}_${bounds.start}_to_${bounds.end}${partial ? '_loaded-rows' : ''}.csv`,
  );
}
