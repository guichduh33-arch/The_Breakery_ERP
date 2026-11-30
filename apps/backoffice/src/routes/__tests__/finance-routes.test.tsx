// Lot F4 (audit Finance 2026-11-30) — les adresses du domaine Finance.
//   F4-01 : une page déménagée garde son ancienne adresse, qui redirige avec
//           ses paramètres de requête.
//   F4-05 / F4-06 : la garde de route lit la règle commune — accès par profil.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Outlet, useLocation } from 'react-router-dom';
import { FINANCE_LEGACY_REDIRECTS } from '@/layouts/financeAccess.js';

const state = vi.hoisted(() => {
  const user: { role_code: string | undefined } = { role_code: 'MANAGER' };
  return {
    isAuthenticated: true,
    user,
    hasPermission: vi.fn((_code: string) => false),
    mounted: vi.fn(),
  };
});
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (selector: (s: typeof state) => unknown) => selector(state),
}));

/** La coquille simulée affiche l'adresse courante, chemin + requête + ancre. */
function Probe() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="location">{`${pathname}${search}${hash}`}</output>;
}
vi.mock('@/layouts/BackofficeLayout.js', () => ({
  BackofficeLayout: () => <div><Probe /><Outlet /></div>,
}));
vi.mock('@/features/accounting/pages/SettingsAccountingPage.js', () => ({
  default: () => { state.mounted(); return <div>Period close page</div>; },
}));
vi.mock('@/features/accounting/pages/TrialBalancePage.js', () => ({
  default: () => { state.mounted(); return <div>Trial balance page</div>; },
}));
vi.mock('@/pages/reports/PaymentByMethodPage.js', () => ({
  default: () => { state.mounted(); return <div>Payment by method page</div>; },
}));
import { AppRoutes } from '@/routes/index.js';

function open(path: string) {
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  state.user.role_code = 'MANAGER';
  // Aucun droit : la garde refuse avant de monter la vraie page, si bien que
  // la redirection se lit dans la coquille sans charger les écrans réels.
  state.hasPermission.mockReturnValue(false);
});
afterEach(cleanup);

describe('legacy finance addresses (F4-01)', () => {
  it.each(FINANCE_LEGACY_REDIRECTS.map(([from, to]) => [from, to]))('%s → %s', async (from, to) => {
    open(from);
    expect(await screen.findByTestId('location')).toHaveTextContent(to);
    expect(screen.getByTestId('location').textContent).toBe(to);
  });

  it('keeps the query string and the hash of a pasted link', async () => {
    open('/backoffice/reports/pb1?month=10&year=2026#ledger');
    expect(await screen.findByTestId('location')).toHaveTextContent('/backoffice/finance/pb1?month=10&year=2026#ledger');
  });
});

describe('finance route guards by profile (F4-05, F4-06)', () => {
  it('opens period close to an accounting reader (D4)', async () => {
    state.hasPermission.mockImplementation((code: string) => code === 'accounting.read');
    open('/backoffice/finance/period-close');
    expect(await screen.findByText('Period close page')).toBeInTheDocument();
    expect(screen.queryByTestId('route-denied')).toBeNull();
  });

  it('refuses period close without the accounting read permission', async () => {
    state.hasPermission.mockImplementation((code: string) => code === 'accounting.period.close');
    open('/backoffice/finance/period-close');
    expect(await screen.findByTestId('route-denied')).toHaveTextContent('accounting.read');
    expect(state.mounted).not.toHaveBeenCalled();
  });

  it('asks for both trial balance permissions, as the menu and the hub tile do', async () => {
    state.hasPermission.mockImplementation((code: string) => code === 'accounting.tb.read');
    open('/backoffice/accounting/trial-balance');
    expect(await screen.findByTestId('route-denied')).toHaveTextContent('reports.statements.read');
    expect(state.mounted).not.toHaveBeenCalled();
  });

  it('keeps payment by method to the owner role', async () => {
    state.hasPermission.mockReturnValue(true);
    state.user.role_code = 'ADMIN';
    open('/backoffice/finance/payment-by-method');
    expect(await screen.findByTestId('route-denied')).toHaveTextContent('Super admin');
    cleanup();
    state.user.role_code = 'SUPER_ADMIN';
    open('/backoffice/finance/payment-by-method');
    expect(await screen.findByText('Payment by method page')).toBeInTheDocument();
  });
});
