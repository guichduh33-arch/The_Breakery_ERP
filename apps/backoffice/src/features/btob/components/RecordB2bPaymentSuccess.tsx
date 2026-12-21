// apps/backoffice/src/features/btob/components/RecordB2bPaymentSuccess.tsx
//
// Récapitulatif d'un règlement enregistré : numéro de paiement et numéros des
// factures imputées (jamais des fragments d'UUID). Les libellés connus au
// moment de l'envoi servent d'abord ; une facture absente de la liste ouverte
// (rejeu, facture hors page) est relue par id.
// Un rejeu peut viser un règlement annulé depuis (revue 2026-12-16 M1) : le
// récapitulatif le dit, les imputations affichées sont celles d'origine.

import type { JSX } from 'react';
import { formatCurrency } from '@breakery/utils';
import { Button } from '@/components/BackofficeUi.js';
import { B2B_SETTLEMENT_BADGE, B2B_SETTLEMENT_TONE } from '../paymentStatusMeta.js';
import { useB2bInvoiceLabels } from '../hooks/useB2bInvoiceLabels.js';
import type { RecordB2bPaymentResult } from '../hooks/useRecordB2bPayment.js';

export interface RecordB2bPaymentSuccessProps {
  result:      RecordB2bPaymentResult;
  /** invoice_id → numéro affiché, figé à l'envoi. */
  knownLabels: ReadonlyMap<string, string>;
  onDone:      () => void;
}

export function RecordB2bPaymentSuccess({ result, knownLabels, onDone }: RecordB2bPaymentSuccessProps): JSX.Element {
  const missing = result.allocations.map((a) => a.invoice_id).filter((id) => !knownLabels.has(id));
  const fetched = useB2bInvoiceLabels(missing, missing.length > 0);
  const label = (id: string): string =>
    knownLabels.get(id) ?? fetched.data?.get(id) ?? (fetched.isLoading ? 'Loading…' : 'Invoice not found');
  const settled = result.allocations.filter((a) => a.fully_settled === true);

  return (
    <div className="space-y-3" data-testid="rp-success">
      <div className="rounded-md border border-border-subtle bg-bg-overlay p-3 text-sm">
        Payment <span className="font-mono" data-testid="rp-success-number">{result.payment_number}</span> recorded.
        {result.voided === true && (
          <div role="status" className="mt-1 text-xs font-semibold text-red-as-text" data-testid="rp-success-voided">
            This payment was voided afterwards. It no longer settles the invoices below.
          </div>
        )}
        {settled.length > 0 && result.voided !== true && (
          <div className="mt-1 text-xs text-text-secondary" data-testid="rp-success-settled">
            Settled invoices: {settled.map((a) => label(a.invoice_id)).join(', ')}
          </div>
        )}
      </div>
      <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle text-xs">
        {result.allocations.map((a) => (
          <li key={a.invoice_id} className="flex items-center justify-between px-3 py-2">
            <span className="font-mono">{label(a.invoice_id)}</span>
            <span className="flex items-center gap-2">
              <span className="font-mono">{formatCurrency(a.amount_applied)}</span>
              {a.fully_settled === true && result.voided !== true && (
                <span className={`${B2B_SETTLEMENT_BADGE} ${B2B_SETTLEMENT_TONE.paid}`}>settled</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex justify-end">
        <Button type="button" variant="ink" onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
