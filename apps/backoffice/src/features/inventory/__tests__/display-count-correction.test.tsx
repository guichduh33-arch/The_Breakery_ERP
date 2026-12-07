// ADR-058, lot L3 — correction du comptage par le propriétaire
// (correct_display_day_count_v3) : tous les produits de la dernière révision,
// motif d'au moins 3 caractères, clé d'idempotence stable entre deux
// tentatives d'un même envoi, déclarations montrées sans être modifiées.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DisplayDayReviewPanel } from '../components/DisplayDayReviewPanel.js';
import { reviewPayload } from './displayReviewFixture.js';

const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({
    user: { id: 'owner', role_code: 'SUPER_ADMIN' }, hasPermission: () => false,
  }),
}));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let correction: { data: unknown; error: unknown } = { data: { closing_id: 'closing-3', revision: 3 }, error: null };

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><DisplayDayReviewPanel /></QueryClientProvider>);
}

async function openForm() {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Correct this count' }));
  return screen.getByTestId('display-count-correction');
}

function correctionCalls() {
  return state.rpc.mock.calls.filter(([fn]) => fn === 'correct_display_day_count_v3');
}

beforeEach(() => {
  correction = { data: { closing_id: 'closing-3', revision: 3 }, error: null };
  state.rpc.mockReset();
  state.rpc.mockImplementation((fn: string) => Promise.resolve(
    fn === 'get_display_day_review_v1' ? { data: reviewPayload(), error: null } : correction));
});

describe('Owner correction of a display count', () => {
  it('prefills the current remaining and shows the declared losses beside it', async () => {
    await openForm();
    expect(screen.getByLabelText('Croissant')).toHaveValue(10);
    expect(screen.getByLabelText('Sausage Roll')).toHaveValue(4);
    expect(screen.getByText('Missing 3 pcs (pending approval)')).toBeInTheDocument();
    expect(screen.getByText('Rule loss 4 pcs (approved)')).toBeInTheDocument();
    expect(screen.getByText(/Declared losses are not changed/)).toBeInTheDocument();
  });

  it('requires a change and a reason of at least 3 characters before sending', async () => {
    await openForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Change at least one remaining quantity.');
    fireEvent.change(screen.getByLabelText('Croissant'), { target: { value: '11' } });
    fireEvent.change(screen.getByLabelText('Correction reason'), { target: { value: 'ok' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 3 characters');
    expect(correctionCalls()).toHaveLength(0);
  });

  it('sends every product of the latest revision with the reason and an idempotency key', async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText('Croissant'), { target: { value: '11' } });
    fireEvent.change(screen.getByLabelText('Correction reason'), { target: { value: '  Recounted the freezer tray ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(correctionCalls()).toHaveLength(1));
    const { p_idempotency_key: key, ...args } = correctionCalls()[0]![1] as Record<string, unknown>;
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(args).toEqual({
      p_closing_id: 'closing-2',
      p_counts: [
        { product_id: 'croissant', remaining_qty: 11 },
        { product_id: 'sausage', remaining_qty: 4 },
        { product_id: 'cheesecake', remaining_qty: 3 },
      ],
      p_reason: 'Recounted the freezer tray',
    });
    await waitFor(() => expect(screen.queryByTestId('display-count-correction')).not.toBeInTheDocument());
  });

  it('keeps the same idempotency key when the owner retries after a refusal, and translates it', async () => {
    correction = { data: null, error: { message: 'reserve_already_used', code: 'P0001', details: '' } };
    await openForm();
    fireEvent.change(screen.getByLabelText('Croissant'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Correction reason'), { target: { value: 'Recount' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already sold or expired/);
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(correctionCalls()).toHaveLength(2));
    const [first, second] = correctionCalls().map(([, a]) => (a as { p_idempotency_key: string }).p_idempotency_key);
    expect(second).toBe(first);
  });

  it('refuses a negative remaining quantity without calling the server', async () => {
    await openForm();
    fireEvent.change(screen.getByLabelText('Croissant'), { target: { value: '-1' } });
    fireEvent.change(screen.getByLabelText('Correction reason'), { target: { value: 'Recount' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('zero or more');
    expect(correctionCalls()).toHaveLength(0);
  });
});
