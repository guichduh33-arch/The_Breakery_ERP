// apps/backoffice/src/features/btob/components/B2bOrderPaymentsCard.tsx
//
// Fiche commande B2B — « Payments received » (lot D, 2026-12-16) : les
// règlements imputés sur la facture de la commande, avec leur numéro, leur
// date, leur méthode et le montant imputé ici (un règlement peut couvrir
// plusieurs factures : seul le montant appliqué à celle-ci compte). Un
// règlement annulé reste listé, barré et marqué « Voided » (revue M9).

import type { JSX } from 'react';
import { formatCurrency, formatDateTimeShortWita } from '@breakery/utils';
import { Button, Card } from '@/components/BackofficeUi.js';
import { b2bPaymentMethodLabel } from '../b2bPaymentMethods.js';
import { useB2bOrderPayments } from '../hooks/useB2bOrderDetail.js';

const SECTION_LABEL = 'font-body text-lg font-medium tracking-tight text-text-primary';

export function B2bOrderPaymentsCard({ orderId }: { orderId: string }): JSX.Element {
  const payments = useB2bOrderPayments(orderId);
  const rows = payments.data ?? [];

  return (
    <Card variant="default" padding="md" className="shadow-none" data-testid="b2b-order-payments">
      <h2 className={SECTION_LABEL}>Payments received</h2>
      {payments.isError ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-danger-as-text">
          Payments could not be loaded.
          <Button size="sm" variant="secondary" onClick={() => { void payments.refetch(); }}>
            Try again
          </Button>
        </div>
      ) : payments.isLoading ? (
        <p role="status" className="mt-3 text-sm text-text-muted">Loading payments…</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-sm text-text-muted">No payment has been applied to this invoice yet.</p>
      ) : (
        <table className="mt-3 w-full text-sm">
          <caption className="sr-only">Payments applied to this invoice with their number, date, method and amount</caption>
          <thead>
            <tr className="border-b border-border-subtle text-left text-xs text-text-muted">
              <th scope="col" className="py-1.5 pr-3 font-medium">Payment no.</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">Date</th>
              <th scope="col" className="py-1.5 pr-3 font-medium">Method</th>
              <th scope="col" className="py-1.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.allocationId}
                className={`border-b border-border-subtle last:border-b-0${r.voided ? ' text-text-muted' : ''}`}
                data-testid={`b2b-order-payment-${r.allocationId}`}
              >
                <td className="py-1.5 pr-3 font-data tabular-nums text-text-primary">
                  <span className={r.voided ? 'line-through' : undefined}>
                    {r.kind === 'payment' ? (r.number ?? '—') : 'Balance adjustment'}
                  </span>
                  {r.voided && (
                    <span className="ml-2 rounded border border-red px-1 font-body text-xs font-semibold text-red-as-text">Voided</span>
                  )}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3 font-data tabular-nums text-text-secondary">
                  {r.date !== null ? formatDateTimeShortWita(r.date) : '—'}
                </td>
                <td className="py-1.5 pr-3 text-text-secondary">
                  {r.method !== null ? b2bPaymentMethodLabel(r.method) : '—'}
                </td>
                <td className={`whitespace-nowrap py-1.5 text-right font-data tabular-nums text-text-primary${r.voided ? ' line-through' : ''}`}>
                  {formatCurrency(r.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
