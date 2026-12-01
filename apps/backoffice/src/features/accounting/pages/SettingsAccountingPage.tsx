// apps/backoffice/src/features/accounting/pages/SettingsAccountingPage.tsx
// Session 26b / Wave 5 — Settings page exposant la gestion des périodes fiscales.
// Route /backoffice/finance/period-close depuis le lot F4 (ex /settings/accounting, qui redirige).

import { useState, type JSX } from 'react';
import { Button } from '@/components/BackofficeUi.js';
import { formatDateTimeShortWita, formatNumber } from '@breakery/utils';
import { SectionLabel } from '@/components/SectionLabel.js';
import { StatusChip, type StatusTone } from '@/components/StatusChip.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { errorDetailText } from '@/components/errorDetailText.js';
import { Lock, ChevronRight, CalendarCheck } from 'lucide-react';
import { useFiscalPeriods, type FiscalPeriodRow } from '../hooks/useFiscalPeriods.js';
import { fiscalPeriodLabel } from '../utils/fiscalPeriodLabel.js';
import { fiscalPeriodStatusLabel } from '../utils/financeLabels.js';
import { FiscalPeriodModal } from '../components/FiscalPeriodModal.js';
import { AnnualCloseModal } from '../components/AnnualCloseModal.js';
import { ReopenFiscalPeriodModal } from '../components/ReopenFiscalPeriodModal.js';
import { useAuthStore } from '@/stores/authStore.js';
import { PageHeader } from '@/components/PageHeader.js';
import {
  TOOLBAR_BTN_PRIMARY,
  TOOLBAR_BTN_SECONDARY,
  TOOLBAR_ICON,
} from '@/components/toolbarButton.js';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';

// Lot F8-03 (audit Finance 2026-11-30) : « locked » était ROUGE et « closed »
// AMBRE, deux couleurs d'alerte pour deux fins NORMALES de la vie d'une
// période. Elles sont neutres ; le verrou se distingue par son libellé et son
// icône. Seule la période ouverte, celle où l'on écrit encore, porte un ton.
function statusTone(status: string): StatusTone {
  if (status === 'locked' || status === 'closed') return 'neutral';
  return 'success';
}

// Lot F8-06 : en-tête au canon des tables Finance (papier inerte, label mono).
// ADR-052, décision 5 : chaque fin de période dit QUAND et PAR QUI ; le
// verrouillage dit aussi POURQUOI.
const FP_HEAD: readonly { label: string; right: boolean }[] = [
  { label: 'Period',      right: false },
  { label: 'Status',      right: false },
  { label: 'Closed',      right: false },
  { label: 'Locked',      right: false },
  { label: 'Lock reason', right: false },
  { label: 'Action',      right: true  },
];

/**
 * Date et auteur d'une fin de période. Sans date, un tiret seul ; avec une
 * date mais un auteur illisible (profil supprimé, embed vide), « by — » :
 * on ne prête jamais un geste à quelqu'un.
 */
function StampCell({ at, by, testId }: { at: string | null; by: string | null | undefined; testId: string }): JSX.Element {
  return (
    <td className="whitespace-nowrap px-3 py-2 text-xs text-text-secondary">
      {at === null ? '—' : (
        <>
          <span className="block font-data tabular-nums">{formatDateTimeShortWita(at)}</span>
          <span className="block text-text-muted" data-testid={testId}>by {by ?? '—'}</span>
        </>
      )}
    </td>
  );
}

export default function SettingsAccountingPage(): JSX.Element {
  const periods = useFiscalPeriods();
  const canClose = useAuthStore((s) => s.hasPermission('accounting.period.close'));
  const canCloseYear = useAuthStore((s) => s.hasPermission('accounting.year.close'));
  const [showAnnual, setShowAnnual]     = useState(false);
  const [pickedPeriod, setPickedPeriod] = useState<FiscalPeriodRow | null>(null);
  const [showAll, setShowAll]           = useState(false);
  // La réouverture est réservée au propriétaire : le serveur le vérifie
  // (famille `reopen_fiscal_period`), l'écran ne montre le geste qu'à lui.
  const isOwner = useAuthStore((s) => s.user?.role_code === 'SUPER_ADMIN');
  const [reopenPeriod, setReopenPeriod] = useState<FiscalPeriodRow | null>(null);

  function openModalFor(p: FiscalPeriodRow | null) {
    setPickedPeriod(p);
    setShowAll(true);
  }

  const rows = periods.data ?? [];

  return (
    <div className="space-y-6">
      {/* Lot F4-02 : fil d'Ariane dérivé du menu (`nav.ts`), plus de chaîne recopiée. */}
      <NavBreadcrumb />

      <PageHeader
        // Lot F3 : titre = libellé du menu (« Period close »), comme le hub des réglages.
        title="Period close"
        // `italic` retiré : l'italique n'est pas un rôle typographique de ce
        // thème (DESIGN.md § Typographie).
        subtitle="Manage fiscal periods (close, reopen, or lock for backdating prevention)"
        // Bandeau de page = `TOOLBAR_BTN_*` (32 px) et non le primitif partagé
        // (56 px) — DESIGN.md § Components. Un SEUL aplat encre : la clôture de
        // période, geste courant ; la clôture annuelle, rare, reste secondaire.
        actions={
          <>
            {canClose && (
              <button
                type="button"
                className={TOOLBAR_BTN_PRIMARY}
                onClick={() => openModalFor(null)}
                data-testid="fp-new-btn"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden />
                Close a period
              </button>
            )}
            {canCloseYear && (
              <button
                type="button"
                className={TOOLBAR_BTN_SECONDARY}
                onClick={() => setShowAnnual(true)}
                data-testid="ac-open-btn"
              >
                <CalendarCheck className={TOOLBAR_ICON} aria-hidden />
                Annual close
              </button>
            )}
          </>
        }
      />

      {/* Lot F4-06 / décision D4 (Mamat, 2026-11-30) : la page se LIT avec
          `accounting.read` ; les gestes restent gardés (clore/verrouiller :
          `accounting.period.close`, clôture annuelle : `accounting.year.close`,
          réouverture : propriétaire). Un lecteur sait pourquoi il ne voit pas
          de bouton, au lieu de chercher une action absente. */}
      {!canClose && (
        <p className="text-xs text-text-muted" data-testid="fp-readonly-note">
          Read-only. Your role can see the periods but cannot close or lock them. Ask an
          administrator if you need to.
        </p>
      )}

      {periods.isLoading && <p className="text-sm text-text-secondary">Loading…</p>}

      {/* Lot F8-04 : un échec n'est ni un tableau vide ni une page muette —
          la page ne rendait AUCUNE branche d'erreur. */}
      {periods.isError && (
        <QueryErrorBanner
          detail={errorDetailText(periods.error)}
          onRetry={() => { void periods.refetch(); }}
          data-testid="fp-error"
        >
          Fiscal periods could not be loaded — which periods are open, closed or
          locked is unknown.
        </QueryErrorBanner>
      )}

      {!periods.isLoading && !periods.isError && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated">
          {rows.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-text-secondary" data-testid="fp-empty">
              No fiscal period yet.
            </p>
          ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="fp-table">
            <caption className="sr-only">Period, status, who closed and locked it and when, and the reason for locking, per fiscal period</caption>
            <thead>
              <tr className="border-b border-border-subtle bg-surface-inert text-left">
                {FP_HEAD.map((h) => (
                  <th key={h.label} scope="col" className={`px-3 py-2.5 font-data ${h.right ? 'text-right' : ''}`}>
                    <SectionLabel as="span" size="xs">{h.label}</SectionLabel>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  data-testid={`fp-row-${row.period_start}`}
                  className="border-t border-border-subtle"
                >
                  {/* Un mois se nomme (« December 2027 ») — les bornes ISO
                      parlaient le dialecte de la base à l'endroit le plus
                      irréversible de l'app (critique design 2026-08-26). */}
                  <td className="px-3 py-2">
                    {fiscalPeriodLabel(row.period_start, row.period_end)}
                  </td>
                  <td className="px-3 py-2">
                    <StatusChip tone={statusTone(row.status)} className="gap-1" data-testid={`fp-status-${row.period_start}`}>
                      {row.status === 'locked' && <Lock className="h-3 w-3" aria-hidden />}
                      {fiscalPeriodStatusLabel(row.status)}
                    </StatusChip>
                  </td>
                  {/* Le cran « ligne de table » du récapitulatif de dates.ts —
                      l'ISO à microsecondes reste dans l'audit-log, pas ici. */}
                  <StampCell at={row.closed_at} by={row.closed_by_name} testId={`fp-closed-by-${row.period_start}`} />
                  <StampCell at={row.locked_at} by={row.locked_by_name} testId={`fp-locked-by-${row.period_start}`} />
                  {/* Un verrouillage antérieur à l'ADR-052 n'a pas de motif. */}
                  <td className="max-w-xs break-words px-3 py-2 text-xs text-text-secondary" data-testid={`fp-lock-reason-${row.period_start}`}>
                    {row.lock_reason == null || row.lock_reason === '' ? '—' : row.lock_reason}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {isOwner && row.status === 'closed' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setReopenPeriod(row)}
                        data-testid={`fp-reopen-${row.period_start}`}
                      >
                        Reopen
                      </Button>
                    )}
                    {canClose && row.status !== 'locked' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openModalFor(row)}
                        data-testid={`fp-action-${row.period_start}`}
                        className="inline-flex items-center gap-1"
                      >
                        {row.status === 'open' ? 'Close' : 'Lock'}
                        <ChevronRight className="h-3 w-3" aria-hidden />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          )}
          {/* Lot F8-06 : pied toujours rendu, décompte compris. */}
          <div className="border-t border-border-subtle px-3 py-2">
            <span className="font-data text-xs tabular-nums text-text-muted" data-testid="fp-count">
              {formatNumber(rows.length)} {rows.length === 1 ? 'period' : 'periods'}
            </span>
          </div>
        </div>
      )}

      {showAll && (
        <FiscalPeriodModal
          onClose={() => setShowAll(false)}
          initialPeriodId={pickedPeriod?.id}
          // Lot F1 (audit Finance) : « Lock » sur une période close ouvrait le
          // modal en mode « Close », qui répondait ensuite « Tick lock ».
          initialLock={pickedPeriod?.status === 'closed'}
        />
      )}

      {reopenPeriod !== null && (
        <ReopenFiscalPeriodModal
          period={reopenPeriod}
          onClose={() => setReopenPeriod(null)}
        />
      )}

      {showAnnual && <AnnualCloseModal onClose={() => setShowAnnual(false)} />}
    </div>
  );
}
