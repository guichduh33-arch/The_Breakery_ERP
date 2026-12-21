// apps/backoffice/src/features/btob/components/B2bPaymentDetailPanel.tsx
//
// Détail d'un règlement reçu, ouvert depuis sa ligne dans l'onglet Received :
// référence, justificatif (URL signée), factures imputées, auteur, état de
// rapprochement et d'annulation. Le bouton « Void payment » n'apparaît qu'avec
// la permission b2b.payment.void et pour un règlement non annulé.

import { useState, type JSX } from 'react';
import { formatCurrency, formatDateTime } from '@breakery/utils';
import { Button } from '@/components/BackofficeUi.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { openB2bPaymentProof, useB2bPaymentDetail } from '../hooks/useB2bPaymentDetail.js';
import type { B2bPaymentReconciliation } from '../hooks/useB2bPaymentReconciliation.js';

export interface B2bPaymentDetailPanelProps {
  paymentId:      string;
  reconciliation: B2bPaymentReconciliation | undefined;
  canVoid:        boolean;
  onVoid:         () => void;
}

export function B2bPaymentDetailPanel({ paymentId, reconciliation, canVoid, onVoid }: B2bPaymentDetailPanelProps): JSX.Element {
  const detail = useB2bPaymentDetail(paymentId);
  const [proofError, setProofError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  if (detail.isLoading) {
    return <div className="px-4 pb-3 text-xs text-text-secondary" role="status">Loading payment details…</div>;
  }
  if (detail.error !== null || detail.data === undefined) {
    return (
      <div className="px-4 pb-3">
        <QueryErrorBanner onRetry={() => { void detail.refetch(); }} data-testid="b2b-payment-detail-error">
          Payment details could not be loaded.
        </QueryErrorBanner>
      </div>
    );
  }
  const p = detail.data;
  if (p === null) {
    return <div className="px-4 pb-3 text-xs text-text-secondary">This payment no longer exists.</div>;
  }
  const voidedAt = p.voided_at;
  const proofPath = p.proof_path;

  async function openProof(path: string): Promise<void> {
    setProofError(null);
    setOpening(true);
    try { await openB2bPaymentProof(path); }
    catch (err) { setProofError(err instanceof Error ? err.message : 'The proof file could not be opened.'); }
    finally { setOpening(false); }
  }

  return (
    <div className="space-y-3 bg-surface-2 px-4 py-3 text-xs" data-testid={`b2b-payment-detail-${p.id}`}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
        <div className="flex gap-2"><dt className="text-text-secondary">Reference</dt><dd className="text-text-primary">{p.reference ?? '—'}</dd></div>
        <div className="flex gap-2"><dt className="text-text-secondary">Recorded by</dt>
          <dd className="text-text-primary">{p.creator?.full_name ?? '—'} · <span className="font-data tabular-nums">{formatDateTime(p.created_at)}</span></dd></div>
        <div className="flex gap-2"><dt className="text-text-secondary">Bank</dt>
          <dd className="text-text-primary">
            {reconciliation === undefined ? '—'
              : reconciliation.reconciled
                ? `Matched${reconciliation.bank_transaction_date !== null ? ` · ${reconciliation.bank_transaction_date}` : ''}${reconciliation.bank_reference ? ` · ${reconciliation.bank_reference}` : ''}`
                : reconciliation.in_transit ? 'Not matched · marked in transit' : 'Not matched'}
          </dd></div>
        <div className="flex gap-2"><dt className="text-text-secondary">Proof</dt>
          <dd className="text-text-primary">
            {proofPath === null ? 'None' : (
              <Button type="button" variant="ghost" size="sm" disabled={opening}
                onClick={() => { void openProof(proofPath); }} data-testid="b2b-payment-open-proof">
                {opening ? 'Opening…' : 'Open proof'}
              </Button>
            )}
          </dd></div>
        {p.notes !== null && p.notes !== '' && (
          <div className="flex gap-2 sm:col-span-2"><dt className="text-text-secondary">Notes</dt><dd className="text-text-primary">{p.notes}</dd></div>
        )}
      </dl>
      {proofError !== null && <p role="alert" className="text-danger">{proofError}</p>}

      {voidedAt !== null ? (
        <div className="rounded-md border border-border-subtle p-2" data-testid="b2b-payment-void-info">
          <span className="font-semibold text-danger">Voided</span>{' '}
          <span className="font-data tabular-nums">{formatDateTime(voidedAt)}</span>
          {p.voider !== null && <> by {p.voider.full_name}</>}
          {p.void_reason !== null && <div className="mt-1 text-text-secondary">Reason: {p.void_reason}</div>}
          <div className="mt-1 text-text-muted">Its invoice allocations were released when it was voided.</div>
        </div>
      ) : (
        <div>
          <div className="mb-1 font-data font-semibold uppercase tracking-widest text-text-secondary">Invoices settled</div>
          {p.allocations.length === 0 ? (
            <p className="text-text-muted">No invoice allocation.</p>
          ) : (
            <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle">
              {p.allocations.map((a) => (
                <li key={a.id} className="flex items-center justify-between px-3 py-1.5">
                  <span className="font-mono text-text-primary">
                    {a.invoice?.invoice_number ?? a.invoice?.order_number ?? 'Unknown invoice'}
                  </span>
                  <span className="font-data tabular-nums text-text-primary">{formatCurrency(Number(a.amount_applied))}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {canVoid && voidedAt === null && (
        <div className="flex justify-end">
          <Button type="button" variant="secondary" size="sm" onClick={onVoid} data-testid={`b2b-payment-void-${p.id}`}>
            Void payment
          </Button>
        </div>
      )}
    </div>
  );
}
