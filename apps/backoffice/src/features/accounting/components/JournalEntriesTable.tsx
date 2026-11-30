// apps/backoffice/src/features/accounting/components/JournalEntriesTable.tsx
//
// Lot F6-05 (audit Finance 2026-11-30) — tableau du journal, extrait de
// `JournalEntriesPage` (qui approchait 500 lignes).
//
// Deux changements de lecture :
//   • UNE colonne « Amount » au lieu de « Debit » et « Credit » : une écriture
//     équilibrée porte le même total des deux côtés, et deux colonnes
//     identiques laissaient croire à deux montants. Une écriture qui ne
//     s'équilibrerait pas l'écrit en clair au lieu de le cacher.
//   • un résumé des comptes, « Dr 1110 · Cr 4100 », lisible sans ouvrir le
//     tiroir — issu de la même requête que la liste (embed groupé, pas de N+1).

import type { JSX } from 'react';
import { SectionLabel } from '@/components/SectionLabel.js';
import { formatCurrency, formatDateMediumWita } from '@breakery/utils';
import type { GlossaryKey } from '@/features/accounting/utils/glossary.js';
import { GlossaryTerm } from '@/features/accounting/components/GlossaryTerm.js';
import { ResolvedDescription } from '@/features/accounting/components/ResolvedDescription.js';
import { journalSourceLabel } from '@/features/accounting/utils/financeLabels.js';
import type {
  JournalAccountSummary, JournalEntryRow,
} from '@/features/accounting/hooks/useJournalEntries.js';
import { FOCUS_RING } from '@/components/focusRing.js';

const fmt = formatCurrency;

const JE_HEAD: readonly { label: string; right: boolean; glossary?: GlossaryKey }[] = [
  { label: 'Date',        right: false },
  { label: 'Entry #',     right: false },
  { label: 'Description', right: false },
  { label: 'Accounts',    right: false },
  { label: 'Amount',      right: true },
  { label: 'Source',      right: false },
];

/** « Dr 1110 · Cr 4100 » — vide si les lignes ne sont pas connues. */
export function accountSummaryLabel(s: JournalAccountSummary | undefined): string {
  if (s === undefined || (s.debit.length === 0 && s.credit.length === 0)) return '';
  const side = (prefix: string, codes: string[]) => (codes.length === 0 ? '' : `${prefix} ${codes.join(', ')}`);
  return [side('Dr', s.debit), side('Cr', s.credit)].filter((x) => x !== '').join(' · ');
}

export interface JournalEntriesTableProps {
  rows: readonly JournalEntryRow[];
  names: ReadonlyMap<string, string>;
  /** `trigger` : le bouton qui a ouvert le tiroir (retour du focus), ou null. */
  onOpen: (row: JournalEntryRow, trigger: HTMLButtonElement | null) => void;
}

export function JournalEntriesTable({ rows, names, onOpen }: JournalEntriesTableProps): JSX.Element {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="je-table">
        <caption className="sr-only">Date, entry number, description, accounts debited and credited, amount and source per journal entry</caption>
        {/* Canon des tableaux (DESIGN.md § Tableaux, patron `WalletLedgerTable`) :
            en-tête sur papier inerte, libellés en label mono capitales. */}
        <thead>
          <tr className="border-b border-border-subtle bg-surface-inert text-left">
            {JE_HEAD.map((h) => (
              <th key={h.label} scope="col" className={`px-3 py-2.5 font-data ${h.right ? 'text-right' : ''}`}>
                {h.glossary === undefined
                  ? <SectionLabel as="span" size="xs">{h.label}</SectionLabel>
                  : (
                    <GlossaryTerm term={h.glossary}>
                      <SectionLabel as="span" size="xs">{h.label}</SectionLabel>
                    </GlossaryTerm>
                  )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const summary = accountSummaryLabel(row.accounts);
            const balanced = Math.abs(row.total_debit - row.total_credit) < 0.01;
            return (
              <tr
                key={row.id}
                data-testid={`je-row-${row.entry_number}`}
                className="border-t border-border-subtle cursor-pointer hover:bg-surface-4"
                onClick={() => { onOpen(row, null); }}
              >
                <td className="whitespace-nowrap px-3 py-2 font-data tabular-nums">{formatDateMediumWita(row.entry_date)}</td>
                <td className="px-3 py-2 font-mono text-xs">
                  {/* Le numéro d'écriture est le déclencheur focalisable du
                      tiroir (WCAG 2.1.1) ; le clic de ligne reste une commodité
                      souris, `stopPropagation` évite la double ouverture. Le
                      tiroir est un `Sheet` Radix, d'où `aria-haspopup="dialog"`. */}
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onOpen(row, e.currentTarget); }}
                    aria-haspopup="dialog"
                    aria-label={`Open detail for entry ${row.entry_number}`}
                    data-testid={`je-open-${row.entry_number}`}
                    className={`rounded-sm text-gold underline-offset-2 hover:underline ${FOCUS_RING}`}
                  >
                    {row.entry_number}
                  </button>
                </td>
                <td className="px-3 py-2" data-testid={`je-desc-${row.entry_number}`}>
                  {row.description === null || row.description === ''
                    ? '—'
                    : <ResolvedDescription text={row.description} names={names} />}
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs" data-testid={`je-accounts-${row.entry_number}`}>
                  {summary === '' ? '—' : summary}
                </td>
                {/* `whitespace-nowrap` : « Rp 4.850.000 » se coupait au « Rp ». */}
                <td className="whitespace-nowrap px-3 py-2 text-right font-data tabular-nums" data-testid={`je-amount-${row.entry_number}`}>
                  {fmt(row.total_debit)}
                  {!balanced && (
                    <span className="block text-xs text-danger">
                      credits {fmt(row.total_credit)} — not balanced
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-xs text-text-secondary">
                  {row.reference_type === null ? '—' : journalSourceLabel(row.reference_type)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
