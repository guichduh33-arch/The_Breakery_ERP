// apps/backoffice/src/layouts/nav.ts
//
// Refonte shell 2026-08-05 — le modèle de navigation du Backoffice.
//
// Remplace le tableau GROUPS de l'ancien Sidebar (8 groupes, sous-groupes
// imbriqués, ~85 entrées empilées dans un rail de 240 px) par 7 DOMAINES qui
// vivent dans la top bar, chacun ouvrant un drop-panel de colonnes.
//
// Le panneau est à LARGEUR VARIABLE : il compte autant de colonnes que le
// domaine en déclare (3 pour Stock, 5 pour Reports, 4 pour Admin). Le handoff
// dessinait 3 colonnes / 640 px, mais son propre mapping demandait 5 colonnes
// pour Reports et 6 pour Admin — arbitrage Mamat du 2026-08-05 : on garde la
// taxonomie complète et c'est le panneau qui s'élargit.
//
// AUCUNE destination de l'ancien sidebar n'est perdue. Deux déplacements
// assumés, tous deux dictés par le handoff :
//   · les 4 rapports d'achat quittent Reports pour Purchase (le handoff donne
//     à Purchase une colonne « Purchase reports » et n'en donne pas à Reports) ;
//   · Margin watch quitte Reports/Inventory pour Stock/Watch (le handoff le
//     nomme explicitement dans la colonne Watch).
//
// Le filtrage par permission est celui d'avant (`useAuthStore().hasPermission`),
// appliqué en cascade : un lien sans droit disparaît, une colonne vidée
// disparaît, un domaine dont toutes les colonnes sont vides disparaît.

import type { PermissionCode } from '@breakery/supabase';
import type { RoleCode } from '@/lib/roleLabels.js';
import { FINANCE_ACCESS, FINANCE_ROUTES, canAccess, type FinanceRouteKey } from './financeAccess.js';

export interface NavLinkDef {
  to: string;
  label: string;
  /** Exact-match routing (react-router `end`) — pour les routes index. */
  end?: boolean;
  /** Un code, ou plusieurs exigés CONJOINTEMENT (même lecture que `PermissionGate`). */
  permission?: PermissionCode | readonly PermissionCode[];
  anyPermission?: readonly PermissionCode[];
  /** Page réservée à un rôle (un seul suffit) — même lecture que les gardes de rôle. */
  roles?: readonly RoleCode[];
  /** Lot F4-04 — synonymes cherchés par la palette Ctrl+K (« tax », « debt »), jamais affichés. */
  keywords?: readonly string[];
}

export interface NavColumn {
  /** Libellé de groupe (mono, capitales) en tête de colonne. */
  label: string;
  links: NavLinkDef[];
}

export interface NavDomain {
  /** Clé stable — sert d'id d'onglet et d'ancre aria. */
  id: string;
  label: string;
  /**
   * Destination directe quand le domaine n'a pas de panneau (Today). Un domaine
   * a soit un `to`, soit des `columns` — jamais les deux.
   */
  to?: string;
  end?: boolean;
  columns?: NavColumn[];
}

/**
 * Un lien Finance construit depuis la table commune : chemin, permissions
 * conjointes et rôle viennent de `financeAccess.ts`, jamais recopiés ici.
 */
function fin(
  key: FinanceRouteKey,
  label: string,
  extra: { end?: boolean; keywords?: readonly string[] } = {},
): NavLinkDef {
  const rule = FINANCE_ACCESS[key];
  return {
    to: FINANCE_ROUTES[key],
    label,
    ...(extra.end === true ? { end: true } : {}),
    ...(rule.permissions.length > 0 ? { permission: rule.permissions } : {}),
    ...(rule.roles !== undefined ? { roles: rule.roles } : {}),
    ...(extra.keywords !== undefined ? { keywords: extra.keywords } : {}),
  };
}

export const NAV_DOMAINS: NavDomain[] = [
  {
    id: 'today',
    label: 'Today',
    to: '/backoffice',
    end: true,
  },
  {
    id: 'sales',
    label: 'Sales',
    columns: [
      {
        label: 'Orders',
        links: [
          { to: '/backoffice/orders', label: 'Orders', end: true, permission: 'orders.read' },
          { to: '/backoffice/orders/outstanding', label: 'POS Outstanding', permission: 'orders.read' },
          { to: '/backoffice/customers', label: 'Customers', end: true, permission: 'customers.read' },
          { to: '/backoffice/customers/categories', label: 'Customer categories', permission: 'customer_categories.read' },
        ],
      },
      {
        label: 'Wholesale',
        links: [
          { to: '/backoffice/b2b', label: 'B2B wholesale', end: true, permission: 'b2b.read' },
          { to: '/backoffice/b2b/orders', label: 'B2B orders', permission: 'b2b.read' },
          { to: '/backoffice/b2b/payments', label: 'B2B payments', permission: 'b2b.read' },
          { to: '/backoffice/b2b/statement', label: 'B2B statement', permission: 'b2b.read' },
        ],
      },
      {
        label: 'Engagement',
        links: [
          { to: '/backoffice/promotions', label: 'Promotions', permission: 'promotions.read' },
          { to: '/backoffice/loyalty', label: 'Loyalty', permission: 'loyalty.read' },
        ],
      },
    ],
  },
  {
    id: 'stock',
    label: 'Stock',
    columns: [
      {
        label: 'Catalogue',
        links: [
          { to: '/backoffice/products', label: 'Products', end: true, permission: 'products.read' },
          { to: '/backoffice/products/combos', label: 'Combos', permission: 'combos.read' },
          { to: '/backoffice/categories', label: 'Categories', permission: 'categories.read' },
        ],
      },
      {
        label: 'Movements',
        links: [
          { to: '/backoffice/inventory', label: 'Stock & inventory', end: true, permission: 'inventory.read' },
          { to: '/backoffice/inventory/incoming', label: 'Incoming', permission: 'inventory.receive' },
          { to: '/backoffice/inventory/production', label: 'Production', permission: 'inventory.read' },
          { to: '/kitchen', label: 'Kitchen', permission: 'inventory.production.kitchen' },
          { to: '/backoffice/inventory/opname', label: 'Opname', permission: 'inventory.read' },
          { to: '/backoffice/inventory/movements', label: 'Live movements', permission: 'inventory.read' },
        ],
      },
      {
        label: 'Watch',
        links: [
          { to: '/backoffice/inventory/alerts', label: 'Alerts', permission: 'inventory.read' },
          { to: '/backoffice/inventory/display', label: 'Display stock', permission: 'display.read' },
          { to: '/backoffice/inventory/sections', label: 'Stations', permission: 'inventory.read' },
          { to: '/backoffice/inventory/production/margin-watch', label: 'Margin watch', permission: 'reports.inventory.read' },
        ],
      },
    ],
  },
  {
    id: 'purchase',
    label: 'Purchase',
    columns: [
      {
        label: 'Purchasing',
        links: [
          { to: '/backoffice/purchasing/purchase-orders', label: 'Purchase orders', permission: 'purchasing.po.read' },
          { to: '/backoffice/suppliers', label: 'Suppliers', permission: 'suppliers.read' },
        ],
      },
      {
        label: 'Purchase reports',
        links: [
          { to: '/backoffice/reports/purchase-items', label: 'Purchase items', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/purchase-by-date', label: 'Purchase by date', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/purchase-by-supplier', label: 'Purchase by supplier', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/purchase-price-trends', label: 'Purchase price trends', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/cost-spend', label: 'Cost & spend analytics', permission: 'reports.financial.read' },
        ],
      },
    ],
  },
  {
    // Lot F4 (décision D1 de Mamat, 2026-11-30) — la Finance est rangée par
    // QUESTIONS, cinq colonnes : où en est-on (Overview), où est l'argent
    // (Money), qu'a-t-on gagné (Statements), que doit-on à l'État et quand
    // ferme-t-on (Tax & closing), et la mécanique comptable (Ledger).
    // Chemins et droits viennent de `financeAccess.ts`, qui documente le choix
    // des adresses : les pages déjà sous un préfixe propre à la Finance gardent
    // le leur (`/backoffice/accounting/*`, `/backoffice/expenses`) ; celles qui
    // vivaient sous le préfixe d'un autre domaine (`/backoffice/reports/*`,
    // `/backoffice/settings/accounting`, `/backoffice/cash-register/*`)
    // déménagent sous `/backoffice/finance/*`, et leurs anciennes adresses
    // redirigent. Toutes ces pages étant listées ici, l'onglet Finance s'allume
    // sur chacune (préfixe le plus long, cf. `activeDomainId`).
    id: 'finance',
    label: 'Finance',
    columns: [
      {
        label: 'Overview',
        links: [
          fin('overview', 'Finance overview', { end: true, keywords: ['accounting', 'hub', 'dashboard'] }),
        ],
      },
      {
        label: 'Money',
        links: [
          fin('cash', 'Cash & safe', { keywords: ['cash', 'safe', 'treasury', 'petty cash', 'wallet', 'vault'] }),
          fin('bank', 'Bank reconciliation', { keywords: ['bank', 'statement', 'fees'] }),
          fin('expenses', 'Expenses', { keywords: ['spend', 'receipt', 'bill'] }),
          fin('receivables', 'Receivables (B2B)', { keywords: ['receivable', 'aging', 'owed to us', 'b2b invoices'] }),
          fin('payables', 'Payables', { keywords: ['payable', 'debt', 'supplier payments', 'owed', 'creditors'] }),
        ],
      },
      {
        label: 'Statements',
        links: [
          fin('profitLoss', 'Profit & loss', { keywords: ['p&l', 'income statement', 'profit'] }),
          fin('balanceSheet', 'Balance sheet', { keywords: ['assets', 'liabilities', 'equity'] }),
          fin('cashFlow', 'Cash flow', { keywords: ['cash movement'] }),
          fin('grossMargin', 'Gross margin', { keywords: ['margin', 'cogs'] }),
          fin('operatingExpenses', 'Operating expenses', { keywords: ['opex'] }),
          fin('paymentByMethod', 'Payment by method', { keywords: ['qris', 'card', 'tender'] }),
        ],
      },
      {
        label: 'Tax & closing',
        links: [
          fin('pb1', 'PB1 return', { keywords: ['tax', 'restaurant tax', 'pbjt'] }),
          fin('zReports', 'Z-reports', { keywords: ['z report', 'shift close', 'end of day'] }),
          fin('periodClose', 'Period close', { keywords: ['close', 'closing', 'fiscal period', 'lock', 'year end'] }),
        ],
      },
      {
        label: 'Ledger',
        links: [
          fin('journal', 'Journal entries', { keywords: ['journal', 'entries'] }),
          fin('generalLedger', 'General ledger', { keywords: ['gl', 'ledger'] }),
          fin('trialBalance', 'Trial balance', { keywords: ['tb'] }),
          fin('chartOfAccounts', 'Chart of accounts', { keywords: ['coa', 'accounts'] }),
          fin('fixedAssets', 'Fixed assets', { keywords: ['equipment', 'depreciation'] }),
          fin('mappings', 'Account mappings', { keywords: ['mapping', 'posting rules'] }),
        ],
      },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    columns: [
      {
        label: 'Sales',
        links: [
          { to: '/backoffice/reports', label: 'Reports hub', end: true, permission: 'reports.read' },
          { to: '/backoffice/reports/daily-sales', label: 'Daily sales', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/sales-by-hour', label: 'Sales by hour', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/sales-by-category', label: 'Sales by category', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/sales-by-product', label: 'Sales by product', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/sales-by-customer', label: 'Sales by customer', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/sales-by-origin', label: 'Sales by origin', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/combo-sales', label: 'Combo sales', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/sales-by-table', label: 'Sales by table', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/sales-by-staff', label: 'Sales by staff', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/staff-performance', label: 'Staff performance', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/basket-analysis', label: 'Basket analysis', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/refunds-voids', label: 'Refunds & voids', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/discounts-loyalty', label: 'Discounts & loyalty', permission: 'reports.sales.read' },
          { to: '/backoffice/reports/cashier-variance', label: 'Cashier variance', permission: 'reports.financial.read' },
          { to: '/backoffice/reports/off-hours-sales', label: 'Off-hours sales', permission: 'reports.audit.read' },
        ],
      },
      {
        label: 'Inventory',
        links: [
          { to: '/backoffice/reports/stock-position', label: 'Stock position at date', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/stock-variance', label: 'Stock variance', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/stock-movements', label: 'Stock movement history', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/wastage', label: 'Wastage & spoilage', permission: 'reports.inventory.read' },
          // ⛔ `perishable-turnover` N'A PAS SA PLACE ICI, et son absence est une
          // DÉCISION, pas un oubli. ADR-004 (2026-07-04, acté), conséquence 2 :
          // « retirer la page /inventory/expiring et le rapport
          // perishable-turnover de la navigation ». The Breakery ne suit ni lots
          // ni péremption ; la péremption se déclare en perte. Le rapport, sa
          // route, sa fonction et son gabarit PDF sont supprimés le 2026-11-18
          // (S2-08).
          //
          // Il a été ajouté ici le 2026-08-21 puis retiré le lendemain. La
          // critique /impeccable avait relevé l'écart entre l'index des rapports
          // et le panneau de navigation, et l'écart était RÉEL — mais un écart
          // n'est pas un défaut tant qu'on n'a pas cherché pourquoi il existe.
          // Cette ligne est là pour que la prochaine comparaison mécanique des
          // deux listes trouve la réponse avant de « corriger » la décision.
          { to: '/backoffice/reports/recipe-cost', label: 'Recipe cost', permission: 'reports.financial.read' },
          { to: '/backoffice/reports/production-yield', label: 'Production yield', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/production-report', label: 'Production report', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/production-efficiency', label: 'Production efficiency', permission: 'reports.inventory.read' },
          { to: '/backoffice/reports/production-vs-sales', label: 'Production vs sales', permission: 'reports.inventory.read' },
        ],
      },
      // Lot F4 (D1) : la colonne « Financial » a déménagé dans le domaine
      // Finance (Statements, Money, Tax & closing). Le hub des rapports GARDE
      // ses tuiles vers ces pages ; seul le menu ne les duplique pas.
      {
        label: 'Marketing',
        links: [
          { to: '/backoffice/marketing/cohort', label: 'Cohorts', permission: 'reports.read' },
          { to: '/backoffice/marketing/segments', label: 'Segments', permission: 'reports.read' },
          { to: '/backoffice/marketing/promo-roi', label: 'Promo ROI', permission: 'reports.read' },
          { to: '/backoffice/marketing/birthday', label: 'Birthdays', permission: 'reports.read' },
        ],
      },
      {
        label: 'Audit',
        links: [
          // ADR-060 — page du propriétaire seul : même rôle que sa garde de route.
          { to: '/backoffice/controls', label: 'Owner controls', roles: ['SUPER_ADMIN'], keywords: ['controls', 'alerts', 'fraud'] },
          { to: '/backoffice/assistant-history', label: 'Assistant history', roles: ['SUPER_ADMIN'], keywords: ['assistant', 'help', 'questions'] },
          { to: '/backoffice/reports/audit', label: 'Activity & control log', permission: 'reports.audit.read' },
          { to: '/backoffice/reports/price-changes', label: 'Price changes', permission: 'reports.financial.read' },
          { to: '/backoffice/reports/permission-changes', label: 'Permission change log', permission: 'reports.audit.read' },
        ],
      },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    columns: [
      {
        label: 'Business',
        links: [
          { to: '/backoffice/settings', label: 'Settings hub', end: true, permission: 'settings.read' },
          { to: '/backoffice/settings/general', label: 'Company', permission: 'settings.read' },
          { to: '/backoffice/settings/holidays', label: 'Holidays', permission: 'settings.read' },
          { to: '/backoffice/settings/inventory', label: 'Inventory config', permission: 'settings.read' },
        ],
      },
      {
        label: 'POS & sales',
        links: [
          { to: '/backoffice/settings/pos', label: 'POS configuration', permission: 'settings.read' },
          { to: '/backoffice/settings/payment-methods', label: 'Payment methods', permission: 'settings.read' },
          { to: '/backoffice/settings/printing', label: 'Printing', permission: 'settings.read' },
          { to: '/backoffice/settings/floor-plan', label: 'Floor plan', permission: 'tables.update' },
          { to: '/backoffice/settings/kds', label: 'KDS configuration', permission: 'settings.read' },
          { to: '/backoffice/settings/customer-display', label: 'Customer display', permission: 'settings.read' },
        ],
      },
      // Audit UX/UI 2026-08-13 (lot 2) : Admin est ramené de 7 colonnes à 4
      // (panneau de 1244 px → 754 px, libellés entiers). Fusion pure — chaque
      // lien garde sa permission, le filtrage en cascade est inchangé.
      {
        // Lot F4 (D1) : Period close a rejoint Finance › Tax & closing ; Admin
        // ne garde que la configuration pure (seuils, crédit B2B).
        label: 'Finance & notifications',
        links: [
          { to: '/backoffice/settings/expense-thresholds', label: 'Expense thresholds', permission: 'expenses.thresholds.read' },
          { to: '/backoffice/b2b/settings', label: 'B2B credit settings', permission: 'settings.read' },
          { to: '/backoffice/settings/notifications', label: 'Notifications', permission: 'settings.read' },
          { to: '/backoffice/settings/templates/email', label: 'Email templates', permission: 'settings.read' },
          { to: '/backoffice/settings/templates/receipt', label: 'Receipt templates', permission: 'settings.read' },
          { to: '/backoffice/settings/templates/invoice', label: 'Invoice template', permission: 'settings.read' },
        ],
      },
      {
        label: 'Access & network',
        links: [
          // ADR-031 — le délai d'inactivité par rôle a migré vers la fiche du
          // rôle ; Security ne garde que la politique de verrouillage du PIN.
          { to: '/backoffice/settings/security', label: 'PIN policy', permission: 'settings.security.manage' },
          // Un seul lien pour le RBAC, là où deux vues lecture-seule
          // affichaient la même matrice sans jamais permettre de l'éditer.
          { to: '/backoffice/settings/roles', label: 'Roles & permissions', permission: 'rbac.manage' },
          { to: '/backoffice/users', label: 'Users', end: true, permission: 'users.read' },
          { to: '/backoffice/lan-devices', label: 'LAN devices', permission: 'lan.devices.read' },
          // Nommer les terminaux du journal d'activité (`register_pos_device_v1`).
          { to: '/backoffice/pos-terminals', label: 'POS terminals', permission: 'reports.audit.read' },
        ],
      },
    ],
  },
];

/** Prédicat de permission — même signature que `useAuthStore().hasPermission`. */
export type PermissionPredicate = (code: PermissionCode) => boolean;

/** Un lien est visible quand le profil passerait la garde de sa route. */
export function linkVisible(
  link: NavLinkDef,
  hasPermission: PermissionPredicate,
  roleCode?: string | null,
): boolean {
  const all: readonly PermissionCode[] =
    link.permission === undefined ? [] : typeof link.permission === 'string' ? [link.permission] : link.permission;
  return canAccess({ permissions: all, ...(link.roles !== undefined ? { roles: link.roles } : {}) }, hasPermission, roleCode)
    && (link.anyPermission === undefined || link.anyPermission.some(hasPermission));
}

/**
 * Filtre le modèle en cascade : lien sans droit → colonne vidée → domaine vidé.
 * Un domaine à destination directe (Today) n'a pas de permission et survit
 * toujours ; c'est la page d'accueil, elle gère elle-même son état restreint.
 */
export function visibleDomains(
  domains: NavDomain[],
  hasPermission: PermissionPredicate,
  /**
   * Rôle du profil, pour les liens réservés à un rôle (`roles`). Absent, un
   * tel lien est masqué : mieux vaut un lien de moins qu'un refus au clic.
   */
  roleCode?: string | null,
): NavDomain[] {
  return domains.flatMap((domain) => {
    if (domain.columns === undefined) return [domain];
    const columns = domain.columns
      .map((col) => ({
        label: col.label,
        links: col.links.filter((l) => linkVisible(l, hasPermission, roleCode)),
      }))
      .filter((col) => col.links.length > 0);
    return columns.length > 0 ? [{ ...domain, columns }] : [];
  });
}

/** Correspondance de route équivalente à `NavLink` (`end` = exact). */
export function routeMatches(to: string, end: boolean | undefined, pathname: string): boolean {
  if (end === true) return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * Id du domaine qui possède la route courante, ou null. Retient le `to` le plus
 * LONG pour qu'un lien profond résolve vers son vrai domaine (par ex.
 * /backoffice/inventory/opname → Stock, pas Today via /backoffice).
 *
 * `end` est délibérément IGNORÉ ici. Ce drapeau sert au surlignage du LIEN dans
 * le drop-panel (« Orders » ne doit pas rester allumé sur le détail d'une
 * commande) ; l'appliquer à l'ONGLET éteindrait Sales sur cette même page,
 * alors qu'on y est toujours. Le préfixe suffit, et le plus long l'emporte —
 * /backoffice ne capte donc que ce qu'aucune entrée plus précise ne réclame.
 */
export function activeDomainId(domains: NavDomain[], pathname: string): string | null {
  let best: { len: number; id: string } | null = null;
  for (const domain of domains) {
    const targets: string[] =
      domain.columns?.flatMap((c) => c.links.map((l) => l.to))
      ?? (domain.to === undefined ? [] : [domain.to]);
    for (const to of targets) {
      if (routeMatches(to, false, pathname) && (best === null || to.length > best.len)) {
        best = { len: to.length, id: domain.id };
      }
    }
  }
  return best === null ? null : best.id;
}

/** Toutes les destinations visibles, à plat, avec leur fil d'Ariane. */
export interface FlatDestination extends NavLinkDef {
  domainLabel: string;
  columnLabel: string;
}

export function flattenDestinations(domains: NavDomain[]): FlatDestination[] {
  return domains.flatMap((domain) =>
    domain.columns === undefined
      ? domain.to === undefined
        ? []
        : [{ to: domain.to, label: domain.label, ...(domain.end === true ? { end: true } : {}), domainLabel: domain.label, columnLabel: '' }]
      : domain.columns.flatMap((col) =>
          col.links.map((link) => ({
            ...link,
            domainLabel: domain.label,
            columnLabel: col.label,
          })),
        ),
  );
}

/** Position d'une route dans le modèle : son domaine, sa colonne, son lien. */
export interface NavTrail {
  domain: NavDomain;
  column: NavColumn;
  link: NavLinkDef;
}

/**
 * Lot F4-02 — d'où vient le fil d'Ariane « Domaine › Colonne › Titre ». Même
 * règle que l'onglet allumé (`activeDomainId`) : le préfixe le plus long gagne,
 * `end` ignoré, si bien qu'une fiche (`/backoffice/expenses/:id`) se range sous
 * sa liste. Null hors du modèle — la page n'affiche alors pas de fil dérivé.
 */
export function navTrail(domains: NavDomain[], pathname: string): NavTrail | null {
  let best: NavTrail | null = null;
  for (const domain of domains) {
    for (const column of domain.columns ?? []) {
      for (const link of column.links) {
        if (routeMatches(link.to, false, pathname) && (best === null || link.to.length > best.link.to.length)) {
          best = { domain, column, link };
        }
      }
    }
  }
  return best;
}
