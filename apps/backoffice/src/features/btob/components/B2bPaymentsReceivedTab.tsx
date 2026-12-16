// apps/backoffice/src/features/btob/components/B2bPaymentsReceivedTab.tsx
//
// Onglet « Received » de la page des règlements B2B (sorti de la page pour la
// garder sous 500 lignes). Chaque ligne dit si le règlement est rapproché en
// banque (get_b2b_payment_reconciliation_v1 : Matched / Not matched / n/a pour
// espèces et avoir) et s'ouvre sur son détail. La vue « Not matched » ne garde
// que les règlements bancaires pas encore rapprochés ; la vue « Voided » liste
// les règlements annulés avec leur badge, hors des totaux de la page.

import { useMemo, useState, type JSX } from 'react';
import { ChevronDown, ChevronRight, CreditCard } from 'lucide-react';
import { formatCurrency, formatDateTime } from '@breakery/utils';
import { EmptyState } from '@/components/BackofficeUi.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { b2bPaymentMethodLabel } from '../b2bPaymentMethods.js';
import type { B2bPaymentReceivedRow } from '../hooks/useB2bPaymentsReceived.js';
import {
  B2B_BANK_MATCH_LABEL,
  b2bBankMatch,
  useB2bPaymentReconciliation,
  type B2bBankMatch,
} from '../hooks/useB2bPaymentReconciliation.js';
import { B2bPaymentDetailPanel } from './B2bPaymentDetailPanel.js';
import { VoidB2bPaymentModal } from './VoidB2bPaymentModal.js';

/** Vues de l'onglet : actifs, actifs non rapprochés, annulés. */
export type B2bReceivedView = 'active' | 'unmatched' | 'voided';

export const B2B_RECEIVED_VIEW_LABEL: Record<B2bReceivedView, string> = {
  active:    'All payments',
  unmatched: 'Not matched',
  voided:    'Voided',
};

const BANK_MATCH_TONE: Record<B2bBankMatch, string> = {
  matched:        'text-success',
  not_matched:    'text-warning',
  not_applicable: 'text-text-muted',
};

export interface B2bPaymentsReceivedTabProps {
  view:      B2bReceivedView;
  rows:      readonly B2bPaymentReceivedRow[];
  isLoading: boolean;
  error:     Error | null;
  onRetry:   () => void;
  canVoid:   boolean;
}

export function B2bPaymentsReceivedTab({ view, rows, isLoading, error, onRetry, canVoid }: B2bPaymentsReceivedTabProps): JSX.Element {
  const [openId, setOpenId] = useState<string | null>(null);
  const [voidTarget, setVoidTarget] = useState<B2bPaymentReceivedRow | null>(null);
  const ids = useMemo(() => rows.map((r) => r.id), [rows]);
  // Un règlement annulé n'a plus rien à rapprocher : pas de lecture pour cette vue.
  const recon = useB2bPaymentReconciliation(ids, view !== 'voided');

  const visible = useMemo(() => {
    if (view !== 'unmatched') return rows;
    if (recon.data === undefined) return [];
    return rows.filter((r) => b2bBankMatch(r.method, recon.data.get(r.id)) === 'not_matched');
  }, [rows, view, recon.data]);

  if (error !== null) {
    return (
      <p role="alert" className="m-4 rounded-md border border-red bg-red-soft p-3 text-sm text-red-as-text">
        Payments could not be loaded.{' '}
        <button type="button" className={`rounded-sm underline ${FOCUS_RING}`} onClick={onRetry}>Try again</button>
      </p>
    );
  }
  if (isLoading || (view === 'unmatched' && recon.isLoading && rows.length > 0)) {
    return <div className="p-6 text-sm text-text-secondary">Loading…</div>;
  }

  return (
    <>
      {view !== 'voided' && recon.error !== null && (
        <div className="m-4">
          <QueryErrorBanner onRetry={() => { void recon.refetch(); }} data-testid="b2b-payments-recon-error">
            Bank match status could not be loaded — it shows a dash rather than a status that could be wrong.
          </QueryErrorBanner>
        </div>
      )}
      {visible.length === 0 ? (
        <EmptyState
          icon={CreditCard}
          title={view === 'voided' ? 'No voided payments' : view === 'unmatched' ? 'No unmatched payments' : 'No payments'}
          {...(view === 'active' ? { description: 'Received payments will appear here.' } : {})}
          size="md"
        />
      ) : (
        <ul className="divide-y divide-border-subtle">
          <li aria-hidden className="hidden grid-cols-[1fr_auto_auto] gap-4 px-4 py-2 font-data text-[11px] font-semibold uppercase tracking-widest text-text-secondary sm:grid">
            <span>Payment</span><span className="w-24 text-right">Bank match</span><span className="w-32 text-right">Amount</span>
          </li>
          {visible.map((p) => {
            const voided = Boolean(p.voided_at);
            const match = voided ? 'not_applicable' : b2bBankMatch(p.method, recon.data?.get(p.id));
            const expanded = openId === p.id;
            return (
              <li key={p.id} data-testid={`b2b-payment-row-${p.id}`}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenId(expanded ? null : p.id)}
                  className={`grid w-full grid-cols-[1fr_auto_auto] items-center gap-4 px-4 py-3 text-left text-sm hover:bg-surface-4 ${FOCUS_RING}`}
                >
                  <span className="flex items-start gap-2">
                    {expanded
                      ? <ChevronDown className="mt-0.5 h-3.5 w-3.5 text-text-secondary" aria-hidden />
                      : <ChevronRight className="mt-0.5 h-3.5 w-3.5 text-text-secondary" aria-hidden />}
                    <span>
                      <span className="flex items-center gap-2 font-data text-xs tabular-nums text-text-primary">
                        {p.payment_number}
                        {voided && (
                          <span className="rounded-sm border border-red px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-danger">
                            Voided
                          </span>
                        )}
                      </span>
                      <span className="block text-xs text-text-secondary">
                        {p.company_name ?? p.customer_name ?? 'Unknown'}
                        {' • '}
                        <span className="font-data tabular-nums">{formatDateTime(p.paid_at)}</span>
                        {' • '}
                        {b2bPaymentMethodLabel(p.method)}
                        {p.reference !== null && p.reference !== '' && (
                          <> • <span className="text-text-muted">{p.reference}</span></>
                        )}
                      </span>
                    </span>
                  </span>
                  <span className={`w-24 text-right text-xs ${match === null ? 'text-text-muted' : BANK_MATCH_TONE[match]}`}
                    data-testid={`b2b-payment-match-${p.id}`}>
                    {match === null ? '—' : B2B_BANK_MATCH_LABEL[match]}
                  </span>
                  <span className={`w-32 text-right font-data text-base tabular-nums ${voided ? 'text-text-muted line-through' : 'text-text-primary'}`}>
                    {formatCurrency(p.amount)}
                  </span>
                </button>
                {expanded && (
                  <B2bPaymentDetailPanel
                    paymentId={p.id}
                    reconciliation={recon.data?.get(p.id)}
                    canVoid={canVoid}
                    onVoid={() => setVoidTarget(p)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <VoidB2bPaymentModal
        open={voidTarget !== null}
        payment={voidTarget}
        onClose={() => setVoidTarget(null)}
      />
    </>
  );
}
