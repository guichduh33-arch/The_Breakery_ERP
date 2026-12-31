// ADR-079 — pièces en trop de la vitrine, page du propriétaire.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DisplaySurplusSection } from '../components/DisplaySurplusSection.js';

const rpc = vi.hoisted(() => vi.fn());
const state = vi.hoisted((): { role: string; reply: { data: unknown; error: unknown } } => (
  { role: 'SUPER_ADMIN', reply: { data: null, error: null } }));
const snapshot = { expires_at: Math.floor(Date.now() / 1000) + 1800 };
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: (fn: string, args: unknown) => {
  rpc(fn, args);
  return { abortSignal: () => Promise.resolve(state.reply) };
} } }));
vi.mock('@/stores/authStore.js', () => ({ useAuthStore: (sel: (s: unknown) => unknown) =>
  sel({ isAuthenticated: true, authSnapshot: snapshot, user: { id: 'u', role_code: state.role } }) }));

const almond = { business_day: '2026-12-28', product_id: 'a', product_name: 'Croissant Almond', unit: 'pcs', expected_qty: -14, counted_qty: 1, surplus_qty: 15 };
const reply = (rows: unknown[], week = false, counted = 1) => {
  state.reply = { data: { day: '2026-12-28', week, counted_days: counted, rows }, error: null };
};
function mount(week = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><DisplaySurplusSection day="2026-12-28" week={week} /></QueryClientProvider>);
}
beforeEach(() => { rpc.mockClear(); state.role = 'SUPER_ADMIN'; });

describe('Extra pieces on display', () => {
  it('shows expected, counted and extra pieces to the owner', async () => {
    reply([almond]);
    mount();
    const row = (await screen.findByRole('rowheader', { name: 'Croissant Almond' })).closest('tr');
    expect([...(row?.querySelectorAll('td') ?? [])].map((c) => c.textContent)).toEqual(['-14 pcs', '1 pcs', '15 pcs']);
    expect(rpc).toHaveBeenCalledWith('controls_display_surplus_v1', { p_day: '2026-12-28', p_week: false });
  });
  it('adds the day and the number of counted days in the weekly view', async () => {
    reply([almond], true, 2);
    mount(true);
    expect(await screen.findByRole('columnheader', { name: 'Day' })).toBeInTheDocument();
    expect(screen.getByText('2 of 7 days counted.')).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('controls_display_surplus_v1', { p_day: '2026-12-28', p_week: true });
  });
  it('separates no extra pieces from no count', async () => {
    reply([]);
    mount();
    expect(await screen.findByText('No extra pieces.')).toBeInTheDocument();
  });
  it('says when the day was not counted', async () => {
    reply([], false, 0);
    mount();
    expect(await screen.findByText('No display count was recorded for this day.')).toBeInTheDocument();
  });
  it.each([
    ['a refusal', { data: null, error: { message: 'super_admin_only' } }, 'Only the owner can use the controls page.'],
    ['an unreadable answer', { data: { day: '2026-12-28', week: false, counted_days: 1, rows: [{}] }, error: null }, 'The extra pieces could not be loaded. Try again.'],
  ])('shows an error on %s, never an empty list', async (_name, answer, text) => {
    state.reply = answer;
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.queryByText('No extra pieces.')).not.toBeInTheDocument();
  });
  it('asks nothing for another role', () => {
    state.role = 'ADMIN';
    mount();
    expect(rpc).not.toHaveBeenCalled();
  });
});
