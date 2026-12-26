// apps/backoffice/src/routes/__tests__/controls-access.test.tsx
//
// ADR-060 décision 1 — la page Contrôles est réservée au RÔLE SUPER_ADMIN :
// les contrôles surveillent aussi les managers. Un ADMIN qui porte toutes les
// permissions est refusé, sans aucun appel de RPC (la garde serveur P0003 reste
// la seconde ligne). Le lien de menu suit la même règle.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Outlet } from 'react-router-dom';
import { NAV_DOMAINS, flattenDestinations, visibleDomains } from '@/layouts/nav.js';

const ownerSnapshot = { expires_at: Math.floor(Date.now() / 1000) + 1800 };
const state = vi.hoisted(() => {
  const user: { id: string; role_code: string | undefined } = { id: 'synthetic', role_code: 'ADMIN' };
  return {
    isAuthenticated: true,
    user,
    hasPermission: vi.fn((_code: string) => true),
    rpc: vi.fn((_fn: string, _args: unknown): Promise<{ data: unknown; error: unknown }> =>
      Promise.resolve({ data: null, error: null })),
  };
});
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (selector: (s: typeof state & { authSnapshot: typeof ownerSnapshot }) => unknown) => selector({ ...state, authSnapshot: ownerSnapshot }),
}));
vi.mock('@/layouts/BackofficeLayout.js', () => ({
  BackofficeLayout: () => <div><nav data-testid="shell-nav" /><Outlet /></div>,
}));
vi.mock('@/lib/supabase.js', () => ({
  supabase: { rpc: (fn: string, args: unknown) => {
    const result = state.rpc(fn, args);
    return Object.assign(result, { abortSignal: () => result });
  } },
}));
import { AppRoutes } from '@/routes/index.js';

function openControls() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/backoffice/controls']}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function controlCalls(): number {
  return state.rpc.mock.calls.filter(([fn]) => fn.startsWith('controls_')).length;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.hasPermission.mockReturnValue(true);
  state.rpc.mockImplementation((fn: string) => Promise.resolve({
    data: fn === 'controls_register_v1' ? { day: '2026-12-07', findings: [] } : null,
    error: null,
  }));
});
afterEach(cleanup);

describe('controls route access', () => {
  it.each(['ADMIN', 'MANAGER', 'CASHIER', undefined])('denies role %s even with every permission, with no RPC call', async (role) => {
    state.user.role_code = role;
    openControls();
    expect(await screen.findByTestId('route-denied')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Risk & Exceptions', level: 1 })).toBeNull();
    expect(controlCalls()).toBe(0);
  });

  it('lets the owner mount the page and runs the daily controls', async () => {
    state.user.role_code = 'SUPER_ADMIN';
    openControls();
    expect(await screen.findByRole('heading', { name: 'Risk & Exceptions', level: 1 }, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.queryByTestId('route-denied')).toBeNull();
    await waitFor(() => { expect(controlCalls()).toBeGreaterThan(0); });
  });
});

describe('controls menu link', () => {
  const links = (role?: string) =>
    flattenDestinations(visibleDomains(NAV_DOMAINS, () => true, role)).map((d) => d.to);

  it('shows the link to the owner only', () => {
    expect(links('SUPER_ADMIN')).toContain('/backoffice/controls');
    expect(links('ADMIN')).not.toContain('/backoffice/controls');
    expect(links('MANAGER')).not.toContain('/backoffice/controls');
    expect(links()).not.toContain('/backoffice/controls');
  });
});
