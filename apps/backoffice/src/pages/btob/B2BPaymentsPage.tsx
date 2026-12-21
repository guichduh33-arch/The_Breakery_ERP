// apps/backoffice/src/pages/btob/B2BPaymentsPage.tsx
//
// Règlements B2B : recouvrement (Outstanding, Aging), règlements reçus et
// factures. L'onglet du bandeau ouvre la modale RecordB2bPaymentModal.
//
// L'état de liste vit dans l'URL — onglet (`tab`, deep-link des écritures
// comptables vers Invoices), recherche (`q`), méthode (`method`) et période
// (`period`) : le retour arrière rend la vue qu'on regardait (audit Sales
// 2026-11-21). Une valeur inconnue retombe sur le défaut.
// 2026-12-16 (lot A) : l'onglet Received vit dans B2bPaymentsReceivedTab
// (rapprochement bancaire par ligne, détail, annulation) ; sa vue (`view` :
// tous, non rapprochés, annulés) vit aussi dans l'URL.

import { useCallback, useMemo, useState, type JSX } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Plus,
  Search,
} from 'lucide-react';
import { Select, Tabs, TabsContent } from '@breakery/ui';
import { Button, Card, EmptyState, TabsList, TabsTrigger } from '@/components/BackofficeUi.js';
import { formatCurrency } from '@breakery/utils';
import { PageHeader } from '@/components/PageHeader.js';
import { Breadcrumb } from '@/components/Breadcrumb.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { useListParams } from '@/hooks/useListParams.js';
// Voir B2BDashboardPage : la tuile du back-office (23 px + `valueTitle`) et non
// celle de `@breakery/ui` (34 px), qui coupe tout montant au-delà de huit
// caractères. Un encours d'AR en fait neuf.
import { KpiTile, KPI_NOTE } from '@/components/kpi/KpiTile.js';
import { formatCount, formatIdr, formatIdrShort } from '@/features/dashboard/utils/format.js';
import { TOOLBAR_BTN_PRIMARY } from '@/components/toolbarButton.js';
import { FOCUS_RING, FOCUS_WITHIN_RING } from '@/components/focusRing.js';
import { useAuthStore } from '@/stores/authStore.js';
import { usePendingPaymentTargets } from '@/lib/useFinancialAttempt.js';
import { useB2bDashboard } from '@/features/btob/hooks/useB2bDashboard.js';
import { useB2bDebtors, type B2bDebtorRow } from '@/features/btob/hooks/useB2bDebtors.js';
import {
  useB2bPaymentsReceived,
  B2B_PAYMENTS_RECEIVED_CAP,
  type B2bPaymentReceivedRow,
  type B2bPaymentsPeriod,
} from '@/features/btob/hooks/useB2bPaymentsReceived.js';
import { RecordB2bPaymentModal } from '@/features/btob/components/RecordB2bPaymentModal.js';
import { B2bInvoicesTab } from '@/features/btob/components/B2bInvoicesTab.js';
import {
  B2bPaymentsReceivedTab,
  B2B_RECEIVED_VIEW_LABEL,
  type B2bReceivedView,
} from '@/features/btob/components/B2bPaymentsReceivedTab.js';
import { AgingBucketsGrid } from '@/features/btob/components/AgingBucketsGrid.js';
import { useB2bOverdueCount, useB2bOverdueFilter } from '@/features/btob/hooks/useB2bOverdue.js';
import {
  B2B_PAYMENT_METHODS,
  b2bPaymentMethodLabel,
} from '@/features/btob/b2bPaymentMethods.js';

type TabKey = 'received' | 'outstanding' | 'invoices' | 'aging';

// Ordre de la fiche B2B.md §9 — le recouvrement d'abord ; Invoices reste en
// 4ᵉ : il porte le deep-link JE (?tab=invoices) et les actions par facture.
const TAB_KEYS: readonly TabKey[] = ['outstanding', 'aging', 'received', 'invoices'];

const PERIOD_LABEL: Record<B2bPaymentsPeriod, string> = {
  all: 'All dates',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  mtd: 'Month to date',
};

export default function B2BPaymentsPage(): JSX.Element {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canRead   = hasPermission('customers.read');
  const canRecord = hasPermission('b2b.payment.record');
  const pendingPaymentTargets = usePendingPaymentTargets();
  const dash = useB2bDashboard();
  const debtors = useB2bDebtors();
  // L'onglet, la recherche, la méthode et la période vivent dans l'URL. Le
  // lien d'une écriture comptable (reference_type b2b_*) arrive par `?tab=invoices`.
  const [params, patchParams] = useListParams();
  const tabParam = params.get('tab');
  const tab: TabKey = TAB_KEYS.includes(tabParam as TabKey) ? (tabParam as TabKey) : 'outstanding';
  const search = (params.get('q') ?? '').slice(0, 64);
  const methodParam = params.get('method') ?? 'all';
  const periodParam = params.get('period') ?? '';
  const period: B2bPaymentsPeriod = Object.hasOwn(PERIOD_LABEL, periodParam)
    ? (periodParam as B2bPaymentsPeriod)
    : 'all';
  const setTab = (next: TabKey): void => { patchParams({ tab: next === 'outstanding' ? null : next }); };
  const setSearch = (next: string): void => { patchParams({ q: next }); };
  const setMethod = (next: string): void => { patchParams({ method: next === 'all' ? null : next }); };
  const viewParam = params.get('view') ?? '';
  const receivedView: B2bReceivedView = Object.hasOwn(B2B_RECEIVED_VIEW_LABEL, viewParam)
    ? (viewParam as B2bReceivedView)
    : 'active';
  const setReceivedView = (next: string): void => {
    patchParams({ view: Object.hasOwn(B2B_RECEIVED_VIEW_LABEL, next) && next !== 'active' ? next : null });
  };
  const setPeriod = (next: string): void => {
    patchParams({ period: Object.hasOwn(PERIOD_LABEL, next) && next !== 'all' ? next : null });
  };
  const [recordOpen, setRecordOpen] = useState<boolean>(false);
  const [recordCustomerId, setRecordCustomerId] = useState<string | undefined>(undefined);
  const [recordInvoiceIds, setRecordInvoiceIds] = useState<string[] | undefined>(undefined);
  const canCancel = hasPermission('b2b.order.cancel');
  const canVoid   = hasPermission('b2b.payment.void');

  function openRecord(customerId?: string, invoiceIds?: string[]): void {
    setRecordCustomerId(customerId);
    setRecordInvoiceIds(invoiceIds);
    setRecordOpen(true);
  }

  const payments = useB2bPaymentsReceived(period);
  // « Overdue » : définition unique du module (b2bOverdue.ts), comptée serveur.
  const overdue = useB2bOverdueFilter();
  const overdueCount = useB2bOverdueCount(overdue.filter);
  // Les annulés se lisent à part : jamais dans les totaux ni le compteur.
  const voidedPayments = useB2bPaymentsReceived(period, 'voided', tab === 'received' && receivedView === 'voided');

  // Options du filtre : toutes les méthodes que la modale enregistre, plus
  // toute valeur d'enum déjà présente en base hors de ce sous-ensemble
  // (import historique) — aucune ligne ne doit échapper au filtre.
  const methodOptions = useMemo<readonly string[]>(() => {
    const seen = new Set<string>(B2B_PAYMENT_METHODS);
    const extra = (payments.data?.rows ?? []).map((r) => r.method).filter((m) => !seen.has(m));
    return [...B2B_PAYMENT_METHODS, ...new Set(extra)];
  }, [payments.data]);
  // Une méthode inconnue de l'URL est ignorée : elle ne filtre rien en silence.
  const method = methodOptions.includes(methodParam) ? methodParam : 'all';

  const filterRows = useCallback((rows: readonly B2bPaymentReceivedRow[]): B2bPaymentReceivedRow[] =>
    rows.filter((r) => {
      if (method !== 'all' && r.method !== method) return false;
      if (search === '') return true;
      const q = search.toLowerCase();
      return (
        r.payment_number.toLowerCase().includes(q) ||
        (r.company_name ?? '').toLowerCase().includes(q) ||
        (r.customer_name ?? '').toLowerCase().includes(q) ||
        (r.reference     ?? '').toLowerCase().includes(q)
      );
    }), [method, search]);
  const filteredPayments = useMemo(() => filterRows(payments.data?.rows ?? []), [filterRows, payments.data]);
  const filteredVoided = useMemo(() => filterRows(voidedPayments.data?.rows ?? []), [filterRows, voidedPayments.data]);

  const totalReceived = useMemo(
    () => filteredPayments.reduce((acc, r) => acc + r.amount, 0),
    [filteredPayments],
  );

  if (!canRead) {
    return <div className="text-text-secondary">No access to B2B payments.</div>;
  }

  const totalOutstanding = dash.data?.outstandingAr ?? 0;
  const aging = dash.data?.aging ?? [];

  // Tous les débiteurs, pas le top 5 du dashboard (voir useB2bDebtors).
  const debtorsTotal = debtors.data?.total ?? 0;
  const debtorsHidden = debtorsTotal - (debtors.data?.rows.length ?? 0);
  const filteredOutstanding = (debtors.data?.rows ?? [])
    .filter((c) => search === '' || c.name.toLowerCase().includes(search.toLowerCase())
      || (c.b2b_company_name ?? '').toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="flex flex-col gap-[13px]">
      <Breadcrumb items={[{ label: 'Sales' }, { label: 'B2B payments' }]} />

      <PageHeader
        title="B2B payments"
        subtitle="Manage payments and receivables tracking"
        actions={
          <button
            type="button"
            className={TOOLBAR_BTN_PRIMARY}
            disabled={!canRecord}
            onClick={() => openRecord()}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> {pendingPaymentTargets.length > 0 ? 'Check pending payments' : 'Record payment'}
          </button>
        }
      />

      {/* Un échec ou un chargement rendent des tirets, jamais des zéros (ADR-025). */}
      {dash.error !== null && (
        <QueryErrorBanner onRetry={() => { void dash.refetch(); }} data-testid="b2b-payments-dash-error">
          Receivables could not be loaded — Outstanding and Aging show dashes rather
          than numbers that would be wrong.
        </QueryErrorBanner>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Total received"
          value={payments.data === undefined ? '—' : formatIdrShort(totalReceived)}
          {...(payments.data !== undefined ? { valueTitle: formatIdr(totalReceived) } : {})}
          unavailable={payments.data === undefined}
          testId="kpi-b2b-total-received"
        >
          {/* La somme est faite sur les lignes lues : plafonnée, elle se dit. */}
          <span className={KPI_NOTE}>
            {payments.data?.capped === true
              ? `Latest ${formatCount(B2B_PAYMENTS_RECEIVED_CAP)} payments only · ${PERIOD_LABEL[period]}`
              : PERIOD_LABEL[period]}
          </span>
        </KpiTile>
        <KpiTile
          label="Outstanding"
          value={dash.data === undefined ? '—' : formatIdrShort(totalOutstanding)}
          {...(dash.data !== undefined ? { valueTitle: formatIdr(totalOutstanding) } : {})}
          unavailable={dash.data === undefined}
          testId="kpi-b2b-outstanding"
        />
        <KpiTile
          label="Payments received"
          value={payments.data === undefined
            ? '—'
            : `${formatCount(filteredPayments.length)}${payments.data.capped ? '+' : ''}`}
          unavailable={payments.data === undefined}
          testId="kpi-b2b-payments-count"
        />
        {/* Même définition que la liste des commandes et Finance > AR aging :
            échéance = date de facture + délai du client (30 j sinon). L'ancienne
            tuile comptait les factures de plus de 30 j d'âge. */}
        <KpiTile
          label="Overdue"
          value={overdueCount.data === undefined ? '—' : formatCount(overdueCount.data)}
          unavailable={overdueCount.data === undefined}
          testId="kpi-b2b-overdue"
        >
          <span className={KPI_NOTE}>Invoices past due · customer terms, 30 days by default</span>
        </KpiTile>
      </div>

      <Card variant="default" padding="none">
        <Tabs value={tab} onValueChange={(v) => { setTab(TAB_KEYS.includes(v as TabKey) ? (v as TabKey) : 'outstanding'); }}>
          <TabsList className="border-b border-border-subtle px-3">
            <TabsTrigger value="outstanding">
              <Clock className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Outstanding ({debtors.data === undefined ? '—' : filteredOutstanding.length})
            </TabsTrigger>
            <TabsTrigger value="aging">
              <AlertCircle className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Aging report
            </TabsTrigger>
            <TabsTrigger value="received">
              <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Received ({filteredPayments.length})
            </TabsTrigger>
            <TabsTrigger value="invoices">
              <FileText className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Invoices
            </TabsTrigger>
          </TabsList>

          {/* Chaque contrôle ne se rend que sur les onglets où il agit : la
              recherche ne parle pas à Aging, méthode/période qu'à Received. */}
          {tab !== 'aging' && (
            <div className="space-y-3 p-4">
              <div className={`flex items-center gap-2 rounded-md border border-border-subtle bg-bg-base px-3 ${FOCUS_WITHIN_RING}`}>
                <Search className="h-4 w-4 text-text-secondary" aria-hidden />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search…"
                  className="h-9 w-full bg-transparent text-sm text-text-primary focus-visible:outline-none placeholder:text-text-muted"
                  aria-label="Search payments"
                />
              </div>
              {tab === 'received' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="b2b-payments-method" className="sr-only">Payment method</label>
                  <Select
                    id="b2b-payments-method"
                    value={method}
                    onChange={(e) => { setMethod(e.target.value); }}
                    className="w-44"
                  >
                    <option value="all">All methods</option>
                    {methodOptions.map((m) => (
                      <option key={m} value={m}>{b2bPaymentMethodLabel(m)}</option>
                    ))}
                  </Select>
                  <label htmlFor="b2b-payments-view" className="sr-only">Payment status</label>
                  <Select
                    id="b2b-payments-view"
                    value={receivedView}
                    onChange={(e) => { setReceivedView(e.target.value); }}
                    className="w-44"
                  >
                    {Object.entries(B2B_RECEIVED_VIEW_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </Select>
                  <label htmlFor="b2b-payments-period" className="sr-only">Period</label>
                  <Select
                    id="b2b-payments-period"
                    value={period}
                    onChange={(e) => { setPeriod(e.target.value); }}
                    className="w-44"
                  >
                    {Object.entries(PERIOD_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
          )}

          <TabsContent value="received">
            <div className="border-t border-border-subtle">
              {receivedView === 'voided' ? (
                <B2bPaymentsReceivedTab
                  view="voided"
                  rows={filteredVoided}
                  isLoading={voidedPayments.isLoading}
                  error={voidedPayments.error}
                  onRetry={() => { void voidedPayments.refetch(); }}
                  canVoid={false}
                />
              ) : (
                <B2bPaymentsReceivedTab
                  view={receivedView}
                  rows={filteredPayments}
                  isLoading={payments.isLoading}
                  error={payments.error}
                  onRetry={() => { void payments.refetch(); }}
                  canVoid={canVoid}
                />
              )}
            </div>
          </TabsContent>

          <TabsContent value="outstanding">
            <div className="border-t border-border-subtle">
              {debtors.isLoading ? (
                <div className="p-6 text-sm text-text-secondary" role="status">Loading…</div>
              ) : debtors.error !== null ? (
                <p role="alert" className="m-4 rounded-md border border-red bg-red-soft p-3 text-sm text-red-as-text">
                  Outstanding balances could not be loaded.{' '}
                  <button type="button" className={`rounded-sm underline ${FOCUS_RING}`} onClick={() => { void debtors.refetch(); }}>
                    Try again
                  </button>
                </p>
              ) : filteredOutstanding.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="No outstanding balances" size="md" />
              ) : (
                <>
                  <ul className="divide-y divide-border-subtle">
                    {filteredOutstanding.map((c) => (
                      <OutstandingRow key={c.id} client={c} canRecord={canRecord} onRecord={openRecord} />
                    ))}
                  </ul>
                  {debtorsHidden > 0 && (
                    <p className="border-t border-border-subtle px-4 py-3 text-xs text-text-secondary">
                      Showing the {formatCount(debtors.data?.rows.length ?? 0)} largest balances of {formatCount(debtorsTotal)} clients in debt.
                    </p>
                  )}
                </>
              )}
            </div>
          </TabsContent>

          <TabsContent value="invoices">
            <B2bInvoicesTab
              search={search}
              canRecord={canRecord}
              canCancel={canCancel}
              onRecord={openRecord}
            />
          </TabsContent>

          <TabsContent value="aging">
            <div className="border-t border-border-subtle p-4">
              {dash.isLoading ? (
                <div className="p-2 text-sm text-text-secondary">Loading…</div>
              ) : dash.error !== null ? (
                <div className="p-2 text-sm text-text-secondary" role="alert">
                  The aging report could not be loaded.
                </div>
              ) : aging.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="No outstanding receivables" size="md" />
              ) : (
                <AgingBucketsGrid buckets={aging} />
              )}
            </div>
          </TabsContent>
        </Tabs>
      </Card>

      <RecordB2bPaymentModal
        open={recordOpen}
        initialCustomerId={recordCustomerId}
        initialInvoiceIds={recordInvoiceIds}
        onClose={() => setRecordOpen(false)}
      />
    </div>
  );
}

function OutstandingRow({ client, canRecord, onRecord }: { client: B2bDebtorRow; canRecord: boolean; onRecord: (customerId: string) => void }): JSX.Element {
  const overLimit = client.b2b_credit_limit !== null
    && Number(client.b2b_current_balance) > Number(client.b2b_credit_limit);
  return (
    <li className="flex items-center justify-between px-4 py-3 text-sm">
      <div>
        <div className="font-medium text-text-primary">{client.b2b_company_name ?? client.name}</div>
        <div className="text-xs text-text-secondary">
          Limit: {client.b2b_credit_limit === null ? 'unlimited' : formatCurrency(Number(client.b2b_credit_limit))}
        </div>
      </div>
      <div className="text-right">
        <div className={['font-data text-base tabular-nums', overLimit ? 'text-danger' : 'text-warning'].join(' ')}>
          {formatCurrency(Number(client.b2b_current_balance))}
        </div>
        {overLimit && <div className="font-data font-semibold text-xs uppercase tracking-widest text-danger">Over limit</div>}
        {canRecord && (
          <Button variant="ghost" size="sm" onClick={() => onRecord(client.id)} data-testid={`out-record-${client.id}`}>
            Record payment
          </Button>
        )}
      </div>
    </li>
  );
}
