// packages/domain/src/reports/csv.ts
//
// S29 Wave 2.1 — CSV builder centralisé (IO-free, browser-callable via downloadCsv).
// Used by all report pages with CSV export. Replaces 4 ad-hoc implementations
// (Recipe Overview/Timeline, ProductionYield, TrialBalance) via 1 unified helper.

import { formatDateTimeWita } from '@breakery/utils';
import { toLocalDateStr } from './toLocalDateStr.js';

export type CsvFormat = 'idr' | 'idr-round100' | 'number' | 'percent' | 'date' | 'datetime' | 'text';

export interface CsvColumn<T> {
  header:   string;
  accessor: (row: T) => string | number | null | undefined;
  format?:  CsvFormat;
}

export interface CsvOptions {
  bom?:       boolean;
  delimiter?: ',' | ';';
  /** Sans effet sur les montants (`idr`), toujours en entier brut — voir `csvIdr`. */
  locale?:    string;
}

const DEFAULT_OPTS: Required<CsvOptions> = {
  bom:       true,
  delimiter: ',',
  locale:    'id-ID',
};

// Un texte contrôlé par l'utilisateur reste du texte dans un tableur.
// Les valeurs numériques formatées conservent leur signe et leur type attendu.
function literalText(value: string): string {
  return /^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
}

function escapeCell(v: string, delimiter: string): string {
  if (v.includes('"') || v.includes(delimiter) || v.includes('\n') || v.includes('\r')) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

/**
 * Montant IDR pour une cellule CSV : entier brut, sans séparateur ni symbole
 * (`1500099`, `-25000`). Toute surface CSV de l'ERP passe par ici, back-office
 * comme caisse.
 *
 * Pourquoi pas la locale id-ID (`1.500.099`) comme avant : ce séparateur de
 * milliers est un POINT. Un tableur réglé en anglais ou en français lit
 * « 12.500 » comme 12,5 — le montant sort divisé par 1 000 — tandis que
 * « 1.500.099 », impossible à lire comme nombre, reste du texte. Le même
 * fichier mêlait donc des montants justes, des montants divisés par 1 000 et
 * des montants non additionnables, selon leur taille. Un entier brut se lit
 * pareil dans toutes les locales.
 */
export function csvIdr(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '';
  const rounded = Math.round(num);
  return String(rounded === 0 ? 0 : rounded);   // jamais « -0 »
}

function formatCell(value: string | number | null | undefined, format: CsvFormat | undefined): string {
  if (value === null || value === undefined) return '';
  if (format === undefined || format === 'text') {
    return typeof value === 'string' ? literalText(value) : String(value);
  }

  const num = typeof value === 'number' ? value : Number(value);
  if (format === 'idr' || format === 'idr-round100') {
    return format === 'idr-round100' ? csvIdr(Math.round(num / 100) * 100) : csvIdr(num);
  }
  if (format === 'number') {
    if (!Number.isFinite(num)) return '';
    return String(num);
  }
  if (format === 'percent') {
    if (!Number.isFinite(num)) return '';
    return `${(num * 100).toFixed(2)}%`;
  }
  if (format === 'date') {
    // Une date métier n'est pas un instant à reconvertir.
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : toLocalDateStr(date);
  }
  if (format === 'datetime') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : formatDateTimeWita(date);
  }
  return String(value);
}

export function buildCsv<T>(rows: T[], columns: CsvColumn<T>[], opts?: CsvOptions): string {
  const o = { ...DEFAULT_OPTS, ...opts };
  const lines: string[] = [];

  lines.push(columns.map((c) => escapeCell(literalText(c.header), o.delimiter)).join(o.delimiter));

  for (const row of rows) {
    lines.push(
      columns
        .map((c) => escapeCell(formatCell(c.accessor(row), c.format), o.delimiter))
        .join(o.delimiter)
    );
  }

  const body = lines.join('\r\n') + '\r\n';
  return o.bom ? '﻿' + body : body;
}

export function downloadCsv(csv: string, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
