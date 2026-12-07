// ADR-058, lot L3 — réglages de vitrine de la fiche produit : lecture seule
// hors propriétaire, enregistrement par set_product_display_settings_v1 avec
// les valeurs d'enum, durée vide = NULL, refus serveur traduit.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DisplaySettingsCard } from '../components/DisplaySettingsCard.js';
import type { ProductDisplaySettings } from '../displaySettings.js';

const state = vi.hoisted(() => ({ role: 'SUPER_ADMIN', rpc: vi.fn() }));
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 'profile', role_code: state.role } }),
}));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const settings: ProductDisplaySettings = { day_end_rule: 'keep', max_age_hours: 78, feed: 'production', count_mode: 'required' };

function mount(s: ProductDisplaySettings | null = settings) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(<QueryClientProvider client={client}><DisplaySettingsCard productId="p1" settings={s ?? undefined} /></QueryClientProvider>);
  return { invalidate };
}

beforeEach(() => {
  state.role = 'SUPER_ADMIN';
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: { changed: true }, error: null });
});

describe('DisplaySettingsCard', () => {
  it('shows the current settings read-only to a non-owner, without a save button', () => {
    state.role = 'ADMIN';
    mount();
    expect(screen.getByLabelText('Day-end rule')).toBeDisabled();
    expect(screen.getByLabelText('Day-end rule')).toHaveValue('keep');
    expect(screen.getByLabelText('Maximum age on display (hours)')).toHaveValue(78);
    expect(screen.getByLabelText('Display feed')).toBeDisabled();
    expect(screen.getByLabelText('Evening count')).toBeDisabled();
    expect(screen.getByText(/Only the owner can change these settings/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save display settings' })).not.toBeInTheDocument();
  });

  it('offers every enum value of each setting', () => {
    mount();
    const values = (label: string) => Array.from(screen.getByLabelText<HTMLSelectElement>(label).options).map((o) => o.value);
    expect(values('Day-end rule')).toEqual(['keep', 'discard', 'freeze', 'delight_reserve']);
    expect(values('Display feed')).toEqual(['production', 'manual']);
    expect(values('Evening count')).toEqual(['required', 'optional', 'excluded']);
  });

  it('saves the owner’s settings through the RPC, a blank age as null', async () => {
    const { invalidate } = mount();
    const save = screen.getByRole('button', { name: 'Save display settings' });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Day-end rule'), { target: { value: 'delight_reserve' } });
    fireEvent.change(screen.getByLabelText('Maximum age on display (hours)'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Display feed'), { target: { value: 'manual' } });
    fireEvent.change(screen.getByLabelText('Evening count'), { target: { value: 'optional' } });
    expect(screen.getByText(/moves to the next day.s Morning Delight reserve/)).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('set_product_display_settings_v1', {
      p_product_id: 'p1', p_day_end_rule: 'delight_reserve', p_max_age_hours: null, p_feed: 'manual', p_count_mode: 'optional',
    }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['products', 'detail', 'p1'] }));
  });

  it('refuses a maximum age that is not a whole number of hours, without calling the server', () => {
    mount();
    fireEvent.change(screen.getByLabelText('Maximum age on display (hours)'), { target: { value: '2.5' } });
    expect(screen.getByLabelText('Maximum age on display (hours)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save display settings' })).toBeDisabled();
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['owner_required', 'Only the owner can do this.'],
    ['not_display_item', /not a display-case item/],
    ['invalid_display_max_age', /whole number of hours/],
  ])('translates the server refusal %s', async (code, expected) => {
    state.rpc.mockResolvedValue({ data: null, error: { message: code, code: 'P0003', details: '' } });
    mount();
    fireEvent.change(screen.getByLabelText('Display feed'), { target: { value: 'manual' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save display settings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(expected);
    expect(screen.getByRole('alert')).not.toHaveTextContent(code);
  });

  it('says so when the settings could not be read, rather than inventing defaults', () => {
    mount(null);
    expect(screen.getByText('Display settings could not be read for this product.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Day-end rule')).not.toBeInTheDocument();
  });
});
