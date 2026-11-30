// apps/backoffice/src/features/accounting/pages/ChartOfAccountsPage.tsx
// Session 26b / Wave 1.E — Chart of Accounts cockpit page.
// Gate route : accounting.coa.read ; toggle gated par accounting.coa.write.

import { useMemo, useState, type JSX } from 'react';
import { Dialog, DialogDescription, Input } from '@breakery/ui';
import { Button, DialogContent, DialogFooter, DialogHeader, DialogTitle, EmptyState } from '@/components/BackofficeUi.js';
import { useMappings } from '@/features/accounting-mappings/hooks/useMappings.js';
import { SectionLabel } from '@/components/SectionLabel.js';
import { FileText } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader.js';
import {
  useChartOfAccounts,
  type AccountRow,
} from '@/features/accounting/hooks/useChartOfAccounts.js';
import { useUpdateAccountActive } from '@/features/accounting/hooks/useUpdateAccountActive.js';
import { useAuthStore } from '@/stores/authStore.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { errorDetailText } from '@/components/errorDetailText.js';
import { StatusChip } from '@/components/StatusChip.js';
import { AccountLedgerLink } from '@/features/accounting/components/AccountLedgerLink.js';
import { GlossaryTerm } from '@/features/accounting/components/GlossaryTerm.js';
import { ACCOUNT_TOGGLE_ERRORS, rpcErrorCopy } from '@/features/accounting/utils/rpcErrorCopy.js';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';
import { useListParams } from '@/hooks/useListParams.js';

const CLASS_LABELS: Record<number, string> = {
  1: 'Asset',
  2: 'Liability',
  3: 'Equity',
  4: 'Revenue',
  5: 'COGS',
  6: 'Expense',
};

const COA_HEAD: readonly { label: string; align: string }[] = [
  { label: 'Code',         align: '' },
  { label: 'Name',         align: '' },
  { label: 'Class',        align: '' },
  { label: 'Balance type', align: '' },
  { label: 'Active',       align: 'text-center' },
  { label: 'Action',       align: 'text-right' },
];

export default function ChartOfAccountsPage(): JSX.Element {
  const accounts = useChartOfAccounts();
  const toggle = useUpdateAccountActive();
  const canWrite = useAuthStore((s) => s.hasPermission('accounting.coa.write'));

  // Lot F4-03 (audit Finance 2026-11-30) — classe et recherche vivent dans
  // l'URL (`?class=&q=`) : revenir du grand livre d'un compte retrouve la même
  // sélection. Une classe hors 1-6 retombe sur « toutes ».
  const [params, patchParams] = useListParams();
  const classParam = Number(params.get('class'));
  const classFilter: number | 'all' = Number.isInteger(classParam) && classParam >= 1 && classParam <= 6 ? classParam : 'all';
  const search = params.get('q') ?? '';
  const setClassFilter = (v: number | 'all') => { patchParams({ class: v === 'all' ? null : String(v) }); };
  const setSearch = (v: string) => { patchParams({ q: v }); };
  const [toggleError, setToggleError] = useState<string | null>(null);

  const filtered = useMemo<AccountRow[]>(() => {
    const rows = accounts.data ?? [];
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (classFilter !== 'all' && r.account_class !== classFilter) return false;
      if (q === '') return true;
      return r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q);
    });
  }, [accounts.data, classFilter, search]);

  // Lot F1 (audit Finance du 2026-11-30) : « Deactivate » agissait au premier
  // clic, y compris sur un compte système qu'une écriture automatique vise par
  // mapping. La RPC l'autorise (aucune règle métier ne l'interdit, on n'en
  // invente pas) : on demande donc une confirmation qui dit ce que le compte
  // porte. Réactiver reste immédiat.
  const [confirming, setConfirming] = useState<AccountRow | null>(null);
  const mappings = useMappings();
  const mappedKeys = confirming === null
    ? []
    : (mappings.data ?? []).filter((m) => m.account_code === confirming.code).map((m) => m.mapping_key);

  function handleToggle(row: AccountRow) {
    setToggleError(null);
    toggle.mutate(
      { accountId: row.id, isActive: !row.is_active },
      {
        onSuccess: () => setConfirming(null),
        // Lot F3 : le refus de la RPC se dit en phrase, jamais en code brut.
        onError: (err) => { setConfirming(null); setToggleError(rpcErrorCopy(err.message, ACCOUNT_TOGGLE_ERRORS)); },
      },
    );
  }

  return (
    <div className="space-y-6">
      {/* Lot F4-02 : fil d'Ariane dérivé du menu (`nav.ts`), plus de chaîne recopiée. */}
      <NavBreadcrumb />

      <PageHeader
        // Casse de phrase — DESIGN.md § Boutons (« c'est ce que le back-office
        // emploie ») et `layouts/nav.ts`, qui écrit déjà « Chart of accounts ».
        title="Chart of accounts"
        // Le compteur se recalcule à chaque frappe du filtre, sans que le focus
        // bouge : hors région live, le changement de résultat n'était annoncé
        // nulle part (WCAG 4.1.3, AA).
        // `italic` retiré : l'italique n'est pas un rôle typographique de ce
        // thème (DESIGN.md § Typographie) — le sous-titre se distingue déjà par
        // sa taille et sa couleur.
        subtitle={
          <span role="status">
            {filtered.length} of {accounts.data?.length ?? 0} accounts
            {canWrite ? ' — toggle active inline' : ' — read-only (no write permission)'}
          </span>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          placeholder="Search code or name…"
          aria-label="Search accounts by code or name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
          data-testid="coa-search"
        />
        <select
          value={classFilter === 'all' ? 'all' : String(classFilter)}
          onChange={(e) =>
            setClassFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
          }
          aria-label="Account class"
          className={`rounded-md border border-border-strong bg-bg-elevated px-3 py-2 text-sm ${FOCUS_RING}`}
          data-testid="coa-class-filter"
        >
          <option value="all">All classes</option>
          {Object.entries(CLASS_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {k} — {label}
            </option>
          ))}
        </select>
      </div>

      {toggleError !== null && (
        <div
          role="alert"
          className="rounded border border-red bg-red-soft px-3 py-2 text-sm text-red"
        >
          The account could not be changed. {toggleError}
        </div>
      )}

      {accounts.isLoading && <p className="text-sm text-text-secondary">Loading…</p>}

      {/* Lot F8-04 (audit Finance 2026-11-30) : un échec de lecture rendait
          « No accounts match filters » — un plan comptable vide, affirmé là
          où le serveur n'avait rien répondu. */}
      {accounts.isError && (
        <QueryErrorBanner
          detail={errorDetailText(accounts.error)}
          onRetry={() => { void accounts.refetch(); }}
          data-testid="coa-error"
        >
          The chart of accounts could not be loaded — the accounts below may be
          missing or out of date.
        </QueryErrorBanner>
      )}

      {/* L'état vide n'est vrai que si le serveur a répondu. */}
      {!accounts.isLoading && !accounts.isError && filtered.length === 0 && (
        <EmptyState
          size="sm"
          icon={FileText}
          title="No accounts"
          description="No accounts match filters."
        />
      )}

      {filtered.length > 0 && (
        <div className="rounded-lg border border-border-subtle bg-bg-elevated overflow-x-auto">
          <table className="w-full text-sm" data-testid="coa-table">
            <caption className="sr-only">Code, name, class, balance type and active status per account</caption>
            {/* Canon des tableaux (patron `WalletLedgerTable`) : papier inerte
                et libellés en label mono capitales. */}
            <thead>
              <tr className="border-b border-border-subtle bg-surface-inert text-left">
                {COA_HEAD.map((h) => (
                  <th
                    key={h.label}
                    scope="col"
                    className={`px-3 py-2.5 font-data ${h.align}`}
                  >
                    <SectionLabel as="span" size="xs">{h.label}</SectionLabel>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr
                  key={row.id}
                  data-testid={`coa-row-${row.code}`}
                  className="border-t border-border-subtle"
                >
                  {/* Lot F2 — le code ouvre le grand livre du compte. */}
                  <td className="px-3 py-2 text-xs">
                    <AccountLedgerLink code={row.code} accountId={row.id} postable={row.is_postable} data-testid={`coa-code-${row.code}`} />
                  </td>
                  <td className="px-3 py-2">{row.name}</td>
                  <td className="px-3 py-2 text-xs text-text-secondary">
                    {/* Lot F3 : « COGS » est le seul sigle de la colonne ; il porte son glossaire. */}
                    {row.account_class === 5
                      ? <GlossaryTerm term="cogs" />
                      : (CLASS_LABELS[row.account_class] ?? row.account_class)}
                  </td>
                  <td className="px-3 py-2 text-xs uppercase tracking-widest text-text-secondary">
                    {row.balance_type}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {/* Lot F8-08 : l'état s'écrit. Un `aria-label` posé sur un
                        `span` sans rôle n'est pas annoncé de façon fiable, et le
                        glyphe ✓/✗ ne disait rien à l'œil qui ne le décode pas. */}
                    <StatusChip tone={row.is_active ? 'success' : 'neutral'} data-testid={`coa-active-${row.code}`}>
                      {row.is_active ? 'Active' : 'Inactive'}
                    </StatusChip>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => (row.is_active ? setConfirming(row) : handleToggle(row))}
                      disabled={!canWrite || toggle.isPending}
                      data-testid={`coa-toggle-${row.code}`}
                    >
                      {row.is_active ? 'Deactivate' : 'Activate'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={confirming !== null} onOpenChange={(o) => { if (!o) setConfirming(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate {confirming?.code} — {confirming?.name}?</DialogTitle>
            <DialogDescription>
              No new entry can be posted to an inactive account. Its history and balance stay
              in the ledger, and you can activate it again later.
            </DialogDescription>
          </DialogHeader>
          {confirming?.is_system === true && (
            <p className="rounded border border-border-subtle bg-surface-inert p-3 text-sm text-text-secondary" data-testid="coa-confirm-system">
              This is a system account.
              {mappedKeys.length > 0
                ? ` Automatic entries post to it (${mappedKeys.join(', ')}): while it is inactive, those sales, expenses or closings can be refused.`
                : ' Automatic entries may post to it.'}
            </p>
          )}
          <DialogFooter>
            <Button variant="secondary" size="sm" onClick={() => setConfirming(null)} disabled={toggle.isPending}>Cancel</Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => { if (confirming !== null) handleToggle(confirming); }}
              disabled={toggle.isPending}
              data-testid="coa-confirm-deactivate"
            >
              {toggle.isPending ? 'Deactivating…' : 'Deactivate account'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
