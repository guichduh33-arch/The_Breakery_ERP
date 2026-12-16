// apps/backoffice/src/features/btob/components/B2bInvoicesTab.tsx
// Session 56 — DEV-S52-03 : per-invoice surface (view_b2b_invoices).
// Filters: customer + unpaid-only (default ON) + page-level search.
// Row actions: Record payment (pre-checks the invoice), Cancel (b2b_pending,
// nothing allocated, gate b2b.order.cancel).

import { useMemo, useState, type JSX } from 'react';
import { Download, FileText, XCircle } from 'lucide-react';
import { Select } from '@breakery/ui';
import { Button, EmptyState } from '@/components/BackofficeUi.js';
import { formatCurrency, formatDate } from '@breakery/utils';
import { B2B_PENDING_STATUS, useB2bInvoices, type B2bInvoiceRow } from '../hooks/useB2bInvoices.js';
import { useAuthStore } from '@/stores/authStore.js';
import { useB2bCustomers } from '../hooks/useB2bCustomers.js';
import { useDownloadB2bInvoice } from '../hooks/useDownloadB2bInvoice.js';
import { CancelB2bOrderModal } from './CancelB2bOrderModal.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import {
  B2B_SETTLEMENT_BADGE,
  B2B_SETTLEMENT_LABEL,
  B2B_SETTLEMENT_TONE,
  settlementOf,
} from '../paymentStatusMeta.js';

export interface B2bInvoicesTabProps {
  search:    string;
  canRecord: boolean;
  canCancel: boolean;
  onRecord:  (customerId: string, invoiceIds?: string[]) => void;
}

interface InvoiceRowProps {
  inv:       B2bInvoiceRow;
  canRecord: boolean;
  canCancel: boolean;
  onRecord:  (customerId: string, invoiceIds?: string[]) => void;
  onCancel:  (inv: B2bInvoiceRow) => void;
}

// Own useDownloadB2bInvoice per row: isPending only tracks this row's export,
// so an in-flight PDF never disables the other rows' buttons.
function InvoiceRow({ inv, canRecord, canCancel, onRecord, onCancel }: InvoiceRowProps): JSX.Element {
  const isSuperAdmin = useAuthStore((s) => s.user?.role_code === 'SUPER_ADMIN');
  const invoicePdf = useDownloadB2bInvoice();
  const settlement = settlementOf(Number(inv.outstanding), Number(inv.amount_paid));
  // Retirée : annulation réservée au propriétaire (cancel v7), le bouton n'est
  // pas proposé aux autres.
  const cancellable = inv.order_status === B2B_PENDING_STATUS && Number(inv.amount_paid) === 0
    && (!inv.b2b_delivered_at || isSuperAdmin);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
      <div>
        <div className="flex items-center gap-2">
          <span className="font-data text-xs tabular-nums text-text-primary">{inv.invoice_number ?? inv.order_number}</span>
          <span className={`${B2B_SETTLEMENT_BADGE} ${B2B_SETTLEMENT_TONE[settlement]}`}>
            {B2B_SETTLEMENT_LABEL[settlement]}
          </span>
        </div>
        <div className="text-xs text-text-secondary">
          {inv.invoice_number !== null && `${inv.order_number} • `}
          {inv.b2b_company_name ?? inv.customer_name ?? 'Unknown'}
          {' • '}{formatDate(inv.invoice_date)}
          {' • '}{inv.age_days}d
        </div>
      </div>
      <div className="flex items-center gap-4">
        <div className="text-right text-xs">
          <div className="font-data text-base tabular-nums text-text-primary">{formatCurrency(Number(inv.outstanding))}</div>
          <div className="text-text-muted">
            of {formatCurrency(Number(inv.invoice_total))} • paid {formatCurrency(Number(inv.amount_paid))}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => invoicePdf.download({ orderId: inv.invoice_id, invoiceNumber: inv.invoice_number, orderNumber: inv.order_number })}
            disabled={invoicePdf.isPending}
            data-testid={`inv-pdf-${inv.order_number}`}
          >
            <Download className="mr-1 h-3.5 w-3.5" aria-hidden /> Invoice PDF
          </Button>
          {canRecord && Number(inv.outstanding) > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onRecord(inv.customer_id, [inv.invoice_id])}
              data-testid={`inv-record-${inv.order_number}`}
            >
              Record payment
            </Button>
          )}
          {canCancel && cancellable && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onCancel(inv)}
              className="text-red"
              data-testid={`inv-cancel-${inv.order_number}`}
            >
              <XCircle className="mr-1 h-3.5 w-3.5" aria-hidden /> Cancel
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

export function B2bInvoicesTab({ search, canRecord, canCancel, onRecord }: B2bInvoicesTabProps): JSX.Element {
  const customers = useB2bCustomers();
  const [customerId, setCustomerId] = useState('');
  const [unpaidOnly, setUnpaidOnly] = useState(true);
  const [cancelTarget, setCancelTarget] = useState<B2bInvoiceRow | null>(null);

  const invoices = useB2bInvoices(customerId || undefined, unpaidOnly);

  const rows = useMemo(() => {
    const q = search.toLowerCase();
    return (invoices.data ?? []).filter((r) =>
      q === '' ||
      r.order_number.toLowerCase().includes(q) ||
      // Le numéro de facture est celui que le client cite : il doit trouver la ligne.
      (r.invoice_number ?? '').toLowerCase().includes(q) ||
      (r.b2b_company_name ?? '').toLowerCase().includes(q) ||
      (r.customer_name ?? '').toLowerCase().includes(q));
  }, [invoices.data, search]);

  return (
    <div className="border-t border-border-subtle">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <Select
          value={customerId}
          onChange={(e) => { setCustomerId(e.target.value); }}
          className="w-56"
          aria-label="Filter by customer"
          data-testid="inv-customer-filter"
        >
          <option value="">All customers</option>
          {customers.data?.map((c) => (
            <option key={c.id} value={c.id}>{c.b2b_company_name ?? c.name}</option>
          ))}
        </Select>
        <label className="flex items-center gap-2 text-sm text-text-secondary">
          <input className={FOCUS_RING}
            type="checkbox"
            checked={unpaidOnly}
            onChange={(e) => setUnpaidOnly(e.target.checked)}
            data-testid="inv-unpaid-toggle"
          />
          Unpaid only
        </label>
      </div>

      {/* « No invoices » sur une requête tombée faisait lire « rien à
          encaisser ». Le bandeau surplombe les lignes déjà chargées ; il ne
          les remplace que s'il n'y en a aucune. */}
      {invoices.isError && (
        <div className="px-4 pb-4">
          <QueryErrorBanner
            detail={invoices.error.message}
            onRetry={() => { void invoices.refetch(); }}
            data-testid="inv-error"
          >
            Invoices could not be loaded — this does not mean nothing is due.
          </QueryErrorBanner>
        </div>
      )}
      {invoices.isLoading ? (
        <div className="p-6 text-sm text-text-secondary">Loading…</div>
      ) : invoices.data === undefined ? null : rows.length === 0 ? (
        <EmptyState icon={FileText} title="No invoices" description="B2B invoices will appear here." size="md" />
      ) : (
        <ul className="divide-y divide-border-subtle" data-testid="inv-list">
          {rows.map((inv) => (
            <InvoiceRow
              key={inv.invoice_id}
              inv={inv}
              canRecord={canRecord}
              canCancel={canCancel}
              onRecord={onRecord}
              onCancel={setCancelTarget}
            />
          ))}
        </ul>
      )}

      {cancelTarget !== null && (
        <CancelB2bOrderModal
          open
          orderId={cancelTarget.invoice_id}
          orderNumber={cancelTarget.order_number}
          onClose={() => setCancelTarget(null)}
        />
      )}
    </div>
  );
}
