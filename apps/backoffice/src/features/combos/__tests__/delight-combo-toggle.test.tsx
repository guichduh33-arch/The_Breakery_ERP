// ADR-058, lot L3 — drapeau « Morning Delight combo » : propriétaire seul,
// enregistré par set_delight_combo_v1, refus serveur traduit.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DelightComboToggle } from '../components/DelightComboToggle.js';

const state = vi.hoisted(() => ({ role: 'SUPER_ADMIN', rpc: vi.fn() }));
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'profile', role_code: state.role } }),
}));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function mount(isDelight = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(['combos', 'detail', 'combo-1'], { combo_product_id: 'combo-1', name: 'Morning Delight', is_delight_combo: isDelight });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(<QueryClientProvider client={client}><DelightComboToggle comboId="combo-1" isDelight={isDelight} /></QueryClientProvider>);
  return { client, invalidate };
}

beforeEach(() => {
  state.role = 'SUPER_ADMIN';
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: { is_delight_combo: true, changed: true }, error: null });
});

describe('DelightComboToggle', () => {
  it('explains the reserve and stays read-only for a non-owner', () => {
    state.role = 'MANAGER';
    mount(true);
    const toggle = screen.getByRole('switch', { name: 'Morning Delight combo' });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(/come from the Morning Delight reserve/)).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it('lets the owner turn it on through the RPC', async () => {
    const { client, invalidate } = mount(false);
    fireEvent.click(screen.getByRole('switch', { name: 'Morning Delight combo' }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('set_delight_combo_v1', { p_combo_id: 'combo-1', p_is_delight: true }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Morning Delight combo' })).toHaveAttribute('aria-checked', 'true'));
    // Seul le drapeau change dans le cache du détail ; aucun refetch qui
    // ramènerait le combo enregistré par-dessus une saisie en cours.
    expect(client.getQueryData(['combos', 'detail', 'combo-1'])).toEqual(
      { combo_product_id: 'combo-1', name: 'Morning Delight', is_delight_combo: true });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('keeps the previous state and shows a readable refusal', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'not_combo', code: 'P0001', details: '' } });
    mount(false);
    fireEvent.click(screen.getByRole('switch', { name: 'Morning Delight combo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only a combo can be a Morning Delight combo.');
    expect(screen.getByRole('switch', { name: 'Morning Delight combo' })).toHaveAttribute('aria-checked', 'false');
  });
});
