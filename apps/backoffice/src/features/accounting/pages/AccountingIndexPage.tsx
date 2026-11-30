// apps/backoffice/src/features/accounting/pages/AccountingIndexPage.tsx
//
// « Finance overview » — le hub du domaine Finance.
//
// Lot F5 (audit Finance du 2026-11-30). Le hub était un menu de cinq tuiles,
// dont deux sans valeur : aucune page ne répondait à « combien j'ai, combien
// on me doit, combien je dois, combien je gagne, ce que je déclare ». Il
// devient un tableau de bord rangé comme le menu à cinq colonnes (D1) :
// Money, Results, Tax & closing, Ledger.
//
// Trois règles tiennent la page :
//   1. UNE TUILE = UNE PAGE, MÊME CHIFFRE. La valeur sort du hook de la page
//      cible, avec les mêmes arguments (`FinanceOverviewValues.tsx`).
//   2. LE LIEN PORTE LE CONTEXTE. Une tuile de période ouvre sa page sur le
//      mois en cours (`?start=&end=`), une file de dépenses sur son statut
//      (`?status=`). On retrouve en cliquant le chiffre qu'on vient de lire.
//   3. UNE TUILE SANS DROIT DISPARAÎT, comme au menu : même règle
//      (`financeAccess.ts`), et la valeur n'est montée que sous une tuile
//      visible — aucune requête ne part vers une page refusée.
//
// Critique du 2026-08-26, toujours valable : interface en anglais, casse de
// phrase (les libellés reprennent ceux du menu), anneau de focus sur chaque
// tuile (WCAG 2.4.11).

import type { JSX } from 'react';
import { lazy, Suspense, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore.js';
import { PageHeader } from '@/components/PageHeader.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { TOOLBAR_BTN_SECONDARY } from '@/components/toolbarButton.js';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';
import { overviewPeriod } from '../utils/financeOverview.js';
import { visibleSections } from '../components/financeOverviewTiles.js';
const HistoricalImportPage = lazy(() => import('@/features/historical-import/HistoricalImportPage.js'));

export default function AccountingIndexPage(): JSX.Element {
  const [params] = useSearchParams();
  const hasPerm = useAuthStore((s) => s.hasPermission);
  const canImport = useAuthStore((s) => s.user?.role_code === 'SUPER_ADMIN'
    && s.hasPermission('accounting.je.create_manual'));
  const roleCode = useAuthStore((s) => s.user?.role_code);
  // Lu une fois par montage : la période ne change pas sous les yeux.
  const period = useMemo(() => overviewPeriod(), []);
  const sections = visibleSections(period, hasPerm, roleCode);

  if (params.get('import') === 'historical') {
    return <Suspense fallback={<p role="status">Loading historical import…</p>}><HistoricalImportPage /></Suspense>;
  }

  return (
    <div className="space-y-6">
      {/* Lot F4-02 : fil d'Ariane dérivé du menu (`nav.ts`), plus de chaîne recopiée. */}
      <NavBreadcrumb />

      <PageHeader
        title="Finance overview"
        subtitle="What you have, what you are owed, what you owe, what you earn and what you declare."
        // Lot F8-05 : l'import historique est une action de BANDEAU.
        actions={canImport
          ? <Link to="/backoffice/accounting?import=historical" className={TOOLBAR_BTN_SECONDARY}>Historical financial import</Link>
          : undefined}
      />

      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`overview-${section.id}`} className="space-y-3" data-testid={`overview-section-${section.id}`}>
          <h2 id={`overview-${section.id}`} className="font-data text-xs font-semibold uppercase tracking-widest text-text-secondary">
            {section.title}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {section.tiles.map((tile) => {
              const Icon = tile.icon;
              const Value = tile.Value;
              return (
                <Link
                  key={tile.id}
                  to={tile.to}
                  className={`min-w-0 rounded-md border border-border-subtle bg-bg-elevated p-5 hover:border-border-strong transition-colors ${FOCUS_RING}`}
                  data-testid={`overview-tile-${tile.id}`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className="h-5 w-5 text-text-secondary" aria-hidden />
                    <h3 className="text-lg font-medium tracking-tight text-text-primary">{tile.label}</h3>
                  </div>
                  <p className="mt-1 text-xs text-text-muted">{tile.caption}</p>
                  <div className="mt-2"><Value period={period} /></div>
                </Link>
              );
            })}
          </div>
        </section>
      ))}

      {sections.length === 0 && (
        <p className="text-sm text-text-secondary">
          You don&apos;t have permission to view any finance area.
        </p>
      )}
    </div>
  );
}
