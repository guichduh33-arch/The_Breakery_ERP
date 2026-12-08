// ADR-058, lot L3 — l'interrupteur « Morning Delight combo » de la page
// d'édition ne doit pas effacer la saisie non enregistrée du formulaire : ni
// sa mise à jour du cache, ni un rechargement du détail ne réhydratent le
// brouillon une seconde fois.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ComboBuilderPage from '../components/ComboBuilderPage.js';

const state = vi.hoisted(() => ({ rpc: vi.fn(), detailReads: 0 }));

const COMBO_ROW = {
  id: 'cb-1', sku: 'CMB-1', name: 'Morning Delight', description: null, image_url: null, category_id: 'cat-1',
  combo_base_price: 45000, retail_price: 45000, combo_display_order: 0, is_active: true, visible_on_pos: true,
  is_delight_combo: false, combo_groups: [],
};

vi.mock('@/lib/supabase.js', () => {
  function chain(table: string) {
    const c: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'neq', 'not', 'filter', 'limit']) c[m] = () => c;
    c.order = () => Promise.resolve({
      data: table === 'categories'
        ? [{ id: 'cat-1', name: 'Bundles', slug: 'bundles', sort_order: 1, is_active: true, dispatch_station: 'none',
          kds_station: 'expo', show_in_pos: true, category_type: 'finished' }]
        : [],
      error: null,
    });
    c.maybeSingle = () => {
      state.detailReads += 1;
      return Promise.resolve({ data: table === 'products' ? COMBO_ROW : null, error: null });
    };
    return c;
  }
  return { supabase: { from: (t: string) => chain(t), rpc: state.rpc } };
});
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'owner', role_code: 'SUPER_ADMIN' }, hasPermission: () => true }),
}));
vi.mock('../hooks/useUpsertCombo.js', () => ({ useUpsertCombo: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('../hooks/useDeleteCombo.js', () => ({ useDeleteCombo: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/backoffice/products/combos/cb-1/edit']}>
        <Routes>
          <Route path="/backoffice/products/combos/:comboId/edit" element={<ComboBuilderPage mode="edit" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  state.detailReads = 0;
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: { is_delight_combo: true, changed: true }, error: null });
});

describe('ComboBuilderPage — Morning Delight switch', () => {
  it('keeps unsaved edits when the owner toggles the switch, and after a reload of the combo', async () => {
    const client = mount();
    const name = await screen.findByDisplayValue('Morning Delight');
    fireEvent.change(name, { target: { value: 'Morning Delight (draft)' } });
    fireEvent.change(screen.getByTestId('combo-base-price'), { target: { value: '52000' } });

    const toggle = screen.getByRole('switch', { name: 'Morning Delight combo' });
    fireEvent.click(toggle);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('set_delight_combo_v1', { p_combo_id: 'cb-1', p_is_delight: true }));
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(screen.getByTestId('combo-name')).toHaveValue('Morning Delight (draft)');
    expect(screen.getByTestId('combo-base-price')).toHaveValue(52000);

    // Un rechargement du détail (retour sur l'onglet, autre invalidation) ne
    // réhydrate pas le brouillon non plus.
    const readsBefore = state.detailReads;
    await act(async () => { await client.invalidateQueries({ queryKey: ['combos', 'detail', 'cb-1'] }); });
    await waitFor(() => expect(state.detailReads).toBeGreaterThan(readsBefore));
    expect(screen.getByTestId('combo-name')).toHaveValue('Morning Delight (draft)');
    expect(screen.getByTestId('combo-base-price')).toHaveValue(52000);
  });
});
