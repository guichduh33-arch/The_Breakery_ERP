// apps/backoffice/src/pages/inventory/MarginWatchPage.tsx
//
// Session 15 / Phase 5.A — Margin Watch.
//
// Lists margin alerts. Aucun job pg_cron ne les recalcule (relevé du
// 2026-12-05 : ni `recompute-recipe-margins-daily` en dev ni en prod). La marge
// se recalcule par trigger : changement de prix de vente ou de coût sur
// `products`, nouvelle version de recette sur `recipes`.
// Managers (inventory.production.create+)
// can acknowledge an alert with an optional note. Read access is gated by
// `reports.inventory.read` at the route level.

import { useMemo, useState, type JSX } from 'react';
import { Dialog, DialogDescription } from '@breakery/ui';
import { Button, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/BackofficeUi.js';
import type { CsvColumn } from '@breakery/domain';
import { formatCurrency, formatDateTimeShortWita, formatPercent, todayIsoDate } from '@breakery/utils';
import { useAuthStore } from '@/stores/authStore.js';
import { PageHeader } from '@/components/PageHeader.js';
import {
  useMarginAlerts,
  useAcknowledgeMarginAlert,
  type MarginAlertFilter,
  type MarginAlertRow,
} from '@/features/inventory-production/hooks/useMarginAlerts.js';
import { ExportButtons } from '@/features/reports/components/ExportButtons.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { ChevronRight } from 'lucide-react';

const marginCsvColumns: CsvColumn<MarginAlertRow>[] = [
  { header: 'Product',          accessor: (r) => r.productName ?? r.productId, format: 'text' },
  { header: 'Target Margin %',  accessor: (r) => r.targetMarginPct,            format: 'number' },
  { header: 'Expected Margin %',accessor: (r) => r.expectedMarginPct,          format: 'number' },
  { header: 'Delta %',          accessor: (r) => r.deltaPct,                   format: 'number' },
  { header: 'Cost per Unit',    accessor: (r) => r.costPerUnit,                format: 'idr-round100' },
  { header: 'Selling Price',    accessor: (r) => r.sellingPrice,               format: 'idr-round100' },
  { header: 'Computed At',      accessor: (r) => r.computedAt,                 format: 'datetime' },
  { header: 'Status',           accessor: (r) => r.acknowledgedAt === null ? 'Open' : 'Acknowledged', format: 'text' },
];

const FILTERS: { value: MarginAlertFilter; label: string }[] = [
  { value: 'open',  label: 'Open' },
  { value: 'acked', label: 'Acknowledged' },
  { value: 'all',   label: 'All' },
];

function fmtPct(n: number): string {
  return formatPercent(n, { digits: 2 });
}

// `Intl.NumberFormat('en-US', …)` rendait « 4850000 » sans devise ni séparateur
// de milliers cohérent avec le reste du back-office, et laissait deux décimales
// à une monnaie qui n'en a pas. `formatCurrency` est la source unique — elle rend
// « Rp 4.850.000 ».
const fmtMoney = formatCurrency;

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  // `toISOString()` rendait de l'UTC : un mouvement de 07:30 à Lombok
  // s'affichait « 23:30 » la veille. Le fuseau métier est Asia/Makassar.
  return formatDateTimeShortWita(d);
}

function deltaToneClass(delta: number): string {
  if (delta <= -10) return 'text-red font-semibold';
  if (delta <= -5)  return 'text-warning';
  return 'text-text-secondary';
}

export default function MarginWatchPage(): JSX.Element {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canRead = hasPermission('reports.inventory.read');
  const canAck  = hasPermission('inventory.production.create');

  const [filter, setFilter] = useState<MarginAlertFilter>('open');
  const [ackTarget, setAckTarget] = useState<MarginAlertRow | null>(null);
  const [ackNotes, setAckNotes]   = useState<string>('');
  const [error, setError]         = useState<string | null>(null);

  const q   = useMarginAlerts(filter);
  const ack = useAcknowledgeMarginAlert();

  const rows = useMemo<MarginAlertRow[]>(() => q.data ?? [], [q.data]);

  if (!canRead) {
    return (
      <div className="text-text-secondary">
        You do not have permission to view margin alerts.
      </div>
    );
  }

  function openAckModal(row: MarginAlertRow): void {
    setAckTarget(row);
    setAckNotes('');
    setError(null);
  }

  function closeAckModal(): void {
    setAckTarget(null);
    setAckNotes('');
  }

  async function submitAck(): Promise<void> {
    if (ackTarget === null) return;
    setError(null);
    try {
      await ack.mutateAsync({
        id:    ackTarget.id,
        notes: ackNotes.trim().length > 0 ? ackNotes.trim() : null,
      });
      closeAckModal();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to acknowledge.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Critique 2026-08-31 — comptabilité et inventaire étaient les seuls
          domaines sans fil d'Ariane. Motif recopié d'OrdersListPage, en ligne :
          en extraire un composant partagé serait une décision d'architecture. */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-text-muted">
        <span>Stock</span>
        <ChevronRight className="h-3 w-3 text-text-inert" aria-hidden />
        <span className="text-text-secondary">Margin watch</span>
      </nav>

      <PageHeader
        title="Margin Watch"
        subtitle="Recipe-built products whose expected gross margin has slipped below the per-product target. Updated when a selling price, a recipe or an ingredient cost changes."
        actions={
          <>
            {rows.length > 0 && (
              <ExportButtons
                csv={{
                  rows,
                  columns: marginCsvColumns,
                  // Le jour métier, pas le jour UTC : un export lancé le soir à
                  // Lombok se nommait de la veille.
                  filename: `margin-watch-${todayIsoDate()}`,
                }}
              />
            )}
            <div role="tablist" className="flex items-center gap-1 rounded-md border border-border-subtle p-1 text-xs">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={`rounded px-3 py-1 ${filter === f.value ? 'bg-surface-4 text-text-primary' : 'text-text-secondary'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </>
        }
      />

      {error !== null && (
        <div role="alert" className="rounded-md border border-red bg-red-soft p-2 text-xs text-red">
          {error}
        </div>
      )}

      <section data-testid="margin-watch-table" className="rounded-md border border-border-subtle bg-bg-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Target, expected and delta margin, cost, price, computation date and status per product</caption>
            <thead className="bg-surface-inert text-xs uppercase tracking-widest text-text-secondary">
              <tr>
                <th scope="col" className="px-3 py-2 text-left">Product</th>
                <th scope="col" className="px-3 py-2 text-right">Target</th>
                <th scope="col" className="px-3 py-2 text-right">Expected</th>
                <th scope="col" className="px-3 py-2 text-right">Delta</th>
                <th scope="col" className="px-3 py-2 text-right">Cost</th>
                <th scope="col" className="px-3 py-2 text-right">Price</th>
                <th scope="col" className="px-3 py-2 text-left">Computed</th>
                <th scope="col" className="px-3 py-2 text-left">Status</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {q.isLoading && (
                <tr><td colSpan={9} className="px-3 py-3 text-text-secondary">Loading…</td></tr>
              )}
              {!q.isLoading && rows.length === 0 && (
                <tr><td colSpan={9} className="px-3 py-3 text-text-secondary">
                  {filter === 'open' ? 'No open margin alerts. Everything is on target.' : 'No alerts match this filter.'}
                </td></tr>
              )}
              {rows.map((r) => (
                <tr key={r.id} data-testid={`margin-alert-row-${r.id}`} className="border-t border-border-subtle">
                  <td className="px-3 py-2">{r.productName ?? r.productId}</td>
                  <td className="px-3 py-2 text-right">{fmtPct(r.targetMarginPct)}</td>
                  <td className="px-3 py-2 text-right">{fmtPct(r.expectedMarginPct)}</td>
                  <td className={`px-3 py-2 text-right ${deltaToneClass(r.deltaPct)}`}>
                    {r.deltaPct > 0 ? '+' : ''}{fmtPct(r.deltaPct)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{fmtMoney(r.costPerUnit)}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">{fmtMoney(r.sellingPrice)}</td>
                  <td className="px-3 py-2 text-xs text-text-secondary">{fmtDateTime(r.computedAt)}</td>
                  <td className="px-3 py-2 text-xs">
                    {r.acknowledgedAt === null ? (
                      <span className="text-warning">Open</span>
                    ) : (
                      <span className="text-text-secondary">Acked {fmtDateTime(r.acknowledgedAt)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.acknowledgedAt === null && canAck && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => openAckModal(r)}
                        aria-label={`Acknowledge alert for ${r.productName ?? r.productId}`}
                      >
                        Acknowledge
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Ack modal — Radix-backed Dialog from @breakery/ui (S22/1.A.2 :
          replaced raw `fixed inset-0` overlay div with focus-trapped Dialog). */}
      <Dialog
        open={ackTarget !== null}
        onOpenChange={(open) => {
          if (!open) closeAckModal();
        }}
      >
        <DialogContent
          aria-label="Acknowledge margin alert"
          data-testid="ack-modal"
          className="max-w-md"
        >
          <DialogHeader>
            <DialogTitle>Acknowledge alert</DialogTitle>
            {ackTarget !== null && (
              <DialogDescription>
                {ackTarget.productName ?? ackTarget.productId} — expected {fmtPct(ackTarget.expectedMarginPct)} vs target {fmtPct(ackTarget.targetMarginPct)} ({fmtPct(ackTarget.deltaPct)}).
              </DialogDescription>
            )}
          </DialogHeader>
          <label className="block text-xs">
            <span className="block text-text-secondary">Notes (optional)</span>
            <textarea
              value={ackNotes}
              onChange={(e) => setAckNotes(e.target.value)}
              rows={3}
              className={`mt-1 w-full rounded-md border border-border-strong bg-bg-input p-2 text-sm placeholder:text-text-muted ${FOCUS_RING}`}
              placeholder="Reason / corrective action"
              aria-label="Acknowledgement notes"
            />
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={closeAckModal}>Cancel</Button>
            <Button
              variant="ink"
              type="button"
              onClick={() => { void submitAck(); }}
              disabled={ack.isPending}
              aria-label="Confirm acknowledge"
            >
              {ack.isPending ? 'Saving…' : 'Acknowledge'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
