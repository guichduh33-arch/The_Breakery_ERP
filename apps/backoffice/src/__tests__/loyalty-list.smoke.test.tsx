import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import LoyaltyPage from '@/pages/Loyalty.js';

const { rpcMock, perms } = vi.hoisted(() => ({
  rpcMock: vi.fn((..._args: unknown[]): Promise<{ data: unknown; error: unknown }> => Promise.resolve({ data: null, error: null })),
  perms: { settingsUpdate: false },
}));

vi.mock('@/lib/supabase.js', () => {
  const builder = () => ({
    select: () => builder(),
    is:     () => builder(),
    eq:     () => builder(),
    or:     () => builder(),
    gte:    () => builder(),
    lte:    () => builder(),
    order:  () => builder(),
    limit:  () => builder(),
    // ADR-064 — lecture des réglages fidélité sur business_config.
    maybeSingle: () => Promise.resolve({
      data: { loyalty_tranche_amount: 50000, loyalty_points_per_voucher: 10, loyalty_voucher_value: 30000 },
      error: null,
    }),
    then:   (resolve: (v: unknown) => void) => resolve({
      data: [
        { id: '1', name: 'Bronze Bob',   phone: '+62810000001', email: null, loyalty_points: 100,  lifetime_points: 100,  total_spent: 0, total_visits: 0, last_visit_at: null, created_at: '2026-01-01T00:00:00Z' },
        { id: '2', name: 'Silver Sara',  phone: '+62810000002', email: null, loyalty_points: 800,  lifetime_points: 800,  total_spent: 0, total_visits: 0, last_visit_at: null, created_at: '2026-01-01T00:00:00Z' },
        { id: '3', name: 'Gold Greta',   phone: '+62810000003', email: null, loyalty_points: 2500, lifetime_points: 2500, total_spent: 0, total_visits: 0, last_visit_at: null, created_at: '2026-01-01T00:00:00Z' },
      ],
      error: null,
    }),
  });
  return { supabase: { from: () => builder(), rpc: (...args: unknown[]) => rpcMock(...args) } };
});

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: (p) => [
      'loyalty.read', 'loyalty.adjust',
      'customers.create', 'customers.update', 'customers.delete',
    ].includes(p) || (p === 'settings.update' && perms.settingsUpdate) }),
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location">{loc.search}</output>;
}

function renderPage(url = '/backoffice/loyalty') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <LoyaltyPage />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Loyalty BO page', () => {
  beforeEach(() => { vi.clearAllMocks(); perms.settingsUpdate = false; });

  it('opens on the Sales breadcrumb and a counter strip without icon tiles', () => {
    renderPage();
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(crumbs).toHaveTextContent('Sales');
    expect(crumbs).toHaveTextContent('Loyalty');
    expect(screen.getByRole('group', { name: 'Loyalty counters' })).toBeInTheDocument();
  });

  // ADR-064 — les paliers sont supprimés : ni filtre, ni compteur, ni badge.
  it('shows no tier filter, counter or badge', async () => {
    renderPage('/backoffice/loyalty?tier=gold');
    await waitFor(() => expect(screen.getByText('Bronze Bob')).toBeInTheDocument());
    expect(screen.queryByLabelText('Tier filter')).not.toBeInTheDocument();
    expect(screen.queryByTestId('counter-silver')).not.toBeInTheDocument();
    const greta = screen.getByText('Gold Greta').closest('tr')!;
    expect(within(greta).queryByText('Gold')).not.toBeInTheDocument();
    // Solde et cumul (fixture égale) : le montant reste, seul le palier part.
    expect(within(greta).getAllByText('2.500')).toHaveLength(2);
  });

  it('shows the programme settings and saves them through set_loyalty_settings_v1', async () => {
    perms.settingsUpdate = true;
    renderPage();
    const card = screen.getByTestId('loyalty-settings');
    const threshold = await within(card).findByLabelText('Points threshold');
    await waitFor(() => expect(threshold).toHaveValue(50000));
    expect(within(card).getByTestId('loyalty-settings-summary')).toHaveTextContent(/10 points/);
    fireEvent.change(threshold, { target: { value: '60000' } });
    fireEvent.click(within(card).getByTestId('loyalty-settings-save'));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('set_loyalty_settings_v1', {
      p_tranche_amount: 60000, p_points_per_voucher: 10, p_voucher_value: 30000,
    }));
  });

  it('rejects an out-of-range value before calling the server', async () => {
    perms.settingsUpdate = true;
    renderPage();
    const card = screen.getByTestId('loyalty-settings');
    const perVoucher = await within(card).findByLabelText('Points per voucher');
    await waitFor(() => expect(perVoucher).toHaveValue(10));
    fireEvent.change(perVoucher, { target: { value: '0' } });
    expect(within(card).getByText(/Whole number between 1 and 1\.000/)).toBeInTheDocument();
    expect(within(card).getByTestId('loyalty-settings-save')).toBeDisabled();
  });

  it('maps a server permission refusal to an English message', async () => {
    perms.settingsUpdate = true;
    rpcMock.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'permission_denied' } });
    renderPage();
    const card = screen.getByTestId('loyalty-settings');
    const value = await within(card).findByLabelText('Voucher value');
    await waitFor(() => expect(value).toHaveValue(30000));
    fireEvent.change(value, { target: { value: '25000' } });
    fireEvent.click(within(card).getByTestId('loyalty-settings-save'));
    expect(await within(card).findByTestId('loyalty-settings-error'))
      .toHaveTextContent('You do not have permission to change loyalty settings.');
  });

  it('keeps the settings read-only without settings.update', async () => {
    renderPage();
    const card = screen.getByTestId('loyalty-settings');
    expect(await within(card).findByLabelText('Points threshold')).toBeDisabled();
    expect(within(card).queryByTestId('loyalty-settings-save')).not.toBeInTheDocument();
  });

  it('donne un anneau de focus VIVANT à la cellule du nom', async () => {
    // `focus-visible:ring-accent-primary` ne résolvait à aucune couleur du
    // preset : la cellule était atteignable au clavier et sans indicateur
    // (WCAG 2.4.7). L'anneau maison est la seule forme admise.
    renderPage();
    await waitFor(() => expect(screen.getByText('Bronze Bob')).toBeInTheDocument());
    const cell = screen.getByRole('button', { name: /view loyalty history for Bronze Bob/i });
    expect(cell.className).toContain('focus-visible:outline-gold');
    expect(cell.className).not.toContain('accent-primary');
  });

  it('shows action buttons gated by permission', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Bronze Bob')).toBeInTheDocument());
    // The mocked authStore grants all required perms (see vi.mock above), so the
    // "New member" entry must be visible. Regressions in the permission wiring
    // remove the trigger entirely → this test catches them.
    expect(screen.getByRole('button', { name: /new member/i })).toBeInTheDocument();
  });

  it('ouvre le menu partagé : vrai menu clavier, hors du tableau, fermé par Échap', async () => {
    // Audit Sales 2026-11-21 : le panneau local, rendu DANS la cellule, était
    // rogné par le conteneur du tableau sur les dernières lignes et ne se
    // fermait ni par Échap ni au clic extérieur. La page prend désormais le
    // menu partagé (RowActionsMenu), qui implémente le patron APG complet.
    renderPage();
    await waitFor(() => expect(screen.getByText('Bronze Bob')).toBeInTheDocument());

    const trigger = screen.getByRole('button', { name: 'Actions for Bronze Bob' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    const menu = screen.getByRole('menu', { name: 'Actions for Bronze Bob' });
    // Le panneau vit hors du tableau : aucun conteneur ne peut le rogner.
    expect(menu.closest('table')).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'View history' })).toHaveFocus();
    expect(within(menu).getByRole('menuitem', { name: 'Adjust points' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();

    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });
});
