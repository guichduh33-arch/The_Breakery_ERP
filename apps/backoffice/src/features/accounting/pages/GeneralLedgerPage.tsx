// apps/backoffice/src/features/accounting/pages/GeneralLedgerPage.tsx
// Session 26b / Wave 3 — General Ledger drilldown page.
// Account selector + date range picker + lines table (running_balance computed
// client-side from opening_balance) + Load more button.

import { useMemo, type JSX } from 'react';
import { useListParams } from '@/hooks/useListParams.js';
import { Input } from '@breakery/ui';
import { Button } from '@/components/BackofficeUi.js';
import { SectionLabel } from '@/components/SectionLabel.js';
import { formatCurrency, formatDateMediumWita, monthStartIsoDate, todayIsoDate } from '@breakery/utils';
import { useChartOfAccounts } from '@/features/accounting/hooks/useChartOfAccounts.js';
import {
  useGeneralLedger,
  type GLLineRaw,
} from '@/features/accounting/hooks/useGeneralLedger.js';
import { resolveJeSourceEntity } from '@/features/accounting/utils/resolveJeSourceEntity.js';
import { DrilldownLink } from '@/features/reports/components/DrilldownLink.js';
import { canOpenDrilldown } from '@/features/reports/utils/drilldownPermission.js';
import { JournalEntryLink } from '@/features/accounting/components/JournalEntryLink.js';
import { ResolvedDescription } from '@/features/accounting/components/ResolvedDescription.js';
import { useEntityNames } from '@/features/accounting/hooks/useEntityNames.js';
import { collectUuids } from '@/features/accounting/utils/journalDescription.js';
import { formatAccountLabel, journalSourceLabel } from '@/features/accounting/utils/financeLabels.js';
import type { GlossaryKey } from '@/features/accounting/utils/glossary.js';
import { GlossaryTerm } from '@/features/accounting/components/GlossaryTerm.js';
import { PageHeader } from '@/components/PageHeader.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { useAuthStore } from '@/stores/authStore.js';
import { errorDetailText } from '@/components/errorDetailText.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';
import { TOOLBAR_BTN_SECONDARY, TOOLBAR_ICON } from '@/components/toolbarButton.js';
import { Download } from 'lucide-react';
import { downloadGeneralLedgerCsv } from '@/features/accounting/components/exportLedgerCsv.js';
import { ledgerClosingBalance, ledgerSignNote } from '@/features/accounting/utils/ledgerSign.js';

const fmt = formatCurrency;
// Défaut MUTUALISÉ (`@breakery/utils`) — même helper que le journal, la balance,
// les coffres et le hub. Le calcul local qu'il remplace passait par
// `toISOString()`, donc par l'UTC : entre minuit et 08 h WITA, la période
// s'ouvrait la veille, et le premier du mois métier tombait au mois précédent.

const GL_HEAD: readonly { label: string; right: boolean; glossary?: GlossaryKey }[] = [
  { label: 'Date',            right: false },
  { label: 'Entry #',         right: false },
  { label: 'Description',     right: false },
  { label: 'Source',          right: false },
  { label: 'Debit',           right: true, glossary: 'debit' },
  { label: 'Credit',          right: true, glossary: 'credit' },
  { label: 'Running balance', right: true  },
];

interface AccumulatedLine extends GLLineRaw {
  running_balance: number;
}

export default function GeneralLedgerPage(): JSX.Element {
  const accounts = useChartOfAccounts();
  // ADR-039 : les comptes de stock (114x) suivent la permission de vue du stock.
  const owner = useAuthStore((state) => state.hasPermission('reports.inventory.read'));
  const hasPermission = useAuthStore((state) => state.hasPermission);
  // Lot F4-03 (audit Finance 2026-11-30) — l'URL EST l'état : le grand livre
  // lisait `?account_id=&start=&end=` à l'ouverture mais ne réécrivait jamais
  // rien, si bien qu'un compte choisi à la main se perdait au retour arrière et
  // ne se partageait pas. Il lit et écrit désormais `?account=&start=&end=` —
  // `account`, le MÊME nom que le journal. L'ancien `account_id` (liens et
  // favoris d'avant) reste lu, et disparaît de l'URL au premier choix.
  const [params, patchParams] = useListParams();
  const accountId = params.get('account') ?? params.get('account_id') ?? '';
  const startDate = params.get('start') ?? monthStartIsoDate();
  const endDate   = params.get('end')   ?? todayIsoDate();
  const setAccountId = (v: string) => { patchParams({ account: v, account_id: null }); };
  const setStartDate = (v: string) => { patchParams({ start: v, end: endDate }); };
  const setEndDate   = (v: string) => { patchParams({ start: startDate, end: v }); };

  // `useInfiniteQuery` : plus d'accumulateur maison. Changer de compte ou de
  // période change la clé de requête, donc réinitialise les pages — l'effet de
  // remise à zéro et celui qui poussait chaque page (avec un `setState` posé
  // dans l'updater d'un autre, que StrictMode pouvait rejouer) n'ont plus
  // d'objet.
  const restrictedAccount = !owner && accounts.data?.some((account) => account.id === accountId && account.code.startsWith('114'));
  const gl = useGeneralLedger({ accountId: restrictedAccount || (!owner && !accounts.data) ? null : accountId || null, startDate, endDate });

  // Période et solde d'ouverture sont calculés sur la période entière côté RPC :
  // identiques sur toutes les pages, on les lit sur la première.
  const firstPage = gl.data?.pages[0] ?? null;
  const openingBalance = firstPage?.opening_balance ?? 0;

  const account = useMemo(
    () => (accounts.data ?? []).find((a) => a.id === accountId) ?? null,
    [accounts.data, accountId],
  );

  const lines = useMemo<GLLineRaw[]>(
    () => (gl.data?.pages ?? []).flatMap((p) => p.lines),
    [gl.data],
  );

  // Lot F2 (audit Finance) — les descriptions du grand livre gardaient leurs
  // UUID (« session 4d11cb01-… ») là où le journal les humanise. Même
  // résolution, un seul aller-retour pour toute la page.
  const uuids = useMemo(
    () => collectUuids(lines.flatMap((l) => [l.description, l.line_description ?? null])),
    [lines],
  );
  const names = useEntityNames(uuids);

  const accumulated = useMemo<AccumulatedLine[]>(() => {
    if (!account) return [];
    const out: AccumulatedLine[] = [];
    let running = openingBalance;
    for (const line of lines) {
      const delta =
        account.balance_type === 'debit'
          ? (Number(line.debit) - Number(line.credit))
          : (Number(line.credit) - Number(line.debit));
      running += delta;
      out.push({ ...line, running_balance: running });
    }
    return out;
  }, [lines, openingBalance, account]);

  // Aucune branche d'échec n'existait : un compte choisi et une requête refusée
  // laissaient la page sur ses trois filtres, sans table ni un mot. Même remède
  // que le journal et la balance — le bandeau dit ce qui manque, et « Try
  // again » évite de perdre le compte et la période déjà saisis.
  const glError = gl.isError ? gl.error : null;

  // Lot F6-06 — clôture et sens du solde, lus sur le compte RENDU par la RPC
  // (il porte `balance_type` même quand le compte est inactif).
  const glAccount = firstPage?.account ?? null;
  const closingBalance = firstPage !== null && glAccount !== null
    ? ledgerClosingBalance(openingBalance, firstPage.total_debit, firstPage.total_credit, glAccount.balance_type)
    : null;

  // Lot F6-06 — un compte INACTIF ouvert depuis l'URL (balance, P&L, lien
  // partagé) disparaissait du sélecteur, qui affichait « select an account »
  // au-dessus de son grand livre. Il y figure désormais, marqué inactif.
  const selectable = (accounts.data ?? [])
    .filter((a) => a.is_postable && a.is_active && (owner || !a.code.startsWith('114')));
  const urlAccountHidden = account !== null && !selectable.some((a) => a.id === account.id)
    && (owner || !account.code.startsWith('114'));

  return (
    <div className="space-y-6">
      {/* Lot F4-02 : fil d'Ariane dérivé du menu (`nav.ts`), plus de chaîne recopiée. */}
      <NavBreadcrumb />

      <PageHeader
        title="General ledger"
        subtitle="Drilldown by account with running balance"
        // Lot F6-06 — export de ce que l'écran a chargé ; le nom de fichier
        // le dit quand d'autres pages restent à charger.
        actions={firstPage !== null && glAccount !== null ? (
          <button
            type="button"
            className={TOOLBAR_BTN_SECONDARY}
            onClick={() => downloadGeneralLedgerCsv(accumulated, glAccount.code, {
              start: startDate, end: endDate, opening: openingBalance, closing: closingBalance ?? openingBalance,
            }, gl.hasNextPage)}
            data-testid="gl-csv-export"
          >
            <Download className={TOOLBAR_ICON} aria-hidden />
            Export CSV
          </button>
        ) : undefined}
      />

      <div className="flex flex-wrap items-end gap-3">
        <label className="font-data font-semibold flex flex-col text-xs uppercase tracking-widest text-text-secondary">
          Account
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className={`mt-1 h-9 rounded-md border border-border-strong bg-bg-elevated px-3 py-2 text-sm min-w-72 ${FOCUS_RING}`}
            data-testid="gl-account-select"
          >
            <option value="">— select an account —</option>
            {selectable.map((a) => (
              <option key={a.id} value={a.id}>
                {formatAccountLabel(a.code, a.name)}
              </option>
            ))}
            {urlAccountHidden && (
              <option value={account.id} data-testid="gl-account-inactive">
                {formatAccountLabel(account.code, account.name)} (inactive)
              </option>
            )}
          </select>
        </label>
        <label className="font-data font-semibold flex flex-col text-xs uppercase tracking-widest text-text-secondary">
          From
          <Input
            type="date" lang="id-ID"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="mt-1 h-9"
            data-testid="gl-filter-start"
          />
        </label>
        <label className="font-data font-semibold flex flex-col text-xs uppercase tracking-widest text-text-secondary">
          To
          <Input
            type="date" lang="id-ID"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="mt-1 h-9"
            data-testid="gl-filter-end"
          />
        </label>
      </div>

      {accountId === '' && (
        <p className="text-sm text-text-secondary">Pick an account to see its ledger.</p>
      )}

      {glError !== null && (
        <QueryErrorBanner
          detail={errorDetailText(glError)}
          onRetry={() => { void gl.refetch(); }}
          data-testid="gl-error"
        >
          This account&apos;s ledger could not be loaded — the period may well
          hold entries this request never reached.
        </QueryErrorBanner>
      )}

      {accountId !== '' && gl.isLoading && (
        <p className="text-sm text-text-secondary">Loading ledger…</p>
      )}

      {accountId !== '' && firstPage !== null && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated">
          <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="gl-table">
            <caption className="sr-only">Date, entry number, description, source, debit, credit and running balance for the selected account</caption>
            {/* Canon des tableaux (patron `WalletLedgerTable`) : papier inerte
                et libellés en label mono capitales. */}
            <thead>
              <tr className="border-b border-border-subtle bg-surface-inert text-left">
                {GL_HEAD.map((h) => (
                  <th
                    key={h.label}
                    scope="col"
                    className={`px-3 py-2.5 font-data ${h.right ? 'text-right' : ''}`}
                  >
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
            <tbody>
              {/* Le solde d'ouverture OUVRE le corps, il ne le clôt pas : il
                  reste donc en `tbody` et non en `tfoot`. Mais c'est bien un
                  en-tête de ligne, pas une donnée — `<th scope="row">`. */}
              <tr className="border-t border-border-subtle bg-bg-overlay font-semibold">
                {/* `font-semibold` REDIT le poids de la ligne : le style UA
                    d'un `<th>` est `bold` (700) et l'emporte sur le 600 hérité
                    du `<tr>` — la ligne serait sortie plus grasse qu'avant. */}
                <th scope="row" colSpan={6} className="px-3 py-2 text-right font-semibold"><GlossaryTerm term="opening_balance" /></th>
                <td className="whitespace-nowrap px-3 py-2 text-right font-data tabular-nums">{fmt(openingBalance)}</td>
              </tr>
              {accumulated.map((line, idx) => {
                const target = resolveJeSourceEntity(line.reference_type, line.reference_id);
                const source = target !== null && canOpenDrilldown(target.entity, hasPermission) ? target : null;
                return (
                  <tr
                    key={`${line.je_id}-${idx}`}
                    data-testid={`gl-row-${line.entry_number}`}
                    className="border-t border-border-subtle"
                  >
                    <td className="whitespace-nowrap px-3 py-2 font-data tabular-nums">{formatDateMediumWita(line.entry_date)}</td>
                    {/* Lot F2 — le numéro ouvre l'écriture (et sa contrepartie)
                        dans le journal : la chaîne Balance → Grand livre →
                        Écriture cassait ici. */}
                    <td className="px-3 py-2">
                      <JournalEntryLink entryNumber={line.entry_number} entryId={line.je_id} data-testid={`gl-entry-${line.entry_number}`} />
                    </td>
                    <td className="px-3 py-2">
                      {line.description === null || line.description === ''
                        ? '—'
                        : <ResolvedDescription text={line.description} names={names} />}
                      {line.line_description && (
                        <span className="ml-2 text-xs text-text-secondary">
                          <ResolvedDescription text={line.line_description} names={names} />
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {source !== null ? (
                        <DrilldownLink
                          entity={source.entity}
                          id={source.id}
                          label={line.reference_type === null ? '—' : journalSourceLabel(line.reference_type)}
                          icon={false}
                        />
                      ) : (
                        <span className="text-text-secondary">{line.reference_type === null ? '—' : journalSourceLabel(line.reference_type)}</span>
                      )}
                    </td>
                    {/* `whitespace-nowrap` : « Rp 4.850.000 » se coupait au
                        « Rp » quand la colonne se resserre. */}
                    <td className="whitespace-nowrap px-3 py-2 text-right font-data tabular-nums">
                      {Number(line.debit) > 0 ? fmt(Number(line.debit)) : ''}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-data tabular-nums">
                      {Number(line.credit) > 0 ? fmt(Number(line.credit)) : ''}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-data tabular-nums">{fmt(line.running_balance)}</td>
                  </tr>
                );
              })}
            </tbody>
            {/* Le total de période est un PIED de tableau, pas une ligne de
                données : `<tfoot>` + `<th scope="row">` (patron
                `DailySalesPage`). En `tbody`, il se lisait comme une écriture
                de plus au lecteur d'écran. */}
            <tfoot>
              <tr className="border-t-2 border-border-strong font-semibold">
                <th scope="row" colSpan={4} className="px-3 py-2 text-right font-semibold">Period totals</th>
                <td className="whitespace-nowrap px-3 py-2 text-right font-data tabular-nums">{fmt(firstPage.total_debit)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-data tabular-nums">{fmt(firstPage.total_credit)}</td>
                <td></td>
              </tr>
              {closingBalance !== null && (
                <tr className="font-semibold" data-testid="gl-closing">
                  <th scope="row" colSpan={6} className="px-3 py-2 text-right font-semibold"><GlossaryTerm term="closing_balance" /></th>
                  <td className={`whitespace-nowrap px-3 py-2 text-right font-data tabular-nums ${closingBalance < 0 ? 'text-red' : ''}`}>{fmt(closingBalance)}</td>
                </tr>
              )}
            </tfoot>
          </table>
          </div>
          {glAccount !== null && (
            <p className="border-t border-border-subtle px-3 py-2 text-xs text-text-secondary" data-testid="gl-sign-note">
              {ledgerSignNote(glAccount.account_class, glAccount.balance_type)}
            </p>
          )}
          {/* Lot F8-06 : « Load more » vit dans le pied du cadre, comme au
              journal — il flottait sous la table, hors de son tableau. */}
          {gl.hasNextPage && (
            <div className="flex items-center justify-end gap-3 border-t border-border-subtle px-3 py-2">
              <Button
                variant="secondary"
                // `sm` (36 px) : le cran unique de « Load more » dans tout le
                // back-office. Sans lui ce bouton rendait au défaut `md`, soit 56 px.
                size="sm"
                onClick={() => { void gl.fetchNextPage(); }}
                disabled={gl.isFetchingNextPage}
                data-testid="gl-load-more"
              >
                {gl.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </div>
      )}

      {restrictedAccount && <p role="status">Inventory valuation requires stock report access.</p>}
    </div>
  );
}
