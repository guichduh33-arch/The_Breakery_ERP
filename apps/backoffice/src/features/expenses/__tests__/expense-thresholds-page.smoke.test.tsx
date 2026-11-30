// apps/backoffice/src/features/expenses/__tests__/expense-thresholds-page.smoke.test.tsx
// S28 — wave 6.A — smoke tests for ExpenseThresholdsPage (3 asserts).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ExpenseThresholdsPage from '@/features/settings/expense-thresholds/ExpenseThresholdsPage.js';

// ── Mock data ────────────────────────────────────────────────────────────────
const mockData = [
  {
    id: 't1',
    category_id: null,
    category_name: null,
    amount_min: 0,
    amount_max: 100000,
    steps: [],
    created_at: '',
    updated_at: '',
  },
  {
    id: 't2',
    category_id: null,
    category_name: null,
    amount_min: 100000,
    amount_max: 1000000,
    steps: [{ role_codes: ['MANAGER'], label: 'Manager' }],
    created_at: '',
    updated_at: '',
  },
];

const mockSetMutateAsync  = vi.fn().mockResolvedValue(undefined);
const mockDeleteMutateAsync = vi.fn().mockResolvedValue(true);

// ── Hooks mocks ──────────────────────────────────────────────────────────────
// Lot F8-04 : l'état de la requête est modifiable par test (erreur ≠ vide).
interface ListValue { data: unknown; isLoading: boolean; isError: boolean; error: Error | null }
const listState = vi.hoisted(() => {
  const value: ListValue = { data: undefined, isLoading: false, isError: false, error: null };
  return { value, refetch: vi.fn() };
});
const confirmSpy = vi.fn();
vi.mock('@/features/settings/expense-thresholds/hooks/useExpenseThresholds.js', () => ({
  useExpenseThresholds: () => ({ ...listState.value, refetch: listState.refetch }),
}));

vi.mock('@/features/settings/expense-thresholds/hooks/useSetExpenseThreshold.js', () => ({
  useSetExpenseThreshold: () => ({
    mutateAsync: mockSetMutateAsync,
    isPending: false,
    error: null,
    isError: false,
  }),
}));

// Revue F8 : l'échec de suppression est modifiable par test (T5).
const deleteState = vi.hoisted(() => ({ isError: false, error: null as Error | null }));
vi.mock('@/features/settings/expense-thresholds/hooks/useDeleteExpenseThreshold.js', () => ({
  useDeleteExpenseThreshold: () => ({
    mutateAsync: mockDeleteMutateAsync,
    isPending: false,
    error: deleteState.error,
    isError: deleteState.isError,
  }),
}));

vi.mock('@/features/expenses/hooks/useExpensesList.js', () => ({
  useExpenseCategories: () => ({ data: [{ id: 'c1', name: 'Rent', code: 'RENT', is_active: true }] }),
}));

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (selector: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    selector({ hasPermission: () => true }),
}));

// ── Helpers ──────────────────────────────────────────────────────────────────
function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ExpenseThresholdsPage />
    </QueryClientProvider>,
  );
}

// ── Tests ────────────────────────────────────────────────────────────────────
describe('ExpenseThresholdsPage smoke', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listState.value = { data: mockData, isLoading: false, isError: false, error: null };
    deleteState.isError = false;
    deleteState.error = null;
    confirmSpy.mockReset().mockReturnValue(true);
    window.confirm = confirmSpy;
  });

  it('T1 renders default rows', () => {
    renderPage();
    expect(screen.getByTestId('threshold-row-t1')).toBeInTheDocument();
    expect(screen.getByTestId('threshold-row-t2')).toBeInTheDocument();
  });

  it('T2 opens form dialog from "New threshold" button', () => {
    renderPage();
    fireEvent.click(screen.getByTestId('new-threshold-btn'));
    expect(screen.getByTestId('threshold-form-title')).toHaveTextContent('New threshold');
  });

  // Lot F8-08 : la suppression passe par un dialogue de l'application, jamais
  // par `window.confirm` ; rien n'est supprimé avant la confirmation.
  it('T3 delete row asks in a dialog, then calls mutateAsync with the right id', async () => {
    renderPage();
    fireEvent.click(screen.getByTestId('delete-threshold-t1'));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(mockDeleteMutateAsync).not.toHaveBeenCalled();
    expect(screen.getByTestId('delete-threshold-dialog')).toHaveTextContent('Rp 0 – Rp 100.000');
    fireEvent.click(screen.getByTestId('delete-threshold-confirm'));
    await waitFor(() => expect(mockDeleteMutateAsync).toHaveBeenCalledWith('t1'));
  });

  // Revue F8 : un échec de suppression se lit DANS le dialogue ouvert, pas
  // derrière la surcouche ; la page ne double pas l'alerte.
  it('T5 a failed delete shows its error inside the open dialog', () => {
    deleteState.isError = true;
    deleteState.error = new Error('forbidden');
    renderPage();
    expect(screen.getByTestId('delete-threshold-error')).toHaveTextContent('forbidden');
    fireEvent.click(screen.getByTestId('delete-threshold-t1'));
    expect(screen.getByTestId('delete-threshold-dialog-error')).toHaveTextContent('forbidden');
    expect(screen.getByTestId('delete-threshold-dialog-error')).toHaveAttribute('role', 'alert');
    expect(screen.queryByTestId('delete-threshold-error')).not.toBeInTheDocument();
  });

  it('T4 a load failure shows the error banner, never the empty state', () => {
    listState.value = { data: undefined, isLoading: false, isError: true, error: new Error('permission denied') };
    renderPage();
    expect(screen.getByTestId('threshold-list-error')).toHaveAttribute('role', 'alert');
    expect(screen.queryByTestId('threshold-empty')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(listState.refetch).toHaveBeenCalled();
  });

  it('T5 an answered, empty list shows the empty state', () => {
    listState.value = { data: [], isLoading: false, isError: false, error: null };
    renderPage();
    expect(screen.getByTestId('threshold-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('threshold-list-error')).not.toBeInTheDocument();
  });
});
