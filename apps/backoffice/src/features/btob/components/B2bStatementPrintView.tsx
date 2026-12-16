// apps/backoffice/src/features/btob/components/B2bStatementPrintView.tsx
//
// Le document imprimable du relevé de compte B2B. Même parti que
// POPrintView : fond blanc, texte noir, aucune couleur de marque — c'est une
// pièce remise au client, pas un écran. La page appelle window.print().

import type { JSX, ReactNode } from 'react';
import { toLocalDayStartUTC } from '@breakery/domain';
import { formatCurrency, formatDateLong, formatDateMediumWita } from '@breakery/utils';
import { b2bPaymentMethodLabel } from '../b2bPaymentMethods.js';
import { B2B_STATEMENT_CAP, type B2bStatement, type StatementPeriod } from '../hooks/useB2bStatement.js';
import { B2bStatementLedgerTable } from './B2bStatementLedgerTable.js';

export interface B2bStatementPrintViewProps {
  statement: B2bStatement;
  period:    StatementPeriod;
  /** Instant d'impression, rafraîchi par la page au clic Print et sur
   *  `beforeprint` — injecté pour un rendu testable. */
  printedAt: Date;
}

// Une date métier `YYYY-MM-DD` convertie en minuit du fuseau métier, puis
// formatée dans ce même fuseau : elle ne peut pas glisser d'un jour.
function day(iso: string): string {
  return formatDateLong(toLocalDayStartUTC(iso));
}

function CappedNote({ show }: { show: boolean }): JSX.Element | null {
  if (!show) return null;
  return (
    <p role="note" className="mt-1 text-xs font-semibold">
      Only the first {B2B_STATEMENT_CAP} rows are listed — totals for this section are incomplete.
    </p>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return <div><strong>{label}:</strong> {children}</div>;
}

export function B2bStatementPrintView({ statement, period, printedAt }: B2bStatementPrintViewProps): JSX.Element {
  const c = statement.customer;
  const contact = [c?.phone, c?.email].filter((v): v is string => v !== null && v !== undefined && v !== '').join(' · ');
  const terms = c?.b2b_payment_terms_days;
  const printed = formatDateLong(printedAt);
  const t = statement.orderTotals;

  return (
    <article className="bg-white text-black p-6 print:p-0 max-w-4xl mx-auto" data-testid="b2b-statement-document">
      <header className="flex flex-wrap justify-between gap-4 border-b pb-4 mb-4">
        <div>
          <h1 className="text-2xl">STATEMENT OF ACCOUNT</h1>
          <p className="text-lg mt-1 font-semibold">{c?.b2b_company_name ?? c?.name ?? '—'}</p>
          {c !== null && c.b2b_company_name !== null && c.b2b_company_name !== '' && (
            <p className="text-sm">Contact: {c.name}</p>
          )}
          {contact !== '' && <p className="text-sm">{contact}</p>}
        </div>
        <div className="text-right text-sm">
          <Field label="Period">{day(period.from)} – {day(period.to)}</Field>
          <Field label="Tax ID">{c?.b2b_tax_id ?? '—'}</Field>
          <Field label="Payment terms">{terms === null || terms === undefined ? '—' : `${terms} days`}</Field>
          <Field label="Printed">{printed}</Field>
        </div>
      </header>

      <B2bStatementLedgerTable
        opening={statement.openingBalance}
        closing={statement.closingBalance}
        ledger={statement.ledger}
        openingLabel={`Opening balance on ${day(period.from)}`}
        closingLabel={`Closing balance on ${day(period.to)}`}
      />

      <section className="mb-6">
        <h2 className="font-semibold text-base mb-1">Orders in period</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <caption className="sr-only">Orders placed in the period with their total, amount paid and outstanding balance</caption>
            <thead>
              <tr className="border-b">
                <th scope="col" className="text-left py-1">Date</th>
                <th scope="col" className="text-left py-1">Order #</th>
                <th scope="col" className="text-left py-1">Invoice #</th>
                <th scope="col" className="text-left py-1">Collected</th>
                <th scope="col" className="text-right py-1">Total</th>
                <th scope="col" className="text-right py-1">Paid</th>
                <th scope="col" className="text-right py-1">Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {statement.orders.length === 0 ? (
                <tr><td colSpan={7} className="py-2 text-center">No orders in this period.</td></tr>
              ) : statement.orders.map((o) => (
                <tr key={o.invoice_id} className="border-b">
                  <td className="py-1 whitespace-nowrap">{formatDateMediumWita(o.invoice_date)}</td>
                  <td className="py-1">{o.order_number}</td>
                  <td className="py-1">{o.invoice_number ?? '—'}</td>
                  <td className="py-1 whitespace-nowrap">
                    {o.b2b_delivered_at !== null ? formatDateMediumWita(o.b2b_delivered_at) : 'Not collected'}
                  </td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(o.invoice_total)}</td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(o.amount_paid)}</td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(o.outstanding)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={4} className="text-right pt-2">Total</td>
                <td className="text-right pt-2 tabular-nums" data-testid="statement-orders-total">{formatCurrency(t.total)}</td>
                <td className="text-right pt-2 tabular-nums" data-testid="statement-orders-paid">{formatCurrency(t.paid)}</td>
                <td className="text-right pt-2 tabular-nums" data-testid="statement-orders-outstanding">{formatCurrency(t.outstanding)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <CappedNote show={statement.capped.orders} />
      </section>

      <section className="mb-6">
        <h2 className="font-semibold text-base mb-1">Payments in period</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <caption className="sr-only">Payments received in the period</caption>
            <thead>
              <tr className="border-b">
                <th scope="col" className="text-left py-1">Date</th>
                <th scope="col" className="text-left py-1">Payment #</th>
                <th scope="col" className="text-left py-1">Method</th>
                <th scope="col" className="text-left py-1">Reference</th>
                <th scope="col" className="text-right py-1">Amount</th>
              </tr>
            </thead>
            <tbody>
              {statement.payments.length === 0 ? (
                <tr><td colSpan={5} className="py-2 text-center">No payments in this period.</td></tr>
              ) : statement.payments.map((p) => (
                <tr key={p.id} className="border-b">
                  <td className="py-1 whitespace-nowrap">{formatDateMediumWita(p.paid_at)}</td>
                  <td className="py-1">{p.payment_number}</td>
                  <td className="py-1">{b2bPaymentMethodLabel(p.method)}</td>
                  <td className="py-1">{p.reference ?? '—'}</td>
                  <td className="py-1 text-right tabular-nums">{formatCurrency(p.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={4} className="text-right pt-2">Total</td>
                <td className="text-right pt-2 tabular-nums" data-testid="statement-payments-total">{formatCurrency(statement.paymentsTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <CappedNote show={statement.capped.payments} />
      </section>

      <section className="border-t pt-3 text-sm" aria-label="Summary">
        <h2 className="font-semibold text-base mb-2">Summary</h2>
        <dl className="ml-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1">
          <dt>Opening balance</dt>
          <dd className="text-right tabular-nums" data-testid="statement-summary-opening">
            {statement.openingBalance === null ? 'Unavailable (incomplete)' : formatCurrency(statement.openingBalance)}
          </dd>
          <dt>Ordered this period</dt>
          <dd className="text-right tabular-nums" data-testid="statement-summary-ordered">{formatCurrency(t.total)}</dd>
          <dt>Paid this period</dt>
          <dd className="text-right tabular-nums" data-testid="statement-summary-paid">{formatCurrency(statement.paymentsTotal)}</dd>
          <dt>Closing balance</dt>
          <dd className="text-right tabular-nums" data-testid="statement-summary-closing">
            {statement.closingBalance === null ? 'Unavailable (incomplete)' : formatCurrency(statement.closingBalance)}
          </dd>
          <dt className="font-semibold border-t pt-1">Balance due as of {printed}</dt>
          <dd className="text-right font-semibold tabular-nums border-t pt-1" data-testid="statement-summary-balance">
            {/* Plafond dépassé : aucun chiffre partiel déguisé en solde. */}
            {statement.balanceDue === null ? 'Unavailable (incomplete)' : formatCurrency(statement.balanceDue)}
          </dd>
        </dl>
        <p className="mt-2 text-xs">
          Balance due covers every unpaid order of this customer, whatever its date.
        </p>
        {statement.capped.balance && (
          <p role="note" className="mt-1 text-xs font-semibold">
            More than {B2B_STATEMENT_CAP} unpaid orders — the balance due cannot be computed here.
          </p>
        )}
      </section>
    </article>
  );
}
