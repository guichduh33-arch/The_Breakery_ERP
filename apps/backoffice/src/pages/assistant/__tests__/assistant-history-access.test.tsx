// ADR-071 décision 4 — l'historique de l'assistant est lisible par le super
// admin SEUL : un ADMIN qui porte toutes les permissions est refusé à la route,
// sans aucun appel de RPC (le refus 42501 du serveur reste la seconde ligne).
// Le lien de menu suit la même règle.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet } from 'react-router-dom';
import { NAV_DOMAINS, flattenDestinations, visibleDomains } from '@/layouts/nav.js';

const state = vi.hoisted(() => {
  const user: { id: string; role_code: string | undefined } = { id: 'profile-owner', role_code: 'ADMIN' };
  return {
    isAuthenticated: true,
    user,
    hasPermission: vi.fn((_code: string) => true),
    rpc: vi.fn((_fn: string, _args: unknown): Promise<{ data: unknown; error: unknown }> =>
      Promise.resolve({ data: [], error: null })),
  };
});
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (selector: (s: typeof state) => unknown) => selector(state),
}));
vi.mock('@/layouts/BackofficeLayout.js', () => ({
  BackofficeLayout: () => <div><nav data-testid="shell-nav" /><Outlet /></div>,
}));
vi.mock('@/lib/supabase.js', () => ({
  supabase: { rpc: (fn: string, args: unknown) => state.rpc(fn, args) },
}));
import { AppRoutes } from '@/routes/index.js';

function openHistory() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/backoffice/assistant-history']}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const historyCalls = () => state.rpc.mock.calls.filter(([fn]) => fn.includes('staff_assistant')).length;

beforeEach(() => {
  vi.clearAllMocks();
  state.hasPermission.mockReturnValue(true);
});
afterEach(cleanup);

describe('assistant history route access', () => {
  it.each(['ADMIN', 'MANAGER', 'CASHIER', undefined])('denies role %s even with every permission, with no RPC call', async (role) => {
    state.user.role_code = role;
    openHistory();
    expect(await screen.findByTestId('route-denied')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Assistant history', level: 1 })).toBeNull();
    expect(historyCalls()).toBe(0);
  });

  it('lets the owner mount the page and reads the conversations', async () => {
    state.user.role_code = 'SUPER_ADMIN';
    openHistory();
    expect(await screen.findByRole('heading', { name: 'Assistant history', level: 1 }, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.queryByTestId('route-denied')).toBeNull();
    await waitFor(() => { expect(historyCalls()).toBeGreaterThan(0); });
  });
});

describe('assistant history menu link', () => {
  const links = (role?: string) =>
    flattenDestinations(visibleDomains(NAV_DOMAINS, () => true, role)).map((d) => d.to);

  it('shows the link to the owner only', () => {
    expect(links('SUPER_ADMIN')).toContain('/backoffice/assistant-history');
    expect(links('ADMIN')).not.toContain('/backoffice/assistant-history');
    expect(links('MANAGER')).not.toContain('/backoffice/assistant-history');
    expect(links()).not.toContain('/backoffice/assistant-history');
  });
});
