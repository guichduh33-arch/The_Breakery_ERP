// apps/backoffice/src/pages/expenses/ExpensesListPage.tsx
//
// Liste des dépenses — instance de l'archétype LIST.
//
// Ce que l'audit UX/UI change ici, et pourquoi :
//   · Le titre passe AVANT les onglets. Les onglets étaient au-dessus du `<h1>`
//     — on choisissait la sous-vue d'une page qu'on n'avait pas encore nommée,
//     et le fil de lecture démarrait par un contrôle.
//   · Les quatre tuiles de KPI et les six pastilles dorées disaient deux fois
//     la même chose : « Pending 3 » au-dessus, un bouton « Submitted » en
//     dessous. Les deux cèdent à une seule bande de compteurs
//     (`ListCounterStrip`), où le compteur EST le filtre de statut.
//   · Les compteurs suivent catégorie / méthode / dates / recherche, mais
//     JAMAIS le statut actif : un compteur qui se recalcule sur son propre
//     filtre ne compte plus que lui-même (même règle que la liste des
//     commandes, ADR-025 D2).
//   · Le montant par statut passe en infobulle : la bande répond à « combien
//     de lignes vais-je voir », l'argent s'y lit au survol.
//
// La gestion des catégories utilise son droit dédié et ses RPC auditées.

import { useMemo, type JSX } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Plus,
  Receipt,
  Search,
  Tag,
} from 'lucide-react';
import { Badge, Tabs, TabsContent, type DataTableColumn } from '@breakery/ui';
import { FIXED_ASSET_TYPE_LABEL } from '@/features/accounting/components/fixedAssetContract.js';
import {
  EXPENSE_PAYMENT_METHOD_OPTIONS,
  expensePaymentMethodLabel,
  type ExpensePaymentMethod,
} from '@/features/accounting/utils/financeLabels.js';
import { Button, DataTable, TabsList, TabsTrigger } from '@/components/BackofficeUi.js';
import { formatCurrency, formatDate } from '@breakery/utils';
import { ListCounterStrip, type ListCounter } from '@/components/ListCounterStrip.js';
import { useAuthStore } from '@/stores/authStore.js';
import { useBeginExpenseDraft } from '@/features/expenses/hooks/useBeginExpenseDraft.js';
import { ExpenseStatusBadge } from '@/features/expenses/components/ExpenseStatusBadge.js';
import { ExpenseTermsTab } from '@/features/expenses/components/ExpenseTermsTab.js';
import { ExpenseCategoriesTab } from '@/features/expenses/components/ExpenseCategoriesTab.js';
import {
  useExpenseCategories,
  type ExpenseRow,
  type ExpensesListFilters,
  type ExpenseStatus,
} from '@/features/expenses/hooks/useExpensesList.js';
import { useExpensesWindow } from '@/features/expenses/hooks/useExpensesWindow.js';
import { useExpenseCounters } from '@/features/expenses/hooks/useExpenseCounters.js';
import {
  TOOLBAR_BTN_PRIMARY,
  TOOLBAR_BTN_SECONDARY,
  TOOLBAR_ICON,
} from '@/components/toolbarButton.js';
import { PageHeader } from '@/components/PageHeader.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';
import { RestrictedState } from '@/components/RestrictedState.js';
import { useListParams } from '@/hooks/useListParams.js';

type ExpenseFilterKey = ExpenseStatus | 'all';

/** Infobulle d'un compteur : le montant quand il est totalisé, sinon pourquoi. */
function counterTitle(count: number, amount: number | null): string {
  return amount === null
    ? `${String(count)} expense(s). Amount not totalled here: too many expenses match these filters.`
    : `${formatCurrency(amount)} across ${String(count)} expense(s) matching the category / method / date / search filters.`;
}

// Les six entrées de la bande — mêmes valeurs de filtre que les pastilles
// qu'elle remplace. Seuls deux statuts portent un ton : « Submitted » désigne
// du travail qui attend une décision, « Rejected » un refus qu'il faut traiter.
// Les autres ne sont pas graves, ils sont l'état normal d'une dépense.
const EXPENSE_COUNTERS: readonly {
  value: ExpenseFilterKey;
  label: string;
  tone?: 'warning' | 'danger';
}[] = [
  { value: 'all',       label: 'All expenses' },
  { value: 'draft',     label: 'Draft' },
  { value: 'submitted', label: 'Submitted', tone: 'warning' },
  { value: 'approved',  label: 'Approved' },
  { value: 'rejected',  label: 'Rejected',  tone: 'danger' },
  { value: 'paid',      label: 'Paid' },
];

type ExpenseTab = 'expenses' | 'categories' | 'terms';

/** Une valeur d'URL inconnue retombe sur le défaut, jamais sur un état impossible. */
function parseTab(v: string | null): ExpenseTab {
  return v === 'categories' || v === 'terms' ? v : 'expenses';
}
function parseStatus(v: string | null): ExpenseFilterKey {
  return EXPENSE_COUNTERS.some((c) => c.value === v) ? (v as ExpenseFilterKey) : 'all';
}
function parseMethod(v: string | null): 'all' | ExpensePaymentMethod {
  return EXPENSE_PAYMENT_METHOD_OPTIONS.some((o) => o.value === v) ? (v as ExpensePaymentMethod) : 'all';
}

/**
 * Lot F4-05 / décision D5 (Mamat, 2026-11-30) — la page reste ouverte à tous,
 * mais un profil qui ne peut RIEN y faire (ni saisir, ni lire, ni approuver,
 * ni payer, ni gérer les catégories) voyait une liste vide « My expenses »,
 * indiscernable de « vous n'avez encore rien saisi ». Il voit désormais un
 * état restreint explicite.
 */
const EXPENSE_CAPABILITIES = [
  'expenses.create', 'expenses.read', 'expenses.manage',
  'expenses.approve', 'expenses.pay', 'expenses.categories.manage',
] as const;

export default function ExpensesListPage(): JSX.Element {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canReadAll = hasPermission('expenses.read') || hasPermission('expenses.manage');
  const beginDraft = useBeginExpenseDraft();
  const canCreate = hasPermission('expenses.create') || hasPermission('expenses.manage');
  const canDoAnything = EXPENSE_CAPABILITIES.some((code) => hasPermission(code));

  // Lot F4-03 (audit Finance 2026-11-30) — l'état de la liste vit dans l'URL :
  // revenir d'une fiche de dépense retrouve l'onglet, le statut, les filtres et
  // la recherche, et le lien se partage tel quel. Une valeur par défaut n'écrit
  // rien (`useListParams` supprime la clé), l'URL reste propre.
  const [params, patchParams] = useListParams();
  const tab           = parseTab(params.get('tab'));
  const status        = parseStatus(params.get('status'));
  const categoryId    = params.get('category') ?? 'all';
  const paymentMethod = parseMethod(params.get('method'));
  const dateFrom      = params.get('from') ?? '';
  const dateTo        = params.get('to') ?? '';
  const search        = params.get('q') ?? '';
  const setTab           = (v: ExpenseTab) => { patchParams({ tab: v === 'expenses' ? null : v }); };
  const setCategoryId    = (v: string) => { patchParams({ category: v === 'all' ? null : v }); };
  const setPaymentMethod = (v: 'all' | ExpensePaymentMethod) => { patchParams({ method: v === 'all' ? null : v }); };
  const setDateFrom      = (v: string) => { patchParams({ from: v }); };
  const setDateTo        = (v: string) => { patchParams({ to: v }); };
  const setSearch        = (v: string) => { patchParams({ q: v }); };

  // Les filtres HORS statut : ce sur quoi les compteurs se calculent. Le statut
  // ne s'ajoute que pour la table — sans quoi chaque compteur ne compterait que
  // les lignes que son propre filtre a déjà retenues.
  const counterFilters = useMemo<Omit<ExpensesListFilters, 'status'>>(
    () => ({
      categoryId,
      paymentMethod,
      ...(dateFrom !== '' ? { dateFrom } : {}),
      ...(dateTo   !== '' ? { dateTo }   : {}),
      ...(search.trim() !== '' ? { search } : {}),
    }),
    [categoryId, paymentMethod, dateFrom, dateTo, search],
  );

  const filters = useMemo<ExpensesListFilters>(
    () => ({ ...counterFilters, status }),
    [counterFilters, status],
  );

  // Lot F7-01/02 : la table est fenêtrée (50 par 50, pied « chargé / existant »)
  // et rangée par urgence ; les compteurs sont comptés par le serveur.
  const list      = useExpensesWindow(filters);
  const countersQ = useExpenseCounters(counterFilters);
  const cats      = useExpenseCategories(true);

  const rows = useMemo(() => {
    // Une dépense soumise pendant la lecture peut glisser d'une tranche à
    // l'autre : on ne rend jamais deux fois la même ligne.
    const seen = new Set<string>();
    return (list.data?.pages ?? []).flatMap((p) => p.rows).filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  }, [list.data]);
  const matching = list.data?.pages[0]?.total ?? 0;
  const countersDown = countersQ.isError;

  const counters = useMemo<ListCounter[]>(() => EXPENSE_COUNTERS.map((c) => {
    const bucket = countersQ.data?.[c.value];
    return {
      id:    c.value,
      label: c.label,
      // Un échec de chargement rend un tiret, jamais un zéro : « aucune dépense
      // en attente » et « je n'ai pas pu compter » ne se ressemblent pas.
      value: countersDown || bucket === undefined ? '—' : bucket.count,
      ...(c.tone !== undefined && bucket !== undefined && bucket.count > 0 && !countersDown ? { tone: c.tone } : {}),
      ...(countersDown || bucket === undefined ? {} : { title: counterTitle(bucket.count, bucket.amount) }),
      onSelect: () => { patchParams({ status: c.value === 'all' ? null : c.value }); },
    };
  }), [countersQ.data, countersDown, patchParams]);

  const columns: readonly DataTableColumn<ExpenseRow>[] = useMemo(() => [
    {
      id:    'date',
      header: 'Date',
      width: '120px',
      // The Mono-Carries-Data Rule nomme explicitement l'HORODATAGE. Le lot qui
      // a corrigé les montants de cette table s'est arrêté aux montants :
      // `tabular-nums` seul demande des chiffres de largeur fixe à Instrument
      // Sans, il ne le remplace pas par du mono.
      render: (r) => <span className="font-data tabular-nums text-text-secondary">{formatDate(r.expense_date)}</span>,
    },
    {
      id:    'number',
      header: 'Number',
      width: '160px',
      render: (r) => (
        <Link
          to={`/backoffice/expenses/${r.id}`}
          className={`font-mono text-xs text-gold hover:underline ${FOCUS_RING}`}
          onClick={(e) => e.stopPropagation()}
        >
          {r.expense_number}
        </Link>
      ),
    },
    {
      id:    'description',
      header: 'Description',
      render: (r) => (
        // Motif du dépôt (WalletLedgerTable) : une troncature porte son `title`.
        // Le libellé d'une dépense et le nom de son fournisseur sont ce qui la
        // distingue de ses voisines — l'ellipsis les coupait sans recours, et la
        // fiche de détail était le seul moyen de les relire.
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-text-primary truncate" title={r.description}>{r.description}</span>
            {/* Une dépense marquée équipement (ADR-047) est filtrée sous sa
              * catégorie, mais son débit va au compte d'immobilisation, pas à la
              * charge : sans marque, un ordinateur se lisait comme du papier
              * toilette dans « Supplies ». */}
            {r.asset_type !== null && (
              <Badge
                variant="outline"
                className="shrink-0"
                title={`Capitalised as ${FIXED_ASSET_TYPE_LABEL[r.asset_type]} — depreciated, not expensed`}
                data-testid="expense-equipment-badge"
              >
                Equipment
              </Badge>
            )}
          </div>
          {r.vendor_name !== null && r.vendor_name !== '' && (
            <div className="text-xs text-text-muted truncate" title={r.vendor_name}>{r.vendor_name}</div>
          )}
        </div>
      ),
    },
    {
      id: 'remarks',
      header: 'Remarks',
      render: r => <span className="block max-w-xs truncate text-text-secondary" title={r.remarks ?? ''}>{r.remarks ?? '—'}</span>,
    },
    {
      id:    'amount',
      header: 'Amount',
      width: '140px',
      align: 'right',
      // `tabular-nums` sans `font-data` ne fait que demander des chiffres de
      // chasse égale À INSTRUMENT SANS : le montant sortait en sans-serif.
      // The Mono-Carries-Data Rule — un montant rend en mono tabulaire.
      render: (r) => <span className="font-data tabular-nums">{formatCurrency(Number(r.amount ?? 0))}</span>,
    },
    {
      id:    'method',
      header: 'Method',
      width: '120px',
      // Lot F3 : le même mot que le filtre et le formulaire (« Bank transfer »).
      render: (r) => <span className="text-text-secondary">{expensePaymentMethodLabel(r.payment_method)}</span>,
    },
    {
      id:    'status',
      header: 'Status',
      width: '120px',
      align: 'center',
      render: (r) => <ExpenseStatusBadge status={r.status} />,
    },
  ], []);

  if (!canDoAnything) {
    return (
      <div className="space-y-6">
        <NavBreadcrumb />
        <PageHeader title="Expenses" subtitle="Record, approve and pay the bakery's expenses." />
        <RestrictedState what="expenses" permission="expenses.create" data-testid="expenses-restricted" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Lot F4-02 : la liste n'avait pas de fil d'Ariane. */}
      <NavBreadcrumb />
      <PageHeader
        className="items-start gap-4"
        title={canReadAll ? 'Expenses' : 'My expenses'}
        subtitle="Manage and track your bakery's expenditure."
        actions={
          <>
            {/* Une seule hauteur dans le bandeau : l'export passe des 36 px du
                primitif aux 32 px de la chaîne de bandeau, comme le lien encre
                qui le suit. */}
            <button type="button" className={TOOLBAR_BTN_SECONDARY} disabled aria-label="Export (coming soon)">
              <Download className={TOOLBAR_ICON} aria-hidden /> Export
            </button>
            {canCreate && (
              <button type="button" className={TOOLBAR_BTN_PRIMARY} disabled={beginDraft.busy} onClick={() => {void beginDraft.begin();}}>
                <Plus className="h-3.5 w-3.5" aria-hidden /> New expense
              </button>
            )}
          </>
        }
      />

      <Tabs value={tab} onValueChange={(v) => { setTab(parseTab(v)); }}>
        <TabsList>
          <TabsTrigger value="expenses">
            <Receipt className="h-4 w-4" aria-hidden /> Expenses
          </TabsTrigger>
          <TabsTrigger value="terms">Expense terms</TabsTrigger>
          <TabsTrigger value="categories">
            <Tag className="h-4 w-4" aria-hidden /> Categories
          </TabsTrigger>
        </TabsList>

        <TabsContent value="expenses" className="mt-4 space-y-6">
          <ListCounterStrip
            counters={counters}
            activeId={status}
            ariaLabel="Expense status filter"
            data-testid="expenses-counters"
          />

          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border-subtle bg-bg-elevated px-4 py-3">
            <div className="relative flex-1 min-w-[16rem]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden />
              <input
                id="exp-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search expenses…"
                maxLength={64}
                aria-label="Search expenses"
                className={`h-9 w-full rounded-md border border-border-strong bg-bg-input pl-9 pr-3 text-sm text-text-primary placeholder:text-text-muted ${FOCUS_RING}`}
              />
            </div>
            <select
              id="exp-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              aria-label="Category filter"
              className={`h-9 rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary ${FOCUS_RING}`}
            >
              <option value="all">All categories</option>
              {(cats.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select
              id="exp-pm"
              value={paymentMethod}
              onChange={(e) => { setPaymentMethod(parseMethod(e.target.value)); }}
              aria-label="Payment method filter"
              className={`h-9 rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary ${FOCUS_RING}`}
            >
              <option value="all">All methods</option>
              {EXPENSE_PAYMENT_METHOD_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <input
              id="exp-from"
              type="date" lang="id-ID"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="From date"
              className={`h-9 rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary ${FOCUS_RING}`}
            />
            <input
              id="exp-to"
              type="date" lang="id-ID"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="To date"
              className={`h-9 rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary ${FOCUS_RING}`}
            />
          </div>

          {/* Un échec de la fenêtre SUIVANTE garde les lignes déjà chargées :
              le bandeau se pose au-dessus de la table, avec « Try again ». */}
          {list.error !== null && list.data !== undefined && (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-danger bg-danger-soft p-3 text-sm text-danger" data-testid="expenses-next-error">
              <span>Could not load more expenses: {list.error.message}</span>
              <Button variant="secondary" size="sm" onClick={() => { void list.fetchNextPage(); }}>Try again</Button>
            </div>
          )}
          {list.error !== null && list.data === undefined ? (
            <div role="alert" className="rounded-md border border-danger bg-danger-soft p-3 text-sm text-danger">
              Failed to load expenses: {list.error.message}
            </div>
          ) : (
            <DataTable
              caption={status === 'all'
                ? 'Date, number, description, amount, payment method and status per expense — submitted first, then approved, then the rest by date'
                : 'Date, number, description, amount, payment method and status per expense'}
              data-testid="expenses-table"
              columns={columns}
              rows={rows}
              getRowKey={(r) => r.id}
              isLoading={list.isLoading}
              loadingRowCount={10}
              footer={
                <div className="flex items-center justify-between gap-4">
                  <span className="font-data text-sm tabular-nums text-text-muted" data-testid="expenses-footer-count">
                    {rows.length.toLocaleString('id-ID')} of {matching.toLocaleString('id-ID')} loaded
                    {status === 'all' && matching > 0 && ' · to approve and to pay first'}
                  </span>
                  {list.hasNextPage && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => { void list.fetchNextPage(); }}
                      disabled={list.isFetchingNextPage}
                      data-testid="expenses-load-more"
                    >
                      {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
                    </Button>
                  )}
                </div>
              }
              emptyState={
                <div className="px-6 py-12 text-center">
                  <Receipt className="mx-auto h-10 w-10 text-text-muted" aria-hidden />
                  {/* `<h3>` sous le `<h1>` de PageHeader : la page n'a pas de
                      `<h2>`, le niveau sautait de 1 à 3 (WCAG 1.3.1). */}
                  {/* `font-display italic` retiré (2026-08-18) : sous le thème
                      back-office `--font-display` est remappé sur la pile du
                      corps, la classe ne rendait donc AUCUN serif — DESIGN.md
                      dit d'elle qu'elle « nomme le contraire de ce qu'elle
                      fait ». Le titre s'aligne sur l'autre état vide corrigé
                      dans le même geste (`ProductsGrid`). */}
                  <h2 className="mt-3 text-xl font-semibold text-text-primary">No expenses found</h2>
                  <p className="mx-auto mt-1 max-w-prose text-sm text-text-secondary">
                    {canCreate
                      ? 'Capture your first operational expense to start tracking spend.'
                      : 'Operational expenses will appear here once a manager records them.'}
                  </p>
                  {canCreate && (
                    <div className="mt-4">
                      <button type="button" className={TOOLBAR_BTN_PRIMARY} disabled={beginDraft.busy} onClick={() => {void beginDraft.begin();}}>
                        <Plus className="h-3.5 w-3.5" aria-hidden /> Add first expense
                      </button>
                    </div>
                  )}
                </div>
              }
            />
          )}
        </TabsContent>

        <TabsContent value="terms" className="mt-4"><ExpenseTermsTab /></TabsContent>

        <TabsContent value="categories" className="mt-4">
          <ExpenseCategoriesTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
