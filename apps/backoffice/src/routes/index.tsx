// apps/backoffice/src/routes/index.tsx
import { lazy } from 'react';
import { Routes, Route, Navigate, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { PermissionCode } from '@breakery/supabase';
import { PageHeader } from '@/components/PageHeader.js';
import { RestrictedState } from '@/components/RestrictedState.js';
import type { RoleCode } from '@/lib/roleLabels.js';
// Eager: pre-auth first paint + always-mounted shell. Everything else is
// route-split via React.lazy so the initial bundle no longer carries recharts,
// xlsx, and all ~90 page modules (see <Suspense> boundary in BackofficeLayout).
import LoginPage from '@/pages/Login.js';
import { BackofficeLayout } from '@/layouts/BackofficeLayout.js';
import { useAuthStore } from '@/stores/authStore.js';
import { FINANCE_ACCESS, FINANCE_LEGACY_REDIRECTS, FINANCE_ROUTES, type FinanceRouteKey } from '@/layouts/financeAccess.js';
import { LegacyRedirect } from './LegacyRedirect.js';

const DashboardPage = lazy(() => import('@/pages/Dashboard.js'));
const KitchenPage = lazy(() => import('@/features/kitchen/KitchenPage.js'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage.js'));
const ProductsPage = lazy(() => import('@/pages/Products.js'));
const ProductDetailPage = lazy(() => import('@/pages/products/ProductDetailPage.js'));
const ProductsImportExportPage = lazy(() => import('@/pages/products/ProductsImportExportPage.js'));
const CombosPage = lazy(() => import('@/pages/products/CombosPage.js'));
const ComboBuilderPageBase = lazy(() => import('@/features/combos/components/ComboBuilderPage.js'));
const CategoriesPage = lazy(() => import('@/pages/categories/CategoriesPage.js'));
const PromotionsPage = lazy(() => import('@/pages/Promotions.js'));
const LoyaltyPage = lazy(() => import('@/pages/Loyalty.js'));
const InventoryPage = lazy(() => import('@/pages/Inventory.js'));
const IncomingStockPage = lazy(() => import('@/pages/IncomingStock.js'));
const SuppliersPage = lazy(() => import('@/pages/Suppliers.js'));
const SupplierDetailPage = lazy(() => import('@/pages/suppliers/SupplierDetailPage.js'));
const ProductionPage = lazy(() => import('@/pages/inventory/ProductionPage.js'));
const MarginWatchPage = lazy(() => import('@/pages/inventory/MarginWatchPage.js'));
const OpnameListPage = lazy(() => import('@/pages/inventory/OpnameListPage.js'));
const OpnameDetailPage = lazy(() => import('@/pages/inventory/OpnameDetailPage.js'));
const StockMovementsPage = lazy(() => import('@/pages/inventory/StockMovementsPage.js'));
const DisplayStockPage = lazy(() => import('@/pages/inventory/DisplayStockPage.js'));
const AlertsPage = lazy(() => import('@/pages/inventory/AlertsPage.js'));
const ProductDashboardPage = lazy(() => import('@/pages/inventory/ProductDashboardPage.js'));
const ProductStockPage = lazy(() => import('@/pages/inventory/ProductStockPage.js'));
const SectionsPage = lazy(() => import('@/pages/inventory/SectionsPage.js'));
const PurchaseOrdersListPage = lazy(() => import('@/pages/purchasing/PurchaseOrdersListPage.js'));
const NewPurchaseOrderPage = lazy(() => import('@/pages/purchasing/NewPurchaseOrderPage.js'));
const PurchaseOrderDetailPage = lazy(() => import('@/pages/purchasing/PurchaseOrderDetailPage.js'));
const ExpensesListPage = lazy(() => import('@/pages/expenses/ExpensesListPage.js'));
const NewExpensePage = lazy(() => import('@/pages/expenses/NewExpensePage.js'));
const ExpenseDetailPage = lazy(() => import('@/pages/expenses/ExpenseDetailPage.js'));
const UsersListPage = lazy(() => import('@/pages/users/UsersListPage.js'));
const NewUserPage = lazy(() => import('@/pages/users/NewUserPage.js'));
const UserDetailPage = lazy(() => import('@/pages/users/UserDetailPage.js'));
const RolesPage = lazy(() => import('@/pages/settings/roles/RolesPage.js'));
const RoleDetailPage = lazy(() => import('@/pages/settings/roles/RoleDetailPage.js'));
const ControlsPage = lazy(() => import('@/pages/controls/ControlsPage.js'));
const AssistantHistoryPage = lazy(() => import('@/pages/assistant/AssistantHistoryPage.js'));
const ReportsIndexPage = lazy(() => import('@/pages/reports/ReportsIndexPage.js'));
const SalesByHourPage = lazy(() => import('@/pages/reports/SalesByHourPage.js'));
const SalesByCategoryPage = lazy(() => import('@/pages/reports/SalesByCategoryPage.js'));
const SalesByProductPage = lazy(() => import('@/pages/reports/SalesByProductPage.js'));
const SalesByStaffPage = lazy(() => import('@/pages/reports/SalesByStaffPage.js'));
const CashierVariancePage = lazy(() => import('@/pages/reports/CashierVariancePage.js'));
const StockVariancePage = lazy(() => import('@/pages/reports/StockVariancePage.js'));
const ProductionYieldPage = lazy(() => import('@/pages/reports/ProductionYieldPage.js'));
const AuditPage = lazy(() => import('@/pages/reports/AuditPage.js'));
const OffHoursSalesPage = lazy(() => import('@/pages/reports/OffHoursSalesPage.js'));
const ProfitLossPage = lazy(() => import('@/pages/reports/ProfitLossPage.js'));
const GrossMarginPage = lazy(() => import('@/pages/reports/GrossMarginPage.js'));
const BalanceSheetPage = lazy(() => import('@/pages/reports/BalanceSheetPage.js'));
const CashFlowPage = lazy(() => import('@/pages/reports/CashFlowPage.js'));
const BasketAnalysisPage = lazy(() => import('@/pages/reports/BasketAnalysisPage.js'));
const RecipeCostOverviewPage = lazy(() => import('@/pages/reports/RecipeCostOverviewPage.js'));
const RecipeCostTimelinePage = lazy(() => import('@/pages/reports/RecipeCostTimelinePage.js'));
const WastagePage = lazy(() => import('@/pages/reports/WastagePage.js'));
const PaymentByMethodPage = lazy(() => import('@/pages/reports/PaymentByMethodPage.js'));
const Pb1ReportPage = lazy(() => import('@/pages/reports/Pb1ReportPage.js'));
const StockMovementHistoryPage = lazy(() => import('@/pages/reports/StockMovementHistoryPage.js'));
const DailySalesPage = lazy(() => import('@/pages/reports/DailySalesPage.js'));
const StaffPerformancePage = lazy(() => import('@/pages/reports/StaffPerformancePage.js'));
const PurchaseItemsPage = lazy(() => import('@/pages/reports/PurchaseItemsPage.js'));
const PurchaseByDatePage = lazy(() => import('@/pages/reports/PurchaseByDatePage.js'));
const PurchaseBySupplierPage = lazy(() => import('@/pages/reports/PurchaseBySupplierPage.js'));
const PurchasePriceTrendsPage = lazy(() => import('@/pages/reports/PurchasePriceTrendsPage.js'));
const RefundsVoidsPage = lazy(() => import('@/pages/reports/RefundsVoidsPage.js'));
const SalesByCustomerPage = lazy(() => import('@/pages/reports/SalesByCustomerPage.js'));
const DiscountsLoyaltyPage = lazy(() => import('@/pages/reports/DiscountsLoyaltyPage.js'));
const ArAgingPage = lazy(() => import('@/pages/reports/ArAgingPage.js'));
const StockPositionPage = lazy(() => import('@/pages/reports/StockPositionPage.js'));
const SalesByOriginPage = lazy(() => import('@/pages/reports/SalesByOriginPage.js'));
const SupplierPaymentsPage = lazy(() => import('@/pages/reports/SupplierPaymentsPage.js'));
const ComboSalesPage = lazy(() => import('@/pages/reports/ComboSalesPage.js'));
const SalesByTablePage = lazy(() => import('@/pages/reports/SalesByTablePage.js'));
const ProductionReportPage = lazy(() => import('@/pages/reports/ProductionReportPage.js'));
const ProductionEfficiencyPage = lazy(() => import('@/pages/reports/ProductionEfficiencyPage.js'));
const ProductionVsSalesPage = lazy(() => import('@/pages/reports/ProductionVsSalesPage.js'));
const PriceChangesPage = lazy(() => import('@/pages/reports/PriceChangesPage.js'));
const PermissionChangesPage = lazy(() => import('@/pages/reports/PermissionChangesPage.js'));
const CostSpendAnalyticsPage = lazy(() => import('@/pages/reports/CostSpendAnalyticsPage.js'));
const OperatingExpensesPage = lazy(() => import('@/pages/reports/OperatingExpensesPage.js'));
const SettingsHubPage = lazy(() => import('@/pages/settings/SettingsHubPage.js'));
const SettingsGeneralPage = lazy(() => import('@/pages/settings/SettingsGeneralPage.js'));
const SettingsInventoryPage = lazy(() => import('@/pages/settings/SettingsInventoryPage.js'));
const SettingsPaymentMethodsPage = lazy(() => import('@/pages/settings/SettingsPaymentMethodsPage.js'));
const SettingsCustomerDisplayPage = lazy(() => import('@/pages/settings/SettingsCustomerDisplayPage.js'));
const SettingsKdsConfigPage = lazy(() => import('@/pages/settings/SettingsKdsConfigPage.js'));
const SettingsFloorPlanPage = lazy(() => import('@/pages/settings/SettingsFloorPlanPage.js'));
const SettingsPrintingPage = lazy(() => import('@/pages/settings/SettingsPrintingPage.js'));
const SettingsPosConfigPage = lazy(() => import('@/pages/settings/SettingsPosConfigPage.js'));
const SettingsHolidaysPage = lazy(() => import('@/pages/settings/SettingsHolidaysPage.js'));
const SettingsBusinessHoursPage = lazy(() => import('@/pages/settings/SettingsBusinessHoursPage.js'));
const SettingsEmailTemplatesPage = lazy(() => import('@/pages/settings/SettingsEmailTemplatesPage.js'));
const SettingsNotificationsPage = lazy(() => import('@/pages/settings/SettingsNotificationsPage.js'));
const SettingsReceiptTemplatesPage = lazy(() => import('@/pages/settings/SettingsReceiptTemplatesPage.js'));
const SettingsInvoiceTemplatePage = lazy(() => import('@/pages/settings/SettingsInvoiceTemplatePage.js'));
const SecuritySettingsPage = lazy(() => import('@/pages/settings/security/SecuritySettingsPage.js'));
const SettingsHistoryPage = lazy(() => import('@/pages/settings/SettingsHistoryPage.js'));
const LanDevicesPage = lazy(() => import('@/pages/lan-devices/LanDevicesPage.js'));
const PosTerminalsPage = lazy(() => import('@/pages/pos-terminals/PosTerminalsPage.js'));
const CohortReportPage = lazy(() => import('@/pages/marketing/CohortReportPage.js'));
const SegmentsPage = lazy(() => import('@/pages/marketing/SegmentsPage.js'));
const PromoRoiPage = lazy(() => import('@/pages/marketing/PromoRoiPage.js'));
const BirthdayPage = lazy(() => import('@/pages/marketing/BirthdayPage.js'));
const MappingsPage = lazy(() => import('@/pages/accounting/MappingsPage.js'));
const AccountingIndexPage = lazy(() => import('@/features/accounting/pages/AccountingIndexPage.js'));
const BankReconciliationPage = lazy(() => import('@/features/accounting/bank-reconciliation/BankReconciliationPage.js'));
const ChartOfAccountsPage = lazy(() => import('@/features/accounting/pages/ChartOfAccountsPage.js'));
const JournalEntriesPage = lazy(() => import('@/features/accounting/pages/JournalEntriesPage.js'));
const GeneralLedgerPage = lazy(() => import('@/features/accounting/pages/GeneralLedgerPage.js'));
const TrialBalancePage = lazy(() => import('@/features/accounting/pages/TrialBalancePage.js'));
const CashTreasuryPage = lazy(() => import('@/features/accounting/pages/CashTreasuryPage.js'));
const FixedAssetsPage = lazy(() => import('@/features/accounting/pages/FixedAssetsPage.js'));
const FixedAssetDetailPage = lazy(() => import('@/features/accounting/pages/FixedAssetDetailPage.js'));
const SettingsAccountingPage = lazy(() => import('@/features/accounting/pages/SettingsAccountingPage.js'));
const ExpenseThresholdsPage = lazy(() => import('@/features/settings/expense-thresholds/ExpenseThresholdsPage.js'));
const ZReportsListPage = lazy(() => import('@/pages/cash-register/ZReportsListPage.js'));
const CustomersListPage = lazy(() => import('@/pages/customers/CustomersListPage.js'));
const CustomerDetailPage = lazy(() =>
  import('@/pages/customers/CustomerDetailPage.js').then((m) => ({ default: m.CustomerDetailPage })),
);
const OrderDetailPage = lazy(() =>
  import('@/pages/orders/OrderDetailPage.js').then((m) => ({ default: m.OrderDetailPage })),
);
const OrdersListPage = lazy(() => import('@/pages/orders/OrdersListPage.js'));
const OutstandingOrdersPage = lazy(() => import('@/pages/orders/OutstandingOrdersPage.js'));
const RecipeDetailPage = lazy(() =>
  import('@/pages/recipes/RecipeDetailPage.js').then((m) => ({ default: m.RecipeDetailPage })),
);
const CustomerCategoriesPage = lazy(() => import('@/pages/customers/CustomerCategoriesPage.js'));
const B2BDashboardPage = lazy(() => import('@/pages/btob/B2BDashboardPage.js'));
const B2BOrdersPage = lazy(() => import('@/pages/btob/B2BOrdersPage.js'));
const B2BOrderDetailPage = lazy(() => import('@/pages/btob/B2BOrderDetailPage.js'));
const B2BPaymentsPage = lazy(() => import('@/pages/btob/B2BPaymentsPage.js'));
const B2BStatementPage = lazy(() => import('@/pages/btob/B2BStatementPage.js'));
const B2BSettingsPage = lazy(() => import('@/pages/btob/B2BSettingsPage.js'));

function ComboBuilderNewPage() { return <ComboBuilderPageBase mode="create" />; }
function ComboBuilderEditPage() { return <ComboBuilderPageBase mode="edit" />; }

function Protected({ children }: { children: React.ReactNode }) {
  const isAuth = useAuthStore((s) => s.isAuthenticated);
  return isAuth ? <>{children}</> : <Navigate to="/login" replace />;
}

// Audit Reports 2026-08-01 lot C / D2 bis — `required` accepte desormais un
// TABLEAU de codes, exiges conjointement (ET). Cas d'usage : Cost & Spend lit a
// la fois get_purchase_cogs_breakdown_v1 (gate reports.inventory.read) et
// get_expenses_by_category_v2 (gate reports.financial.read) ; avec un seul code
// la route laissait entrer un porteur d'une seule des deux familles, qui se
// prenait un 42501 opaque a l'affichage. Un code unique reste accepte.
//
// LOT 4 / TÂCHE C — le refus ne DÉPLACE plus l'utilisateur, il s'affiche.
//
// Jusqu'ici la route rendait `<Navigate to="/backoffice" replace />` avec un
// toast. Le coût : on clique un rapport depuis un hub de 46 tuiles, on perd sa
// place ET sa recherche, on atterrit sur l'accueil, et le seul message qui
// nommait le problème s'efface tout seul au bout de quelques secondes — sans
// jamais dire QUELLE permission manque ni à qui la demander. C'était l'exact
// opposé du « restricted » carte-par-carte que le Dashboard réussit : deux
// traitements du même refus dans le même produit.
//
// Le gate rend donc le bloc « restricted » DANS la coquille, à la place du
// corps de route : la barre de navigation reste, l'URL reste (le lien partagé
// garde un sens, et il suffit d'obtenir le droit puis de recharger), et le code
// de permission est écrit à l'écran. Le toast disparaît avec la redirection —
// il faisait doublon avec un bloc permanent, et un toast n'est pas copiable.
function PermissionGate({
  required,
  children,
}: {
  required: PermissionCode | readonly PermissionCode[];
  children: React.ReactNode;
}) {
  // `PermissionCode` est une union de littéraux : le test sur `typeof` narrow
  // proprement, là où `Array.isArray` sur un `readonly T[]` retombe sur `any[]`.
  const codes: readonly PermissionCode[] = typeof required === 'string' ? [required] : required;
  // Par construction, un `false` ici est un refus GENUINE : quand un
  // PermissionGate rend, la réhydratation du boot est terminée (cf. <BootGate>).
  const has = useAuthStore((s) => codes.every((code) => s.hasPermission(code)));
  return has ? <>{children}</> : <RouteDenied required={codes} />;
}

/** Le corps de route quand la permission manque. Une seule sortie explicite —
 *  le reste de la navigation est resté à l'écran, c'est tout l'intérêt. */
function RouteDenied({ required }: { required: readonly PermissionCode[] }) {
  return (
    <RouteDeniedShell subtitle="You stayed on this address — nothing was lost. Ask for the permission below, then reload.">
      <RestrictedState what="this page" permission={required} />
    </RouteDeniedShell>
  );
}

/** Le corps de route quand le RÔLE ne convient pas — même coquille, même sortie. */
function RouteDeniedByRole({ required }: { required: readonly RoleCode[] }) {
  return (
    <RouteDeniedShell subtitle="You stayed on this address — nothing was lost. Ask for the role below, then reload.">
      <RestrictedState what="this page" role={required} />
    </RouteDeniedShell>
  );
}

/** La coquille partagée par les deux refus : titre, exigence, une sortie. */
function RouteDeniedShell({
  subtitle,
  children,
}: {
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-6" data-testid="route-denied">
      <PageHeader title="Access restricted" subtitle={subtitle} />
      {children}
      <Link
        to="/backoffice"
        className="inline-flex items-center gap-1 text-sm text-text-secondary hover:text-text-primary"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to dashboard
      </Link>
    </div>
  );
}

// Settings History (ADR-006 déc. 9) is admin-only STRICT — role-gated, not
// permission-gated: `reports.audit.read` also covers MANAGER, but audit_logs'
// admin_read RLS only serves ADMIN/SUPER_ADMIN, so anyone else would land on
// a page that can never show data. Hide the surface for them instead.
//
// Audit Reports 2026-08-01 — le rapport Audit Log (/reports/audit) tombait dans
// exactement le même cas et n'avait PAS ce garde : mesuré, un MANAGER porteur de
// reports.audit.read obtient 0 ligne. Il est passé sous AdminGate.
//
// LOT 9 — LE JUMEAU ÉJECTAIT ENCORE. `AdminGate` rendait
// `<Navigate to="/backoffice" replace />` + un toast, c'est-à-dire exactement
// ce que le lot 4 a défait sur `PermissionGate` : deux traitements du même
// refus dans le même produit, ce que ce lot-là nommait comme LE défaut.
// L'objection qui l'avait épargné — « un garde de rôle n'a aucun code de
// permission à nommer » — visait le mauvais objet : ce qu'il doit nommer n'est
// pas une permission, c'est le RÔLE requis, et cette information dit en plus à
// l'opérateur à qui s'adresser. Le toast part avec la redirection : il faisait
// doublon avec un bloc permanent, et un toast ne se recopie pas.
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'] as const satisfies readonly RoleCode[];

function AdminGate({ children }: { children: React.ReactNode }) {
  const roleCode = useAuthStore((s) => s.user?.role_code);
  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(roleCode ?? '');
  return isAdmin ? <>{children}</> : <RouteDeniedByRole required={ADMIN_ROLES} />;
}

// ADR-031 — l'éditeur RBAC se garde par RÔLE, et par le seul SUPER_ADMIN.
// Un garde par permission ne servirait à rien ici : SUPER_ADMIN et ADMIN
// portent exactement les mêmes codes, et `hasPermission` répond vrai
// d'office au SUPER_ADMIN. Seul le rôle les distingue — comme le fait déjà
// `set_role_permission_v1`, qui refuse tout appelant non SUPER_ADMIN.
const RBAC_ROLES = ['SUPER_ADMIN'] as const satisfies readonly RoleCode[];

function SuperAdminGate({ children }: { children: React.ReactNode }) {
  return <RoleGate roles={RBAC_ROLES}>{children}</RoleGate>;
}

function RoleGate({ roles, children }: { roles: readonly RoleCode[]; children: React.ReactNode }) {
  const roleCode = useAuthStore((s) => s.user?.role_code);
  const allowed = (roles as readonly string[]).includes(roleCode ?? '');
  return allowed ? <>{children}</> : <RouteDeniedByRole required={roles} />;
}

// Lot F4-05 (audit Finance 2026-11-30) — la garde d'une page Finance lit la
// MÊME règle que son lien de menu et sa tuile de hub (`financeAccess.ts`) :
// permissions conjointes d'abord, rôle ensuite (le refus nomme d'abord le droit
// manquant, comme le faisaient les gardes imbriquées qu'elle remplace).
function FinanceGate({ route, children }: { route: FinanceRouteKey; children: React.ReactNode }) {
  const rule = FINANCE_ACCESS[route];
  const inner = rule.roles === undefined ? <>{children}</> : <RoleGate roles={rule.roles}>{children}</RoleGate>;
  return rule.permissions.length === 0 ? inner : <PermissionGate required={rule.permissions}>{inner}</PermissionGate>;
}

/** Chemin RELATIF au parent `/backoffice` d'une page Finance (+ suffixe de fiche). */
function financePath(route: FinanceRouteKey, suffix: string): string {
  return `${FINANCE_ROUTES[route].replace(/^\/backoffice\/?/, '')}${suffix}`;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/kitchen" element={<KitchenPage />} />
      <Route path="/backoffice" element={<Protected><BackofficeLayout /></Protected>}>
        <Route index element={<DashboardPage />} />
        <Route
          path="products"
          element={
            <PermissionGate required="products.read">
              <ProductsPage />
            </PermissionGate>
          }
        />
        <Route
          path="products/combos"
          element={
            <PermissionGate required="combos.read">
              <CombosPage />
            </PermissionGate>
          }
        />
        <Route
          path="products/combos/new"
          element={
            <PermissionGate required="combos.create">
              <ComboBuilderNewPage />
            </PermissionGate>
          }
        />
        <Route
          path="products/combos/:comboId/edit"
          element={
            <PermissionGate required="combos.update">
              <ComboBuilderEditPage />
            </PermissionGate>
          }
        />
        <Route
          path="products/import-export"
          element={
            <PermissionGate required="catalog.import">
              <ProductsImportExportPage />
            </PermissionGate>
          }
        />
        {/* Route explicite AVANT `products/:productId` : le segment statique
            `new` l'emporte sur le paramètre, donc un `:productId` valant "new"
            ne peut plus atteindre la fiche produit. On rebondit vers la liste
            avec `?new=1`, que ProductsPage lit pour ouvrir la modale de
            création au montage (puis nettoie le paramètre). */}
        <Route
          path="products/new"
          element={<Navigate to="/backoffice/products?new=1" replace />}
        />
        <Route
          path="products/:productId"
          element={
            <PermissionGate required="products.read">
              <ProductDetailPage />
            </PermissionGate>
          }
        />
        <Route
          path="categories"
          element={
            <PermissionGate required="categories.read">
              <CategoriesPage />
            </PermissionGate>
          }
        />
        <Route
          path="promotions"
          element={
            <PermissionGate required="promotions.read">
              <PromotionsPage />
            </PermissionGate>
          }
        />
        <Route
          path="loyalty"
          element={
            <PermissionGate required="loyalty.read">
              <LoyaltyPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory"
          element={
            <PermissionGate required="inventory.read">
              <InventoryPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/:productId"
          element={
            <PermissionGate required="inventory.read">
              <ProductStockPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/incoming"
          element={
            <PermissionGate required="inventory.receive">
              <IncomingStockPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/production"
          element={
            <PermissionGate required="inventory.read">
              <ProductionPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/production/margin-watch"
          element={
            <PermissionGate required="reports.inventory.read">
              <MarginWatchPage />
            </PermissionGate>
          }
        />
        <Route path="inventory/recipes" element={<Navigate to="/backoffice/products" replace />} />
        <Route
          path="inventory/recipes/:productId"
          element={
            <PermissionGate required="reports.inventory.read">
              <RecipeDetailPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/opname"
          element={
            <PermissionGate required="inventory.read">
              <OpnameListPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/opname/:id"
          element={
            <PermissionGate required="inventory.read">
              <OpnameDetailPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/movements"
          element={
            <PermissionGate required="inventory.read">
              <StockMovementsPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/display"
          element={
            <PermissionGate required="display.read">
              <DisplayStockPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/alerts"
          element={
            <PermissionGate required="inventory.read">
              <AlertsPage />
            </PermissionGate>
          }
        />
        <Route
          path="inventory/sections"
          element={
            <PermissionGate required="inventory.read">
              <SectionsPage />
            </PermissionGate>
          }
        />
        <Route
          path="products/:productId/dashboard"
          element={
            <PermissionGate required="inventory.read">
              <ProductDashboardPage />
            </PermissionGate>
          }
        />
        <Route
          path="suppliers"
          element={
            <PermissionGate required="suppliers.read">
              <SuppliersPage />
            </PermissionGate>
          }
        />
        <Route
          path="suppliers/:id"
          element={
            <PermissionGate required="suppliers.read">
              <SupplierDetailPage />
            </PermissionGate>
          }
        />
        <Route
          path="purchasing"
          element={
            <PermissionGate required={'purchasing.po.read'}>
              <PurchaseOrdersListPage />
            </PermissionGate>
          }
        />
        <Route
          path="purchasing/purchase-orders"
          element={
            <PermissionGate required={'purchasing.po.read'}>
              <PurchaseOrdersListPage />
            </PermissionGate>
          }
        />
        <Route
          path="purchasing/purchase-orders/new"
          element={
            <PermissionGate required={'purchasing.po.create'}>
              <NewPurchaseOrderPage />
            </PermissionGate>
          }
        />
        <Route
          path="purchasing/purchase-orders/:id"
          element={
            <PermissionGate required={'purchasing.po.read'}>
              <PurchaseOrderDetailPage />
            </PermissionGate>
          }
        />
        <Route
          path="expenses"
          element={
            <ExpensesListPage />
          }
        />
        <Route
          path="expenses/new"
          element={
            <NewExpensePage />
          }
        />
        <Route
          path="expenses/:id"
          element={
            <ExpenseDetailPage />
          }
        />
        <Route
          path={financePath('zReports', '')}
          element={<FinanceGate route="zReports"><ZReportsListPage /></FinanceGate>}
        />
        <Route
          path="customers"
          element={
            <PermissionGate required="customers.read">
              <CustomersListPage />
            </PermissionGate>
          }
        />
        <Route
          path="customers/:id"
          element={
            <PermissionGate required="customers.read">
              <CustomerDetailPage />
            </PermissionGate>
          }
        />
        <Route
          path="orders"
          element={
            <PermissionGate required="orders.read">
              <OrdersListPage />
            </PermissionGate>
          }
        />
        <Route
          path="orders/outstanding"
          element={<PermissionGate required="orders.read"><OutstandingOrdersPage /></PermissionGate>}
        />
        <Route
          path="orders/:id"
          element={
            <PermissionGate required="orders.read">
              <OrderDetailPage />
            </PermissionGate>
          }
        />
        <Route
          path="customers/categories"
          element={
            <PermissionGate required="customer_categories.read">
              <CustomerCategoriesPage />
            </PermissionGate>
          }
        />
        <Route
          path="b2b"
          element={
            <PermissionGate required="b2b.read">
              <B2BDashboardPage />
            </PermissionGate>
          }
        />
        <Route
          path="b2b/orders"
          element={
            <PermissionGate required="b2b.read">
              <B2BOrdersPage />
            </PermissionGate>
          }
        />
        <Route
          path="b2b/orders/:orderId"
          element={<PermissionGate required="b2b.read"><B2BOrderDetailPage /></PermissionGate>}
        />
        <Route
          path="b2b/payments"
          element={
            <PermissionGate required="b2b.read">
              <B2BPaymentsPage />
            </PermissionGate>
          }
        />
        <Route
          path="b2b/statement"
          element={
            <PermissionGate required="b2b.read">
              <B2BStatementPage />
            </PermissionGate>
          }
        />
        <Route
          path="b2b/settings"
          element={
            <PermissionGate required="settings.read">
              <B2BSettingsPage />
            </PermissionGate>
          }
        />
        <Route
          path={financePath('overview', '')}
          element={<FinanceGate route="overview"><AccountingIndexPage /></FinanceGate>}
        />
        <Route
          path={financePath('bank', '')}
          element={<FinanceGate route="bank"><BankReconciliationPage /></FinanceGate>}
        />
        <Route
          path={financePath('chartOfAccounts', '')}
          element={<FinanceGate route="chartOfAccounts"><ChartOfAccountsPage /></FinanceGate>}
        />
        <Route
          path={financePath('journal', '')}
          element={<FinanceGate route="journal"><JournalEntriesPage /></FinanceGate>}
        />
        <Route
          path={financePath('generalLedger', '')}
          element={<FinanceGate route="generalLedger"><GeneralLedgerPage /></FinanceGate>}
        />
        <Route
          path={financePath('trialBalance', '')}
          element={<FinanceGate route="trialBalance"><TrialBalancePage /></FinanceGate>}
        />
        <Route
          path={financePath('cash', '')}
          element={<FinanceGate route="cash"><CashTreasuryPage /></FinanceGate>}
        />
        <Route
          path={financePath('fixedAssets', '')}
          element={<FinanceGate route="fixedAssets"><FixedAssetsPage /></FinanceGate>}
        />
        <Route
          path={financePath('fixedAssets', '/:id')}
          element={<FinanceGate route="fixedAssets"><FixedAssetDetailPage /></FinanceGate>}
        />
        <Route
          path={financePath('mappings', '')}
          element={<FinanceGate route="mappings"><MappingsPage /></FinanceGate>}
        />
        <Route
          path="marketing/cohort"
          element={
            <PermissionGate required="reports.read">
              <CohortReportPage />
            </PermissionGate>
          }
        />
        <Route
          path="marketing/segments"
          element={
            <PermissionGate required="reports.read">
              <SegmentsPage />
            </PermissionGate>
          }
        />
        <Route
          path="marketing/promo-roi"
          element={
            <PermissionGate required="reports.read">
              <PromoRoiPage />
            </PermissionGate>
          }
        />
        <Route
          path="marketing/birthday"
          element={
            <PermissionGate required="reports.read">
              <BirthdayPage />
            </PermissionGate>
          }
        />
        <Route
          path="users"
          element={
            <PermissionGate required="users.read">
              <UsersListPage />
            </PermissionGate>
          }
        />
        <Route
          path="users/new"
          element={
            <PermissionGate required="users.create">
              <NewUserPage />
            </PermissionGate>
          }
        />
        <Route
          path="users/:id"
          element={
            <PermissionGate required="users.read">
              <UserDetailPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports"
          element={
            <PermissionGate required="reports.read">
              <ReportsIndexPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/sales-by-hour"
          element={
            <PermissionGate required="reports.sales.read">
              <SalesByHourPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/sales-by-category"
          element={
            <PermissionGate required="reports.sales.read">
              <SalesByCategoryPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/sales-by-product"
          element={
            <PermissionGate required="reports.sales.read">
              <SalesByProductPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/sales-by-staff"
          element={
            <PermissionGate required="reports.sales.read">
              <SalesByStaffPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/cashier-variance"
          element={
            <PermissionGate required="reports.financial.read">
              <CashierVariancePage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/stock-variance"
          element={
            <PermissionGate required="reports.inventory.read">
              <StockVariancePage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/production-yield"
          element={
            <PermissionGate required="reports.inventory.read">
              <ProductionYieldPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/audit"
          element={
            <AdminGate>
              <AuditPage />
            </AdminGate>
          }
        />
        {/* ADR-060 — les contrôles surveillent aussi les managers : rôle
            SUPER_ADMIN seul, pas une permission (les RPC refusent pareil). */}
        <Route
          path="controls"
          element={
            <SuperAdminGate>
              <ControlsPage />
            </SuperAdminGate>
          }
        />
        {/* ADR-071 — l'historique de l'assistant : super admin seul (les RPC refusent pareil). */}
        <Route
          path="assistant-history"
          element={<SuperAdminGate><AssistantHistoryPage /></SuperAdminGate>}
        />
        <Route
          path="reports/off-hours-sales"
          element={
            <PermissionGate required="reports.audit.read">
              <OffHoursSalesPage />
            </PermissionGate>
          }
        />
        <Route
          path={financePath('profitLoss', '')}
          element={<FinanceGate route="profitLoss"><ProfitLossPage /></FinanceGate>}
        />
        <Route
          path={financePath('grossMargin', '')}
          element={<FinanceGate route="grossMargin"><GrossMarginPage /></FinanceGate>}
        />
        <Route
          path={financePath('balanceSheet', '')}
          element={<FinanceGate route="balanceSheet"><BalanceSheetPage /></FinanceGate>}
        />
        <Route
          path={financePath('cashFlow', '')}
          element={<FinanceGate route="cashFlow"><CashFlowPage /></FinanceGate>}
        />
        <Route
          path="reports/basket-analysis"
          element={
            <PermissionGate required="reports.sales.read">
              <BasketAnalysisPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/recipe-cost"
          element={
            <PermissionGate required="reports.financial.read">
              <RecipeCostOverviewPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/recipe-cost/:productId"
          element={
            <PermissionGate required="reports.financial.read">
              <RecipeCostTimelinePage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/wastage"
          element={
            <PermissionGate required="reports.inventory.read">
              <WastagePage />
            </PermissionGate>
          }
        />
        <Route
          path={financePath('paymentByMethod', '')}
          element={<FinanceGate route="paymentByMethod"><PaymentByMethodPage /></FinanceGate>}
        />
        <Route
          path={financePath('pb1', '')}
          element={<FinanceGate route="pb1"><Pb1ReportPage /></FinanceGate>}
        />
        <Route
          path="reports/stock-movements"
          element={
            <PermissionGate required="reports.inventory.read">
              <StockMovementHistoryPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/daily-sales"
          element={
            <PermissionGate required="reports.sales.read">
              <DailySalesPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/staff-performance"
          element={
            <PermissionGate required="reports.sales.read">
              <StaffPerformancePage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/purchase-items"
          element={
            <PermissionGate required="reports.inventory.read">
              <PurchaseItemsPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/purchase-by-date"
          element={
            <PermissionGate required="reports.inventory.read">
              <PurchaseByDatePage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/purchase-by-supplier"
          element={
            <PermissionGate required="reports.inventory.read">
              <PurchaseBySupplierPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/purchase-price-trends"
          element={
            <PermissionGate required="reports.inventory.read">
              <PurchasePriceTrendsPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/refunds-voids"
          element={
            <PermissionGate required="reports.sales.read">
              <RefundsVoidsPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/sales-by-customer"
          element={
            <PermissionGate required="reports.sales.read">
              <SalesByCustomerPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/discounts-loyalty"
          element={
            <PermissionGate required="reports.sales.read">
              <DiscountsLoyaltyPage />
            </PermissionGate>
          }
        />
        <Route
          path={financePath('receivables', '')}
          element={<FinanceGate route="receivables"><ArAgingPage /></FinanceGate>}
        />
        <Route
          path="reports/stock-position"
          element={
            <PermissionGate required="reports.inventory.read">
              <StockPositionPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/sales-by-origin"
          element={
            <PermissionGate required="reports.sales.read">
              <SalesByOriginPage />
            </PermissionGate>
          }
        />
        <Route
          path={financePath('payables', '')}
          element={<FinanceGate route="payables"><SupplierPaymentsPage /></FinanceGate>}
        />
        <Route
          path="reports/combo-sales"
          element={
            <PermissionGate required="reports.sales.read">
              <ComboSalesPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/sales-by-table"
          element={
            <PermissionGate required="reports.sales.read">
              <SalesByTablePage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/cost-spend"
          element={
            <PermissionGate required={['reports.financial.read', 'reports.inventory.read']}>
              <CostSpendAnalyticsPage />
            </PermissionGate>
          }
        />
        <Route
          path={financePath('operatingExpenses', '')}
          element={<FinanceGate route="operatingExpenses"><OperatingExpensesPage /></FinanceGate>}
        />
        <Route
          path="reports/production-report"
          element={
            <PermissionGate required="reports.inventory.read">
              <ProductionReportPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/production-efficiency"
          element={
            <PermissionGate required="reports.inventory.read">
              <ProductionEfficiencyPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/production-vs-sales"
          element={
            <PermissionGate required="reports.inventory.read">
              <ProductionVsSalesPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/price-changes"
          element={
            <PermissionGate required="reports.financial.read">
              <PriceChangesPage />
            </PermissionGate>
          }
        />
        <Route
          path="reports/permission-changes"
          element={
            <PermissionGate required="reports.audit.read">
              <PermissionChangesPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings"
          element={
            <PermissionGate required="settings.read">
              <SettingsHubPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/general"
          element={
            <PermissionGate required="settings.read">
              <SettingsGeneralPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/business-hours"
          element={
            <PermissionGate required="settings.read">
              <SettingsBusinessHoursPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/inventory"
          element={
            <PermissionGate required="settings.read">
              <SettingsInventoryPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/payment-methods"
          element={
            <PermissionGate required="settings.read">
              <SettingsPaymentMethodsPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/customer-display"
          element={
            <PermissionGate required="settings.read">
              <SettingsCustomerDisplayPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/kds"
          element={
            <PermissionGate required="settings.read">
              <SettingsKdsConfigPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/floor-plan"
          element={
            <PermissionGate required="tables.update">
              <SettingsFloorPlanPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/printing"
          element={
            <PermissionGate required="settings.read">
              <SettingsPrintingPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/pos"
          element={
            <PermissionGate required="settings.read">
              <SettingsPosConfigPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/holidays"
          element={
            <PermissionGate required="settings.read">
              <SettingsHolidaysPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/templates/email"
          element={
            <PermissionGate required="settings.read">
              <SettingsEmailTemplatesPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/notifications"
          element={
            <PermissionGate required="settings.read">
              <SettingsNotificationsPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/templates/receipt"
          element={
            <PermissionGate required="settings.read">
              <SettingsReceiptTemplatesPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/templates/invoice"
          element={
            <PermissionGate required="settings.read">
              <SettingsInvoiceTemplatePage />
            </PermissionGate>
          }
        />
        {/* ADR-031 — l'éditeur RBAC remplace les deux vues lecture-seule
            (`settings/permissions` et `users/permissions`), qui affichaient la
            même matrice à deux endroits sans jamais permettre de l'éditer. */}
        <Route
          path="settings/roles"
          element={
            <SuperAdminGate>
              <RolesPage />
            </SuperAdminGate>
          }
        />
        <Route
          path="settings/roles/:roleCode"
          element={
            <SuperAdminGate>
              <RoleDetailPage />
            </SuperAdminGate>
          }
        />
        <Route
          path="settings/security"
          element={
            <PermissionGate required="settings.security.manage">
              <SecuritySettingsPage />
            </PermissionGate>
          }
        />
        <Route
          path="settings/history"
          element={
            <AdminGate>
              <SettingsHistoryPage />
            </AdminGate>
          }
        />
        <Route
          path={financePath('periodClose', '')}
          element={<FinanceGate route="periodClose"><SettingsAccountingPage /></FinanceGate>}
        />
        <Route
          path="settings/expense-thresholds"
          element={
            <PermissionGate required="expenses.thresholds.read">
              <ExpenseThresholdsPage />
            </PermissionGate>
          }
        />
        <Route
          path="lan-devices"
          element={
            <PermissionGate required="lan.devices.read">
              <LanDevicesPage />
            </PermissionGate>
          }
        />
        <Route
          path="pos-terminals"
          element={
            <PermissionGate required="reports.audit.read">
              <PosTerminalsPage />
            </PermissionGate>
          }
        />
        {/* Lot F4-01 — les pages Finance qui ont déménagé (D1) : l'ancienne
            adresse redirige, `?query` et `#hash` compris. */}
        {FINANCE_LEGACY_REDIRECTS.map(([from, to]) => (
          <Route
            key={from}
            path={from.replace(/^\/backoffice\//, '')}
            element={<LegacyRedirect to={to} />}
          />
        ))}
        {/* Catch-all INTERNE : une URL `/backoffice/*` inconnue rend la 404
            DANS la coquille (sidebar + topbar), pas une page nue. */}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      {/* L'origine nue n'est PAS une URL fautive : c'est l'entrée d'un favori
          ou d'un domaine tapé à la main. Elle rejoint le tableau de bord — la
          garde <Protected> renvoie vers /login si nécessaire. */}
      <Route path="/" element={<Navigate to="/backoffice" replace />} />
      {/* Catch-all racine : plus de redirection silencieuse vers le tableau de
          bord — une URL fautive affiche une vraie 404. */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
