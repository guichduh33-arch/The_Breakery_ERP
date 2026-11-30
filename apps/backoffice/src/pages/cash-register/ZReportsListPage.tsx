// apps/backoffice/src/pages/cash-register/ZReportsListPage.tsx
//
// Archétype LIST (direction « Instrument ») — les archives de fin de service.
//
// Refonte 2026-08-07. L'écran précédent était une table écrite à la main dans
// une Card, sous un titre en Playfair, avec un `<select>` de statut posé dans le
// bandeau. Trois choses changent, et aucune n'est cosmétique :
//
//   · Les compteurs SONT les filtres. Un `<select>` cache le nombre de rapports
//     dans chaque état ; la bande le montre et le rend cliquable d'un geste.
//   · Attendu / compté / ÉCART entrent dans la liste. C'est le cœur de la
//     refonte : signer est irréversible, donc l'écart doit être lisible AVANT
//     la signature. Le lire dans le PDF après coup ne protège personne.
//   · La table passe au DataTable partagé — en-tête sur remplissage inerte,
//     libellés mono, pied toujours rendu, état vide correct.
//
// Les trois actions de ligne (PDF, signer, annuler) et leurs testids sont
// conservés tels quels : la refonte porte sur la lecture, pas sur les gestes.

import { useMemo, useState, type JSX } from 'react';
import { toast } from 'sonner';
import { FileDown, FileText, Loader2, Signature, XOctagon } from 'lucide-react';
import { type DataTableColumn } from '@breakery/ui';
import { Button, DataTable } from '@/components/BackofficeUi.js';
import { formatCurrency, formatDateTime as formatStamp } from '@breakery/utils';
import { StatusChip, type StatusTone } from '@/components/StatusChip.js';
import { PageHeader } from '@/components/PageHeader.js';
import { ListCounterStrip, type ListCounter } from '@/components/ListCounterStrip.js';
import { TOOLBAR_BTN_SECONDARY, TOOLBAR_ICON } from '@/components/toolbarButton.js';
import { useZReports, type ZReportStatus, type ZReportListRow } from '../../features/cash-register/hooks/useZReports.js';
import { useGenerateZReportPdf } from '../../features/cash-register/hooks/useGenerateZReportPdf.js';
import { SignZReportModal } from '../../features/cash-register/components/SignZReportModal.js';
import { VoidZReportModal } from '../../features/cash-register/components/VoidZReportModal.js';
import { DateRangePicker } from '../../features/reports/components/DateRangePicker.js';
import { useAuthStore } from '@/stores/authStore.js';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';
import { useListParams } from '@/hooks/useListParams.js';
import { zReportStatusLabel } from '@/features/accounting/utils/financeLabels.js';

// Lot F8-02 (audit Finance 2026-11-30) : l'horodatage passe par le format de
// table du fuseau métier (`24 May 2026, 18:00`). Le `slice` d'ISO rendait
// l'heure UTC, huit heures trop tôt pour la boutique.
function formatDateTime(iso: string | null | undefined): string {
  if (iso === null || iso === undefined || iso === '') return '—';
  return formatStamp(iso);
}

/** Un montant absent n'est pas un montant nul — il se rend en tiret. */
function money(value: number | null): string {
  return value === null ? '—' : formatCurrency(value);
}

// Lot F8-03 : « signed » portait la variante `default` du `Badge` partagé,
// soit un aplat d'or. Signé est la fin normale (succès), annulé un retrait
// (danger), brouillon un état d'attente (neutre) — sans aplat.
function statusTone(status: ZReportStatus): StatusTone {
  if (status === 'signed') return 'success';
  if (status === 'voided') return 'danger';
  return 'neutral';
}

/** L'écart porte sa couleur : nul = neutre, non nul = alerte, inconnu = muet. */
function varianceTone(value: number | null): string {
  if (value === null) return 'text-text-muted';
  if (Math.abs(value) < 0.005) return 'text-text-primary';
  return 'text-danger';
}

function signedVariance(value: number | null): string {
  if (value === null) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatCurrency(value)}`;
}

/**
 * Le service en une ligne : « 20 Oct 2026, 08:00 → 16:05 ». La fermeture ne
 * répète pas le jour quand elle tombe le même jour métier.
 */
function shiftSpan(openedAt: string | null, closedAt: string | null): string {
  if (openedAt === null) return '—';
  const open = formatStamp(openedAt);
  if (closedAt === null) return `${open} → open`;
  const close = formatStamp(closedAt);
  const [openDay] = open.split(', ');
  const [closeDay, closeTime] = close.split(', ');
  return openDay === closeDay && closeTime !== undefined ? `${open} → ${closeTime}` : `${open} → ${close}`;
}

type StatusFilter = ZReportStatus | 'all';

/** Une valeur d'URL inconnue retombe sur « tous », jamais sur un état impossible. */
function parseStatus(v: string | null): StatusFilter {
  return v === 'draft' || v === 'signed' || v === 'voided' ? v : 'all';
}

export default function ZReportsListPage(): JSX.Element {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canSign = hasPermission('zreports.sign');
  const canVoid = hasPermission('zreports.void');

  // Lot F4-03 (audit Finance 2026-11-30) — statut et période vivent dans
  // l'URL : revenir d'un PDF ou d'une autre page retrouve la même vue, et le
  // lien se partage. `useListParams` écrit en `replace`, sans empiler l'historique.
  const [params, patchParams] = useListParams();
  const status    = parseStatus(params.get('status'));
  const startDate = params.get('start') ?? '';
  const endDate   = params.get('end') ?? '';
  const setStart = (v: string) => { patchParams({ start: v }); };
  const setEnd   = (v: string) => { patchParams({ end: v }); };
  const [signOpen, setSignOpen] = useState<string | null>(null);
  const [voidOpen, setVoidOpen] = useState<string | null>(null);
  const [pendingPdfId, setPendingPdfId] = useState<string | null>(null);

  // La plage de dates est envoyée au serveur ; le statut est filtré ICI, pour
  // que les compteurs restent stables quand on en sélectionne un. Un compteur
  // qui se recalcule sur son propre filtre afficherait « Signed 12 » puis
  // « Signed 12, Draft 0 » — il ne compterait plus rien d'utile.
  const dateFilters: { startDate?: string; endDate?: string } = {};
  if (startDate !== '') dateFilters.startDate = startDate;
  if (endDate !== '') dateFilters.endDate = endDate;

  const { data, isLoading, error } = useZReports(dateFilters);
  const pdfMutation = useGenerateZReportPdf();

  const allRows = useMemo(() => data?.rows ?? [], [data]);
  // Lot F7 : la lecture est plafonnée ; au-delà, on le dit au lieu de compter
  // la tranche reçue comme le tout.
  const existing = data?.total ?? allRows.length;
  const truncated = existing > allRows.length;
  const rows = useMemo(
    () => (status === 'all' ? allRows : allRows.filter((r) => r.status === status)),
    [allRows, status],
  );

  const counters = useMemo<ListCounter[]>(() => {
    const by = (s: ZReportStatus): number => allRows.filter((r) => r.status === s).length;
    // Un rapport non signé dont l'écart est non nul est ce que cet écran sert à
    // attraper. Il ne filtre pas — c'est un signal, et il vaut pour la période
    // affichée, pas pour le filtre de statut courant.
    const unresolved = allRows.filter(
      (r) => r.status === 'draft' && r.variance_total !== null && Math.abs(r.variance_total) >= 0.005,
    ).length;

    return [
      { id: 'all', label: 'All reports', value: allRows.length, onSelect: () => { patchParams({ status: null }); } },
      { id: 'draft', label: 'Draft', value: by('draft'), tone: by('draft') > 0 ? 'warning' : 'neutral', onSelect: () => { patchParams({ status: 'draft' }); } },
      { id: 'signed', label: 'Signed', value: by('signed'), tone: 'success', onSelect: () => { patchParams({ status: 'signed' }); } },
      { id: 'voided', label: 'Voided', value: by('voided'), onSelect: () => { patchParams({ status: 'voided' }); } },
      {
        id: 'unresolved',
        label: 'Unsigned w/ variance',
        value: unresolved,
        tone: unresolved > 0 ? 'danger' : 'neutral',
        title: 'Drafts whose cash count does not match the expected amount. Signing is irreversible — resolve these first.',
      },
    ];
  }, [allRows, patchParams]);

  const handleViewPdf = async (row: ZReportListRow): Promise<void> => {
    setPendingPdfId(row.id);
    try {
      const result = await pdfMutation.mutateAsync({ zreportId: row.id });
      if (result.signed_url !== null && result.signed_url !== undefined && result.signed_url !== '') {
        window.open(result.signed_url, '_blank', 'noopener,noreferrer');
      } else {
        toast.error('The PDF was generated without a download link. Try again in a moment.');
      }
    } catch (e) {
      // Lot F1 (audit Finance) : un `try/finally` sans `catch` avalait l'échec —
      // le bouton se rallumait et rien ne disait pourquoi le PDF n'arrivait pas.
      toast.error(`Could not open the PDF: ${e instanceof Error ? e.message : 'unknown error'}`);
    } finally {
      setPendingPdfId(null);
    }
  };

  const columns: DataTableColumn<ZReportListRow>[] = [
    {
      id: 'generated_at',
      header: 'Generated',
      render: (r) => <span className="font-data text-xs tabular-nums">{formatDateTime(r.generated_at)}</span>,
    },
    {
      // Lot F7-04 (audit Finance 2026-11-30) : chaque ligne se reconnaît sans
      // ouvrir le PDF — quel service, quel caissier, quel poste.
      id: 'shift',
      header: 'Shift',
      render: (r) => (
        <span className="font-data text-xs tabular-nums text-text-secondary" data-testid={`zreport-shift-${r.id}`}>
          {shiftSpan(r.shift_opened_at, r.shift_closed_at)}
        </span>
      ),
    },
    {
      id: 'cashier',
      header: 'Cashier',
      render: (r) => (
        <span className="text-xs text-text-primary" data-testid={`zreport-cashier-${r.id}`}>
          {r.opened_by_name ?? '—'}
          {r.closed_by_name !== null && r.closed_by_name !== r.opened_by_name && (
            <span className="block text-text-muted">closed by {r.closed_by_name}</span>
          )}
        </span>
      ),
    },
    {
      id: 'terminal',
      header: 'Terminal',
      render: (r) => (
        <span
          className="text-xs text-text-secondary"
          data-testid={`zreport-terminal-${r.id}`}
          {...(r.terminal_name === null ? { title: 'No terminal recorded, or not visible to your role.' } : {})}
        >
          {r.terminal_name ?? '—'}
        </span>
      ),
    },
    {
      // Lot F1 (audit Finance) : l'en-tête disait « Declared » sur la valeur
      // ATTENDUE par le système. En clôture de caisse, « déclaré » est ce que le
      // caissier a compté — la colonne d'à côté. Sur l'écran où l'on signe un
      // écart de façon irréversible, les deux se confondaient.
      id: 'expected_cash',
      header: 'Expected',
      align: 'right',
      render: (r) => <span className="font-data text-xs">{money(r.expected_cash)}</span>,
    },
    {
      id: 'counted_cash',
      header: 'Counted',
      align: 'right',
      render: (r) => <span className="font-data text-xs">{money(r.counted_cash)}</span>,
    },
    {
      id: 'variance_total',
      header: 'Variance',
      align: 'right',
      render: (r) => (
        <span className={`font-data text-xs font-semibold ${varianceTone(r.variance_total)}`}>
          {signedVariance(r.variance_total)}
        </span>
      ),
    },
    {
      id: 'status',
      header: 'Status',
      render: (r) => <StatusChip tone={statusTone(r.status)}>{zReportStatusLabel(r.status)}</StatusChip>,
    },
    {
      id: 'signed',
      header: 'Signed',
      render: (r) => (
        <span className="text-xs text-text-secondary">
          {r.signed_by_name ?? '—'}
          {r.signed_at !== null && (
            <span className="ml-2 font-data text-xs text-text-muted tabular-nums">
              {formatDateTime(r.signed_at)}
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        // Lot F8-05 : actions de LIGNE au gabarit de ligne (primitif `ghost`
        // `sm`), et non les chaînes du bandeau — trois boutons bordés par ligne
        // rivalisaient avec le bandeau. DESIGN.md § Boutons : les chaînes
        // `TOOLBAR_BTN_*` appartiennent au bandeau, et à lui seul.
        <div className="flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => { void handleViewPdf(r); }}
            disabled={pendingPdfId === r.id}
            data-testid={`view-pdf-${r.id}`}
            className="gap-1.5"
          >
            {pendingPdfId === r.id
              ? <Loader2 className={`${TOOLBAR_ICON} animate-pulse motion-reduce:animate-none`} aria-hidden />
              : <FileText className={TOOLBAR_ICON} aria-hidden />}
            PDF
          </Button>
          {r.status === 'draft' && canSign && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => { setSignOpen(r.id); }}
              data-testid={`sign-${r.id}`}
              className="gap-1.5"
            >
              <Signature className={TOOLBAR_ICON} aria-hidden />Sign
            </Button>
          )}
          {r.status !== 'voided' && canVoid && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => { setVoidOpen(r.id); }}
              data-testid={`void-${r.id}`}
              className="gap-1.5"
            >
              <XOctagon className={TOOLBAR_ICON} aria-hidden />Void
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-[13px]">
      {/* Lot F4-02 : fil dérivé du menu (« Finance › Tax & closing › Z-reports »). */}
      <NavBreadcrumb />
      <PageHeader
        title="Z-reports"
        subtitle="End-of-shift archives. Signing is irreversible — check the variance first. Retention: 7 years (Indonesia compliance)."
        actions={
          <>
            <DateRangePicker
              start={startDate}
              end={endDate}
              onStartChange={setStart}
              onEndChange={setEnd}
            />
            <button type="button" className={TOOLBAR_BTN_SECONDARY} data-testid="export-zreports" disabled>
              <FileDown className={TOOLBAR_ICON} aria-hidden />Export
            </button>
          </>
        }
      />

      <ListCounterStrip
        counters={counters}
        activeId={status}
        ariaLabel="Z-report status filters"
        data-testid="zreports-counters"
      />

      {truncated && (
        <p role="status" className="rounded-sm border border-border-subtle bg-surface-4 px-3 py-2 text-xs text-text-secondary" data-testid="zreports-truncated">
          Showing the {allRows.length.toLocaleString('id-ID')} most recent of {existing.toLocaleString('id-ID')} reports.
          The counters cover these only. Narrow the period to see older reports.
        </p>
      )}

      {error !== null && error !== undefined ? (
        <p className="text-sm text-danger" role="alert">
          {error.message === '' ? 'Failed to load Z-reports.' : error.message}
        </p>
      ) : (
        <DataTable<ZReportListRow>
          caption="Generation time, shift, cashier, terminal, expected and counted cash, variance, status and signature per Z-report"
          columns={columns}
          rows={rows}
          getRowKey={(r) => r.id}
          isLoading={isLoading}
          density="compact"
          emptyTitle="No Z-reports found"
          emptyDescription={
            status === 'all'
              ? 'Z-reports appear here once a shift is closed.'
              : `No report in the “${zReportStatusLabel(status)}” state for this period.`
          }
          data-testid="zreports-table"
          footer={
            <span className="font-data text-xs text-text-muted tabular-nums">
              {rows.length} of {existing}
              {status !== 'all' && ` · ${zReportStatusLabel(status)}`}
              {truncated && ` · ${String(allRows.length)} loaded`}
            </span>
          }
        />
      )}

      <SignZReportModal
        open={signOpen !== null}
        zreportId={signOpen}
        onOpenChange={(o) => { if (!o) setSignOpen(null); }}
      />
      <VoidZReportModal
        open={voidOpen !== null}
        zreportId={voidOpen}
        onOpenChange={(o) => { if (!o) setVoidOpen(null); }}
      />
    </div>
  );
}
