// apps/backoffice/src/layouts/__tests__/finance-page-titles.test.ts
//
// Lot F3 (audit Finance du 2026-11-30) — le titre d'une page Finance est le
// libellé de son entrée de menu, à la lettre : « Period close » au menu ne doit
// pas ouvrir « Accounting settings ». Le test lit la source de chaque page
// (`?raw`) plutôt que de la rendre : il vérifie la chaîne passée au titre,
// sans monter sept pages et leurs requêtes.

import { describe, expect, it } from 'vitest';
import { NAV_DOMAINS, flattenDestinations } from '../nav.js';
import mappingsSrc from '../../pages/accounting/MappingsPage.tsx?raw';
import periodCloseSrc from '../../features/accounting/pages/SettingsAccountingPage.tsx?raw';
import cashTreasurySrc from '../../features/accounting/pages/CashTreasuryPage.tsx?raw';
import zReportsSrc from '../../pages/cash-register/ZReportsListPage.tsx?raw';
import arAgingSrc from '../../pages/reports/ArAgingPage.tsx?raw';
import cashFlowSrc from '../../pages/reports/CashFlowPage.tsx?raw';
import profitLossSrc from '../../pages/reports/ProfitLossPage.tsx?raw';
import pb1Src from '../../pages/reports/Pb1ReportPage.tsx?raw';
import payablesSrc from '../../pages/reports/SupplierPaymentsPage.tsx?raw';
import overviewSrc from '../../features/accounting/pages/AccountingIndexPage.tsx?raw';
import settingsHubSrc from '../../pages/settings/SettingsHubPage.tsx?raw';
import reportsHubSrc from '../../pages/reports/ReportsIndexPage.tsx?raw';

const PAGES: readonly { to: string; source: string }[] = [
  { to: '/backoffice/accounting/mappings',         source: mappingsSrc },
  { to: '/backoffice/finance/period-close',        source: periodCloseSrc },
  { to: '/backoffice/accounting/cash',             source: cashTreasurySrc },
  { to: '/backoffice/finance/z-reports',           source: zReportsSrc },
  { to: '/backoffice/finance/receivables',         source: arAgingSrc },
  { to: '/backoffice/finance/payables',            source: payablesSrc },
  { to: '/backoffice/accounting',                  source: overviewSrc },
  { to: '/backoffice/finance/cash-flow',           source: cashFlowSrc },
  { to: '/backoffice/finance/profit-loss',         source: profitLossSrc },
  { to: '/backoffice/finance/pb1',                 source: pb1Src },
];

function menuLabel(to: string): string {
  const hit = flattenDestinations(NAV_DOMAINS).find((d) => d.to === to);
  if (hit === undefined) throw new Error(`no menu entry for ${to}`);
  return hit.label;
}

describe('Finance page titles match their menu label', () => {
  it.each(PAGES)('$to', ({ to, source }) => {
    const label = menuLabel(to);
    expect(source).toContain(`title="${label}"`);
  });

  it('names the period-close entry the same in the menu and the settings hub', () => {
    expect(menuLabel('/backoffice/finance/period-close')).toBe('Period close');
    expect(settingsHubSrc).toContain("title: 'Period close'");
  });

  it('never shows VAT next to PB1 (the business is non-PKP)', () => {
    // Lot F4 (D1) : « PB1 return » au menu, à la page et sur la tuile du hub.
    expect(menuLabel('/backoffice/finance/pb1')).toBe('PB1 return');
    expect(reportsHubSrc).toContain("title: 'PB1 return'");
    expect(reportsHubSrc).not.toContain('VAT');
    expect(reportsHubSrc).not.toContain('VAT / PB1');
  });
});
