// apps/backoffice/src/layouts/financeAccess.ts
//
// Lot F4 (audit Finance du 2026-11-30) — UNE seule table pour les chemins et
// les droits des pages Finance.
//
// Le défaut qu'elle ferme : le même droit était recopié à trois endroits — le
// lien du menu (`nav.ts`), la tuile du hub et la garde de route
// (`routes/index.tsx`) — et les copies avaient divergé. Le bilan se montrait
// au menu avec `reports.statements.read` seul alors que sa route exigeait
// aussi `reports.financial.read` ; la tuile de la balance testait un droit
// quand la route en demandait deux ; « Payment by method » apparaissait à des
// rôles que la route renvoyait ensuite (réservée au propriétaire). Le menu, la
// tuile et la route lisent désormais la MÊME règle.
//
// Choix des chemins (décision D1 de Mamat, 2026-11-30, domaine Finance à cinq
// colonnes). Les pages qui vivaient déjà sous un préfixe propre à la Finance
// gardent leur adresse : `/backoffice/accounting/*` (grand livre, trésorerie,
// rapprochement…) et `/backoffice/expenses`. Celles qui vivaient sous un
// préfixe d'un AUTRE domaine — `/backoffice/reports/*` (Reports),
// `/backoffice/settings/accounting` (Admin), `/backoffice/cash-register/*` —
// déménagent sous `/backoffice/finance/*`. Les anciennes adresses redirigent,
// paramètres de requête compris (`FINANCE_LEGACY_REDIRECTS`), pour que tout
// favori, lien collé ou lien interne oublié reste valide.

import type { PermissionCode } from '@breakery/supabase';
import type { RoleCode } from '@/lib/roleLabels.js';

export const FINANCE_ROUTES = {
  overview:          '/backoffice/accounting',
  cash:              '/backoffice/accounting/cash',
  bank:              '/backoffice/accounting/bank-reconciliation',
  expenses:          '/backoffice/expenses',
  receivables:       '/backoffice/finance/receivables',
  payables:          '/backoffice/finance/payables',
  profitLoss:        '/backoffice/finance/profit-loss',
  balanceSheet:      '/backoffice/finance/balance-sheet',
  cashFlow:          '/backoffice/finance/cash-flow',
  grossMargin:       '/backoffice/finance/gross-margin',
  operatingExpenses: '/backoffice/finance/operating-expenses',
  paymentByMethod:   '/backoffice/finance/payment-by-method',
  pb1:               '/backoffice/finance/pb1',
  zReports:          '/backoffice/finance/z-reports',
  periodClose:       '/backoffice/finance/period-close',
  journal:           '/backoffice/accounting/journal-entries',
  generalLedger:     '/backoffice/accounting/general-ledger',
  trialBalance:      '/backoffice/accounting/trial-balance',
  chartOfAccounts:   '/backoffice/accounting/chart-of-accounts',
  fixedAssets:       '/backoffice/accounting/fixed-assets',
  mappings:          '/backoffice/accounting/mappings',
} as const;

export type FinanceRouteKey = keyof typeof FINANCE_ROUTES;

/**
 * Ce qu'une page exige : des permissions CONJOINTES (toutes), et, quand la
 * page est réservée à un rôle, la liste des rôles admis (un seul suffit).
 * Une liste vide = page ouverte à tout utilisateur connecté.
 */
export interface AccessRule {
  permissions: readonly PermissionCode[];
  roles?: readonly RoleCode[];
}

const STATEMENTS: readonly PermissionCode[] = ['reports.financial.read', 'reports.statements.read'];

export const FINANCE_ACCESS: Readonly<Record<FinanceRouteKey, AccessRule>> = {
  overview:          { permissions: ['accounting.read'] },
  cash:              { permissions: ['accounting.cash.read'] },
  bank:              { permissions: ['accounting.bank.read'] },
  // D5 : la liste des dépenses reste ouverte à tous — chacun saisit les
  // siennes ; la page dit elle-même ce qu'un profil sans droit ne peut pas faire.
  expenses:          { permissions: [] },
  receivables:       { permissions: ['reports.financial.read'] },
  payables:          { permissions: ['reports.financial.read'] },
  profitLoss:        { permissions: STATEMENTS },
  balanceSheet:      { permissions: STATEMENTS },
  cashFlow:          { permissions: STATEMENTS },
  grossMargin:       { permissions: STATEMENTS },
  operatingExpenses: { permissions: ['reports.financial.read'] },
  // Confidentialité de la journée : réservé au propriétaire (rôle), en plus du droit.
  paymentByMethod:   { permissions: ['reports.financial.read'], roles: ['SUPER_ADMIN'] },
  pb1:               { permissions: STATEMENTS },
  zReports:          { permissions: ['zreports.read'] },
  // D4 : la clôture se LIT avec le droit de lecture comptable ; les gestes
  // (clore, verrouiller, rouvrir, clôture annuelle) restent gardés dans la page.
  periodClose:       { permissions: ['accounting.read'] },
  journal:           { permissions: ['accounting.gl.read'] },
  generalLedger:     { permissions: ['accounting.gl.read'] },
  trialBalance:      { permissions: ['accounting.tb.read', 'reports.statements.read'] },
  chartOfAccounts:   { permissions: ['accounting.coa.read'] },
  // ADR-047 décision 9 : le registre se lit sous la permission des états financiers.
  fixedAssets:       { permissions: ['reports.statements.read'] },
  mappings:          { permissions: ['accounting.read'] },
};

/** Vrai si le profil satisfait la règle — même lecture que la garde de route. */
export function canAccess(
  rule: AccessRule,
  hasPermission: (code: PermissionCode) => boolean,
  roleCode: string | null | undefined,
): boolean {
  if (!rule.permissions.every((code) => hasPermission(code))) return false;
  if (rule.roles === undefined) return true;
  return roleCode !== null && roleCode !== undefined
    && (rule.roles as readonly string[]).includes(roleCode);
}

/**
 * Anciennes adresses → nouvelles. Chaque paire est rendue par une route de
 * redirection qui conserve `?query` et `#hash`. Une entrée ne se retire pas :
 * un favori de 2026 doit encore mener quelque part.
 */
export const FINANCE_LEGACY_REDIRECTS: readonly (readonly [string, string])[] = [
  ['/backoffice/reports/ar-aging',           FINANCE_ROUTES.receivables],
  ['/backoffice/reports/supplier-payments',  FINANCE_ROUTES.payables],
  ['/backoffice/reports/profit-loss',        FINANCE_ROUTES.profitLoss],
  ['/backoffice/reports/balance-sheet',      FINANCE_ROUTES.balanceSheet],
  ['/backoffice/reports/cash-flow',          FINANCE_ROUTES.cashFlow],
  ['/backoffice/reports/gross-margin',       FINANCE_ROUTES.grossMargin],
  ['/backoffice/reports/operating-expenses', FINANCE_ROUTES.operatingExpenses],
  ['/backoffice/reports/payment-by-method',  FINANCE_ROUTES.paymentByMethod],
  ['/backoffice/reports/pb1',                FINANCE_ROUTES.pb1],
  ['/backoffice/cash-register/zreports',     FINANCE_ROUTES.zReports],
  ['/backoffice/settings/accounting',        FINANCE_ROUTES.periodClose],
];
