// apps/backoffice/src/features/accounting/pages/TrialBalancePage.tsx
// Session 26b / Wave 4 — Trial Balance page.
//
// Lot F6-01 (audit Finance 2026-11-30) — la RPC livrait déjà le solde
// d'ouverture de chaque compte ; la page ne l'affichait pas, et la colonne
// « Balance » mêlait cumul (bilan) et net de période (résultat) sans le dire.
// La balance se lit désormais Opening · Debit · Credit · Closing, regroupée par
// classe avec un sous-total, et l'assertion « Balanced » est en clair dans
// l'en-tête. Calcul et convention de signe : `utils/trialBalanceRows.ts`.

import { Fragment, type JSX } from 'react';
import { Link } from 'react-router-dom';
import { Input } from '@breakery/ui';
import { SectionLabel } from '@/components/SectionLabel.js';
import type { GlossaryKey } from '@/features/accounting/utils/glossary.js';
import { GlossaryTerm } from '@/features/accounting/components/GlossaryTerm.js';
import { formatCurrency, monthStartIsoDate, todayIsoDate } from '@breakery/utils';
import { Download } from 'lucide-react';
import {
  useTrialBalance, type TrialBalancePayload,
} from '@/features/accounting/hooks/useTrialBalance.js';
import { groupTrialBalance, type TrialBalanceRow } from '@/features/accounting/utils/trialBalanceRows.js';
import { downloadTrialBalanceCsv } from '@/features/accounting/components/exportTrialBalanceCsv.js';
import { buildDrilldownUrl } from '@/features/reports/utils/buildDrilldownUrl.js';
import { PageHeader } from '@/components/PageHeader.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { errorDetailText } from '@/components/errorDetailText.js';
import { TOOLBAR_BTN_SECONDARY, TOOLBAR_ICON } from '@/components/toolbarButton.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';
import { useListParams } from '@/hooks/useListParams.js';

const fmt = formatCurrency;
const NUM = 'whitespace-nowrap px-3 py-2 text-right font-data tabular-nums';

const TB_HEAD: readonly { label: string; right: boolean; glossary?: GlossaryKey }[] = [
  { label: 'Code',    right: false },
  { label: 'Name',    right: false },
  { label: 'Opening', right: true, glossary: 'opening_balance' },
  { label: 'Debit',   right: true, glossary: 'debit' },
  { label: 'Credit',  right: true, glossary: 'credit' },
  { label: 'Closing', right: true, glossary: 'closing_balance' },
];

/** Assertion d'équilibre, en clair, pour l'en-tête de page. */
function BalancedAssertion({ data }: { data: TrialBalancePayload }): JSX.Element {
  return (
    <p className="mt-1 text-sm" data-testid="tb-balanced-badge">
      {data.balanced ? (
        // Le GLYPHE est du bruit au lecteur d'écran : le MOT porte le fait.
        <span className="font-semibold text-success"><span aria-hidden>✓ </span>Balanced</span>
      ) : (
        <span className="font-semibold text-red">
          <span aria-hidden>✗ </span>Unbalanced — off by{' '}
          <span className="font-data tabular-nums">{fmt(Math.abs(data.delta))}</span>
        </span>
      )}
      <span className="text-text-secondary">
        {' — '}debits of the period{' '}
        <span className="font-data tabular-nums">{fmt(data.total_debit)}</span>
        {data.balanced ? ' equal ' : ' differ from '}credits{' '}
        <span className="font-data tabular-nums">{fmt(data.total_credit)}</span>.
      </span>
    </p>
  );
}

export default function TrialBalancePage(): JSX.Element {
  // Défaut MUTUALISÉ (`@breakery/utils`) : le calcul local passait par
  // `toISOString()`, donc par l'UTC, et rendait la veille entre minuit et 08 h
  // WITA. Le hub comptable précharge la balance avec ces mêmes helpers pour que
  // les deux clés de requête coïncident.
  //
  // Lot F4-03 — la période vit dans l'URL (`?start=&end=`, mêmes clés que le
  // journal et le grand livre) : Retour depuis un grand livre la conserve.
  const [params, patchParams] = useListParams();
  const startDate = params.get('start') ?? monthStartIsoDate();
  const endDate   = params.get('end') ?? todayIsoDate();
  const setStartDate = (v: string) => { patchParams({ start: v, end: endDate }); };
  const setEndDate   = (v: string) => { patchParams({ start: startDate, end: v }); };
  const tb = useTrialBalance(startDate, endDate);

  // Branche d'échec explicite : sans elle, un refus se lisait « période vide ».
  const tbError = tb.isError ? tb.error : null;
  const groups = tb.data ? groupTrialBalance(tb.data.lines) : [];

  const renderRow = (r: TrialBalanceRow): JSX.Element => {
    const { line } = r;
    // Le lien est porté par le CODE (l'identifiant) ; la période voyage avec.
    // `href` null (account_id vide) → code en clair plutôt qu'un lien mort.
    const href = buildDrilldownUrl('account', line.account_id, { start: startDate, end: endDate });
    return (
      <tr key={line.account_id} data-testid={`tb-row-${line.code}`} className="border-t border-border-subtle">
        <td className="px-3 py-2 font-mono text-xs">
          {href === null ? line.code : (
            <Link
              to={href}
              className={`text-gold hover:underline ${FOCUS_RING}`}
              aria-label={`Open the general ledger for ${line.code} ${line.name}`}
              data-testid={`tb-drilldown-${line.code}`}
            >
              {line.code}
            </Link>
          )}
        </td>
        <td className="px-3 py-2">
          {line.name}
          {r.includesYearClose && (
            <span className="block text-xs text-text-secondary" data-testid={`tb-year-close-${line.code}`}>
              {line.account_class <= 3
                ? 'Closing includes the year-end closing entry, which the debit and credit columns leave out.'
                : 'This period spans a year-end close: the closing would mix two fiscal years. View each year separately.'}
            </span>
          )}
        </td>
        <td className={NUM} data-testid={`tb-opening-${line.code}`}>{fmt(r.opening)}</td>
        <td className={NUM} data-testid={`tb-debit-${line.code}`}>{fmt(r.debit)}</td>
        <td className={NUM} data-testid={`tb-credit-${line.code}`}>{fmt(r.credit)}</td>
        <td className={`${NUM} ${r.closing !== null && r.closing < 0 ? 'text-red' : ''}`} data-testid={`tb-closing-${line.code}`}>
          {r.closing === null ? '—' : fmt(r.closing)}
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      {/* Lot F4-02 : fil d'Ariane dérivé du menu (`nav.ts`), plus de chaîne recopiée. */}
      <NavBreadcrumb />

      <PageHeader
        title="Trial balance"
        subtitle={tb.data ? (
          <>
            <p>
              Each account from what it held at the start of the period to what it holds at the
              end. Balances read on the account&rsquo;s normal side; a negative balance means the
              account has crossed to the other side.
            </p>
            {/* Revue F6 (M1) — la règle de lecture, en clair. */}
            <p className="mt-1" data-testid="tb-closing-rule">
              Closing = Opening + Debit − Credit for debit-normal accounts, and Opening + Credit − Debit
              for credit-normal ones.
            </p>
            <BalancedAssertion data={tb.data} />
          </>
        ) : 'Checks that the debits and the credits of the period add up to the same total, across active accounts'}
        // Bandeau de page = `TOOLBAR_BTN_*` (32 px) — DESIGN.md § Components.
        // Un export n'est pas une création : il reste secondaire.
        actions={tb.data ? (
          <button
            type="button"
            className={TOOLBAR_BTN_SECONDARY}
            onClick={() => downloadTrialBalanceCsv(tb.data)}
            data-testid="tb-csv-export"
          >
            <Download className={TOOLBAR_ICON} aria-hidden />
            Export CSV
          </button>
        ) : undefined}
      />

      <div className="flex flex-wrap items-end gap-3">
        <label className="font-data font-semibold flex flex-col text-xs uppercase tracking-widest text-text-secondary">
          From
          <Input
            type="date" lang="id-ID" value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 h-9"
            data-testid="tb-filter-start"
          />
        </label>
        <label className="font-data font-semibold flex flex-col text-xs uppercase tracking-widest text-text-secondary">
          To
          <Input
            type="date" lang="id-ID" value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 h-9"
            data-testid="tb-filter-end"
          />
        </label>
      </div>

      {tbError !== null && (
        <QueryErrorBanner
          detail={errorDetailText(tbError)}
          onRetry={() => { void tb.refetch(); }}
          data-testid="tb-error"
        >
          The trial balance could not be loaded — this period may well hold
          activity this request never reached.
        </QueryErrorBanner>
      )}

      {tb.isLoading && <p className="text-sm text-text-secondary">Loading…</p>}

      {tb.data && tb.data.lines.length > 0 && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated overflow-x-auto">
          <table className="w-full text-sm" data-testid="tb-table">
            <caption className="sr-only">
              Opening balance, period debit, period credit and closing balance per account, grouped by account class
            </caption>
            {/* Canon des tableaux (patron `WalletLedgerTable`) : papier inerte
                et libellés en label mono capitales. */}
            <thead>
              <tr className="border-b border-border-subtle bg-surface-inert text-left">
                {TB_HEAD.map((h) => (
                  <th key={h.label} scope="col" className={`px-3 py-2.5 font-data ${h.right ? 'text-right' : ''}`}>
                    {h.glossary === undefined
                      ? <SectionLabel as="span" size="xs">{h.label}</SectionLabel>
                      : (
                        <GlossaryTerm term={h.glossary}>
                          <SectionLabel as="span" size="xs">{h.label}</SectionLabel>
                        </GlossaryTerm>
                      )}
                  </th>
                ))}
              </tr>
            </thead>
            {/* Un `<tbody>` par classe : la classe titre le groupe, son
                sous-total le ferme. Le sous-total est exprimé dans le sens
                normal de la classe (un compte « contre » s'y soustrait). */}
            {groups.map((g) => (
              <Fragment key={g.accountClass}>
                <tbody data-testid={`tb-class-${g.accountClass}`}>
                  <tr className="border-t border-border-subtle bg-surface-4">
                    <th scope="rowgroup" colSpan={6} className="px-3 py-2 text-left">
                      <SectionLabel as="span" size="xs">{g.label}</SectionLabel>
                    </th>
                  </tr>
                  {g.rows.map(renderRow)}
                  <tr className="border-t border-border-subtle font-semibold" data-testid={`tb-subtotal-${g.accountClass}`}>
                    <th scope="row" colSpan={2} className="px-3 py-2 text-right font-semibold">
                      Total {g.label.toLowerCase()}
                    </th>
                    <td className={NUM}>{fmt(g.opening)}</td>
                    <td className={NUM}>{fmt(g.debit)}</td>
                    <td className={NUM}>{fmt(g.credit)}</td>
                    <td className={NUM}>{g.closing === null ? '—' : fmt(g.closing)}</td>
                  </tr>
                </tbody>
              </Fragment>
            ))}
            {/* Le total est un PIED de tableau : seules les colonnes de période
                s'additionnent toutes classes confondues (soldes de sens opposés). */}
            <tfoot>
              <tr className="border-t-2 border-border-strong font-semibold">
                <th scope="row" colSpan={3} className="px-3 py-2 text-right font-semibold">Total</th>
                <td className={NUM}>{fmt(tb.data.total_debit)}</td>
                <td className={NUM}>{fmt(tb.data.total_credit)}</td>
                <td className="px-3 py-2"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* L'état vide n'est vrai que si le serveur a répondu. */}
      {!tb.isLoading && tbError === null && tb.data?.lines.length === 0 && (
        <p className="text-sm text-text-secondary">No activity in this period.</p>
      )}
    </div>
  );
}
