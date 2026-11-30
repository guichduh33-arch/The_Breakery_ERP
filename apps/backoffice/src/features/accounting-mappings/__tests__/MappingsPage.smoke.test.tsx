// apps/backoffice/src/features/accounting-mappings/__tests__/MappingsPage.smoke.test.tsx
// Session 13 / Phase 6.C — smoke test for the accounting mappings admin page.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import MappingsPage from '@/pages/accounting/MappingsPage.js';

const currentPerms = new Set<string>(['accounting.read', 'accounting.mapping.update']);

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: (p: string) => currentPerms.has(p) }),
}));

// Lot F8-04 : la lecture des mappings peut échouer (erreur ≠ vide).
let MAPPINGS_ERROR: { message: string } | null = null;

const MOCK_ROWS = [
  {
    mapping_key:  'SALE_POS_REVENUE',
    account_code: '4100',
    description:  'POS sale revenue → CR Sales Revenue',
    is_active:    true,
    updated_at:   '2026-05-14T00:00:00Z',
    accounts:     { name: 'Sales Revenue', is_postable: true, is_active: true },
  },
  {
    mapping_key:  'SALE_PAYMENT_CASH',
    account_code: '1110',
    description:  'Sale payment via cash → DR Cash on Hand',
    is_active:    true,
    updated_at:   '2026-05-14T00:00:00Z',
    accounts:     { name: 'Cash on Hand', is_postable: true, is_active: true },
  },
];

// Mock chain that returns itself for any builder method and resolves on
// `order()` with the right shape per table. `useMappings` uses
// `from('accounting_mappings').select(...).order(...)`. `usePostableAccounts`
// uses `from('accounts').select(...).eq().eq().is().order(...)`.
vi.mock('@/lib/supabase.js', () => {
  function buildChain(table: string) {
    type Resolver = () => Promise<{ data: unknown; error: { message: string } | null }>;
    const resolve: Resolver =
      table === 'accounts'
        ? () => Promise.resolve({ data: [], error: null })
        : () => Promise.resolve(MAPPINGS_ERROR === null
          ? { data: MOCK_ROWS, error: null }
          : { data: null, error: MAPPINGS_ERROR });
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq:     () => chain,
      is:     () => chain,
      order:  resolve,
    };
    return chain;
  }
  return {
    supabase: {
      from: (t: string) => buildChain(t),
      rpc:  () => Promise.resolve({ data: null, error: null }),
    },
  };
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      {/* Lot F4-02 : le fil d'Ariane dérivé du menu lit l'adresse courante. */}
      <MemoryRouter initialEntries={['/backoffice/accounting/mappings']}>
        <MappingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('MappingsPage (smoke)', () => {
  beforeEach(() => {
    currentPerms.clear();
    currentPerms.add('accounting.read');
    currentPerms.add('accounting.mapping.update');
    MAPPINGS_ERROR = null;
  });

  // Lot F8-04 (audit Finance 2026-11-30) : un échec est un bandeau avec
  // « Try again », jamais une table vide ni un rouge nu sans issue.
  it('shows the error banner with a retry, never the empty table, on a load failure', async () => {
    MAPPINGS_ERROR = { message: 'permission denied for table accounting_mappings' };
    renderPage();
    const banner = await screen.findByTestId('mappings-error');
    expect(banner).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText('No mappings configured yet.')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mappings-count')).not.toBeInTheDocument();
  });

  it('keeps the table footer with its count once rows are loaded', async () => {
    renderPage();
    expect(await screen.findByTestId('mappings-count')).toHaveTextContent('2 mappings');
  });

  it('renders heading + table rows for each mapping_key', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Account mappings', level: 1 })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText('SALE_POS_REVENUE').length).toBeGreaterThan(0);
      expect(screen.getAllByText('SALE_PAYMENT_CASH').length).toBeGreaterThan(0);
    });
  });

  it('hides Edit button when accounting.mapping.update is missing', async () => {
    currentPerms.delete('accounting.mapping.update');
    renderPage();
    await waitFor(() => {
      expect(screen.getAllByText('SALE_POS_REVENUE').length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
  });

  it('blocks page when accounting.read is missing', () => {
    currentPerms.clear();
    renderPage();
    expect(screen.getByText(/do not have permission/i)).toBeInTheDocument();
  });
});
