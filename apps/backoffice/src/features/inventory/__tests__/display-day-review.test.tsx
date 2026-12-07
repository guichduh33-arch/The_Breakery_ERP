// ADR-058, lot L3 — revue du comptage de vitrine sur get_display_day_review_v1 :
// droit de lecture (propriétaire ou reports.inventory.read), en-tête,
// tableau par produit aux colonnes numériques alignées, réserve Delight et
// manques de rejeu, gestes réservés au propriétaire.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DisplayDayReviewPanel } from '../components/DisplayDayReviewPanel.js';
import { reviewPayload } from './displayReviewFixture.js';

const state = vi.hoisted(() => ({ role: 'SUPER_ADMIN', perms: [] as string[], rpc: vi.fn() }));
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({
    user: { id: 'profile', role_code: state.role },
    hasPermission: (code: string) => state.perms.includes(code),
  }),
}));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><DisplayDayReviewPanel /></QueryClientProvider>);
}

beforeEach(() => {
  state.role = 'SUPER_ADMIN';
  state.perms = [];
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: reviewPayload(), error: null });
});

describe('Display count review', () => {
  it('neither requests nor renders the review without the owner role or reports.inventory.read', async () => {
    state.role = 'CASHIER';
    mount();
    await waitFor(() => expect(state.rpc).not.toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Display count review' })).not.toBeInTheDocument();
  });

  it('lets a stock reader see the review, without the owner gestures', async () => {
    state.role = 'MANAGER';
    state.perms = ['reports.inventory.read'];
    mount();
    expect(await screen.findByText('Croissant')).toBeInTheDocument();
    const [fn, args] = state.rpc.mock.calls[0] as [string, { p_business_day: string }];
    expect(fn).toBe('get_display_day_review_v1');
    expect(args.p_business_day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.queryByRole('button', { name: 'Correct this count' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activate end-of-day count' })).not.toBeInTheDocument();
    expect(screen.getByText(/Only the owner can activate it/)).toBeInTheDocument();
  });

  it('shows the count header: author, revision, correction and completeness', async () => {
    mount();
    const header = await screen.findByTestId('display-count-header');
    expect(header).toHaveTextContent('Counted by Ayu');
    expect(header).toHaveTextContent('Revision 2');
    expect(header).toHaveTextContent(/corrected/);
    expect(header).toHaveTextContent('Count incomplete');
    expect(screen.getByText(/Tray found/)).toBeInTheDocument();
  });

  it('lists one row per product with right-aligned tabular quantities, rule losses, remarks and declarations', async () => {
    mount();
    const row = (await screen.findByRole('rowheader', { name: 'Croissant' })).closest('tr')!;
    const cells = within(row).getAllByRole('cell');
    // Règle, attendu, compté, corrigé, manquant, perte de règle, remarque, déclarations.
    expect(cells[0]).toHaveTextContent('Put in the freezer');
    expect(cells.slice(1, 5).map((c) => c.textContent)).toEqual(['12 pcs', '9 pcs', '10 pcs', '2 pcs']);
    for (const cell of cells.slice(1, 5)) expect(cell).toHaveClass('text-right', 'tabular-nums');
    expect(cells[6]).toHaveTextContent('Damaged · Dropped tray');
    expect(cells[6]).toHaveTextContent('Ayu');
    expect(cells[7]).toHaveTextContent('Missing pieces: Pending approval');

    const sausage = screen.getByRole('rowheader', { name: 'Sausage Roll' }).closest('tr')!;
    expect(within(sausage).getAllByRole('cell')[5]).toHaveTextContent('4 pcs');
    expect(within(sausage).getAllByRole('cell')[5]).toHaveTextContent('Leftover');
    expect(within(sausage).getAllByRole('cell')[7]).toHaveTextContent('Rule loss: Approved');

    const cheesecake = screen.getByRole('rowheader', { name: /Lemon cheesecake/ }).closest('tr')!;
    expect(cheesecake).toHaveTextContent('Optional count');
    expect(within(cheesecake).getAllByRole('cell')[6]).toHaveTextContent('Remark missing');
  });

  it('shows the Morning Delight reserve and the offline replay shortfalls', async () => {
    mount();
    const created = await screen.findByRole('table', { name: /reserve created by this count for 2026-12-07/ });
    expect(within(created).getByRole('rowheader', { name: 'Croissant Almond' })).toBeInTheDocument();
    expect(within(created).getAllByRole('cell').map((c) => c.textContent)).toEqual(['6', '2', '0', '4']);
    expect(screen.getByText('There was no Morning Delight reserve on this day.')).toBeInTheDocument();
    const shortfalls = screen.getByRole('table', { name: /Offline sales replayed/ });
    expect(shortfalls).toHaveTextContent('ORD-0042');
    expect(within(shortfalls).getAllByRole('cell').at(-1)).toHaveTextContent('1');
  });

  it('says when no count was recorded and still shows the reserve of the day', async () => {
    state.rpc.mockResolvedValue({ data: reviewPayload({ closing: null, items: [] }), error: null });
    mount();
    expect(await screen.findByText('No display count recorded for this day.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Correct this count' })).not.toBeInTheDocument();
    expect(screen.getByText('Offline replay shortfalls')).toBeInTheDocument();
  });

  it('reloads the review for the chosen business day', async () => {
    mount();
    await screen.findByText('Croissant');
    fireEvent.change(screen.getByLabelText('Business day'), { target: { value: '2026-12-01' } });
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('get_display_day_review_v1', { p_business_day: '2026-12-01' }));
  });

  it('shows the active state once the end-of-day count is on', async () => {
    state.rpc.mockResolvedValue({ data: reviewPayload({ count_active: true }), error: null });
    mount();
    expect(await screen.findByText('End-of-day count is active.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activate end-of-day count' })).not.toBeInTheDocument();
  });

  it('shows a readable refusal, never the machine token', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'permission_denied', code: 'P0003', details: '' } });
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission to see the display count.');
  });
});
