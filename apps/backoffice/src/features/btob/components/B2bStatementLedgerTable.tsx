// apps/backoffice/src/features/btob/components/B2bStatementLedgerTable.tsx
//
// Relevé B2B — section « Account activity » (lot D, 2026-12-16) : solde
// d'ouverture, chaque mouvement de la période (commande, règlement, ajustement
// de créance) avec le solde après lui, puis le solde de clôture. Même parti que
// le reste du document : noir sur blanc, pièce remise au client.

import type { JSX } from 'react';
import { formatCurrency, formatDateMediumWita } from '@breakery/utils';
import type { B2bStatementLedgerLine } from '../b2bStatementLedger.js';

export interface B2bStatementLedgerTableProps {
  opening: number | null;
  closing: number | null;
  ledger: readonly B2bStatementLedgerLine[];
  openingLabel: string;
  closingLabel: string;
}

const money = (v: number | null): string => (v === null ? 'Unavailable' : formatCurrency(v));

export function B2bStatementLedgerTable({
  opening, closing, ledger, openingLabel, closingLabel,
}: B2bStatementLedgerTableProps): JSX.Element {
  return (
    <section className="mb-6" aria-label="Account activity">
      <h2 className="font-semibold text-base mb-1">Account activity</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse" data-testid="statement-ledger">
          <caption className="sr-only">
            Opening balance, every order, payment, payment void and balance adjustment of the period with the running balance, and the closing balance
          </caption>
          <thead>
            <tr className="border-b">
              <th scope="col" className="text-left py-1">Date</th>
              <th scope="col" className="text-left py-1">Description</th>
              <th scope="col" className="text-left py-1">Reference</th>
              <th scope="col" className="text-right py-1">Charges</th>
              <th scope="col" className="text-right py-1">Payments and credits</th>
              <th scope="col" className="text-right py-1">Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b font-semibold">
              <td colSpan={5} className="py-1">{openingLabel}</td>
              <td className="py-1 text-right tabular-nums" data-testid="statement-opening-balance">{money(opening)}</td>
            </tr>
            {ledger.length === 0 ? (
              <tr><td colSpan={6} className="py-2 text-center">No account activity in this period.</td></tr>
            ) : ledger.map((l) => (
              <tr key={l.key} className="border-b" data-testid={`statement-ledger-${l.key}`}>
                <td className="py-1 whitespace-nowrap">{formatDateMediumWita(l.date)}</td>
                <td className="py-1">{l.description}</td>
                <td className="py-1">{l.reference}</td>
                <td className="py-1 text-right tabular-nums">{l.charge > 0 ? formatCurrency(l.charge) : ''}</td>
                <td className="py-1 text-right tabular-nums">{l.credit > 0 ? formatCurrency(l.credit) : ''}</td>
                <td className="py-1 text-right tabular-nums">{money(l.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td colSpan={5} className="text-right pt-2">{closingLabel}</td>
              <td className="text-right pt-2 tabular-nums" data-testid="statement-closing-balance">{money(closing)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {closing === null && (
        <p role="note" className="mt-1 text-xs font-semibold">
          Too many records to compute the balance here — running balances are not shown rather than incomplete.
        </p>
      )}
      <p className="mt-1 text-xs">
        A positive balance is owed by the customer. Cancelled orders are not listed. A voided payment stays at its date and is reversed on the day it was voided.
      </p>
    </section>
  );
}
