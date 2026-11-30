// apps/backoffice/src/features/accounting/pages/SettingsAccountingPage.tsx
// Session 26b / Wave 5 — Settings page exposant la gestion des périodes fiscales.
// Route /settings/accounting (style /settings/security S19).

import { useState, type JSX } from 'react';
import { Button } from '@/components/BackofficeUi.js';
import { formatDateTimeShortWita } from '@breakery/utils';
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

function statusBadgeClass(status: string): string {
  if (status === 'locked') return 'bg-red-soft text-red';
  if (status === 'closed') return 'bg-warning-soft text-warning';
  return 'bg-success-soft text-success';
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
      {/* Critique 2026-08-31 — comptabilité et inventaire étaient les seuls
          domaines sans fil d'Ariane. Motif recopié d'OrdersListPage, en ligne :
          en extraire un composant partagé serait une décision d'architecture. */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-text-muted">
        <span>Admin</span>
        <ChevronRight className="h-3 w-3 text-text-inert" aria-hidden />
        <span className="text-text-secondary">Period close</span>
      </nav>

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

      {periods.isLoading && <p className="text-sm text-text-secondary">Loading…</p>}

      {rows.length > 0 && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated overflow-x-auto">
          <table className="w-full text-sm" data-testid="fp-table">
            <caption className="sr-only">Period, status, closing date and locking date per fiscal period</caption>
            <thead>
              <tr className="text-left text-xs uppercase tracking-widest text-text-secondary">
                <th scope="col" className="px-3 py-2">Period</th>
                <th scope="col" className="px-3 py-2">Status</th>
                <th scope="col" className="px-3 py-2">Closed at</th>
                <th scope="col" className="px-3 py-2">Locked at</th>
                <th scope="col" className="px-3 py-2 text-right">Action</th>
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
                    <span
                      className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold ${statusBadgeClass(row.status)}`}
                    >
                      {fiscalPeriodStatusLabel(row.status)}
                    </span>
                  </td>
                  {/* Le cran « ligne de table » du récapitulatif de dates.ts —
                      l'ISO à microsecondes reste dans l'audit-log, pas ici. */}
                  <td className="px-3 py-2 text-xs text-text-secondary">
                    {row.closed_at === null ? '—' : formatDateTimeShortWita(row.closed_at)}
                  </td>
                  <td className="px-3 py-2 text-xs text-text-secondary">
                    {row.locked_at === null ? '—' : formatDateTimeShortWita(row.locked_at)}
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
