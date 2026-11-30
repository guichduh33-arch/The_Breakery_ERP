// apps/backoffice/src/layouts/__tests__/finance-nav.test.ts
//
// Lot F4 (audit Finance du 2026-11-30) — le domaine Finance rangé par questions
// (décision D1 de Mamat), ses adresses, et l'alignement menu / route / tuile.

import { describe, expect, it } from 'vitest';
import {
  NAV_DOMAINS,
  activeDomainId,
  flattenDestinations,
  navTrail,
  visibleDomains,
} from '../nav.js';
import {
  FINANCE_ACCESS,
  FINANCE_LEGACY_REDIRECTS,
  FINANCE_ROUTES,
  canAccess,
  type FinanceRouteKey,
} from '../financeAccess.js';

const finance = NAV_DOMAINS.find((d) => d.id === 'finance');
const flat = flattenDestinations(NAV_DOMAINS);

describe('Finance domain (D1)', () => {
  it('has the five question columns, in order, with the agreed pages', () => {
    expect(finance?.columns?.map((c) => [c.label, c.links.map((l) => l.label)])).toEqual([
      ['Overview', ['Finance overview']],
      ['Money', ['Cash & safe', 'Bank reconciliation', 'Expenses', 'Receivables (B2B)', 'Payables']],
      ['Statements', ['Profit & loss', 'Balance sheet', 'Cash flow', 'Gross margin', 'Operating expenses', 'Payment by method']],
      ['Tax & closing', ['PB1 return', 'Z-reports', 'Period close']],
      ['Ledger', ['Journal entries', 'General ledger', 'Trial balance', 'Chart of accounts', 'Fixed assets', 'Account mappings']],
    ]);
  });

  it('lights the Finance tab on every finance page and on their detail pages', () => {
    for (const to of Object.values(FINANCE_ROUTES)) {
      expect(activeDomainId(NAV_DOMAINS, to), to).toBe('finance');
    }
    expect(activeDomainId(NAV_DOMAINS, '/backoffice/expenses/e-1')).toBe('finance');
    expect(activeDomainId(NAV_DOMAINS, '/backoffice/expenses/new')).toBe('finance');
    expect(activeDomainId(NAV_DOMAINS, '/backoffice/accounting/fixed-assets/fa-1')).toBe('finance');
  });

  it('moves the routes instead of duplicating them', () => {
    const reports = NAV_DOMAINS.find((d) => d.id === 'reports');
    const purchase = NAV_DOMAINS.find((d) => d.id === 'purchase');
    const admin = NAV_DOMAINS.find((d) => d.id === 'admin');
    const tos = (d: typeof reports) => d?.columns?.flatMap((c) => c.links.map((l) => l.to)) ?? [];
    const financeTos = new Set<string>(Object.values(FINANCE_ROUTES));
    expect(tos(reports).filter((to) => financeTos.has(to))).toEqual([]);
    expect(tos(purchase).filter((to) => financeTos.has(to))).toEqual([]);
    expect(tos(admin).filter((to) => financeTos.has(to))).toEqual([]);
    // Admin garde la configuration pure ; B2B payments reste sous Sales.
    expect(tos(admin)).toEqual(expect.arrayContaining(['/backoffice/settings/expense-thresholds', '/backoffice/b2b/settings']));
    expect(activeDomainId(NAV_DOMAINS, '/backoffice/b2b/payments')).toBe('sales');
  });

  it('redirects every legacy address to a finance page that the menu lists', () => {
    const listed = new Set(flat.map((d) => d.to));
    for (const [from, to] of FINANCE_LEGACY_REDIRECTS) {
      expect(listed.has(from), from).toBe(false);
      expect(listed.has(to), to).toBe(true);
    }
    expect(Object.fromEntries(FINANCE_LEGACY_REDIRECTS)).toMatchObject({
      '/backoffice/reports/ar-aging': '/backoffice/finance/receivables',
      '/backoffice/reports/supplier-payments': '/backoffice/finance/payables',
      '/backoffice/settings/accounting': '/backoffice/finance/period-close',
      '/backoffice/cash-register/zreports': '/backoffice/finance/z-reports',
      '/backoffice/reports/pb1': '/backoffice/finance/pb1',
    });
  });
});

describe('menu, tile and route read the same rule (F4-05)', () => {
  it('gives each finance link exactly the permissions and roles of its route', () => {
    const byTo = new Map(flat.map((d) => [d.to, d]));
    for (const key of Object.keys(FINANCE_ROUTES) as FinanceRouteKey[]) {
      const link = byTo.get(FINANCE_ROUTES[key]);
      const rule = FINANCE_ACCESS[key];
      const perms = link?.permission === undefined ? [] : typeof link.permission === 'string' ? [link.permission] : [...link.permission];
      expect(perms, key).toEqual([...rule.permissions]);
      expect(link?.roles, key).toEqual(rule.roles);
    }
  });

  it.each([
    ['owner with every code', 'SUPER_ADMIN', () => true, true],
    ['admin with every code', 'ADMIN', () => true, false],
    ['owner without reports.financial.read', 'SUPER_ADMIN', (c: string) => c !== 'reports.financial.read', false],
  ] as const)('payment by method: %s', (_name, role, can, expected) => {
    expect(canAccess(FINANCE_ACCESS.paymentByMethod, can, role)).toBe(expected);
  });

  it('opens period close to the accounting reader (D4) and expenses to everyone (D5)', () => {
    expect(FINANCE_ACCESS.periodClose.permissions).toEqual(['accounting.read']);
    expect(FINANCE_ACCESS.expenses.permissions).toEqual([]);
    const reader = flattenDestinations(visibleDomains(NAV_DOMAINS, (c) => c === 'accounting.read')).map((d) => d.to);
    expect(reader).toContain('/backoffice/finance/period-close');
    expect(reader).toContain('/backoffice/expenses');
  });
});

describe('navTrail (F4-02)', () => {
  it('resolves domain, column and page from the menu model', () => {
    const t = navTrail(NAV_DOMAINS, '/backoffice/finance/pb1');
    expect([t?.domain.label, t?.column.label, t?.link.label]).toEqual(['Finance', 'Tax & closing', 'PB1 return']);
  });

  it('files a detail page under its list', () => {
    const t = navTrail(NAV_DOMAINS, '/backoffice/expenses/e-1');
    expect([t?.domain.label, t?.column.label, t?.link.label]).toEqual(['Finance', 'Money', 'Expenses']);
  });

  it('returns null outside the model', () => {
    expect(navTrail(NAV_DOMAINS, '/login')).toBeNull();
  });
});
