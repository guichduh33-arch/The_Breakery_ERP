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
  // La RPC est réservée au propriétaire : même `reports.inventory.read` ne
  // l'ouvre pas, le panneau ne l'appelle donc pour personne d'autre.
  it.each([
    ['CASHIER', []],
    ['MANAGER', ['reports.inventory.read']],
    ['ADMIN', ['reports.inventory.read']],
  ])('neither requests nor renders the review for %s', async (role, perms) => {
    state.role = role;
    state.perms = perms;
    mount();
    await waitFor(() => expect(state.rpc).not.toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Display count review' })).not.toBeInTheDocument();
  });

  it('requests the review of a business day for the owner', async () => {
    mount();
    expect(await screen.findByText('Croissant')).toBeInTheDocument();
    const [fn, args] = state.rpc.mock.calls[0] as [string, { p_business_day: string }];
    expect(fn).toBe('get_display_day_review_v1');
    expect(args.p_business_day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByRole('button', { name: 'Correct this count' })).toBeInTheDocument();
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
    // Règle, attendu, compté, corrigé, manquant, sorti, perte de règle,
    // remarque, déclarations.
    expect(cells[0]).toHaveTextContent('Put in the freezer');
    expect(cells.slice(1, 5).map((c) => c.textContent)).toEqual(['12 pcs', '9 pcs', '10 pcs', '2 pcs']);
    for (const cell of cells.slice(1, 6)) expect(cell).toHaveClass('text-right', 'tabular-nums');
    expect(cells[5]).toHaveTextContent('10 pcsto the freezer');
    expect(cells[7]).toHaveTextContent('Damaged · Dropped tray');
    expect(cells[7]).toHaveTextContent('Ayu');
    expect(cells[8]).toHaveTextContent('Missing pieces: Pending approval');

    const sausage = within(screen.getByRole('rowheader', { name: 'Sausage Roll' }).closest('tr')!).getAllByRole('cell');
    // `discard` ne déplace rien : un tiret, pas « 0 ».
    expect(sausage[5]).toHaveTextContent('—');
    expect(sausage[6]).toHaveTextContent('4 pcs');
    expect(sausage[6]).toHaveTextContent('Leftover');
    expect(sausage[8]).toHaveTextContent('Rule loss: Approved');

    const cheesecake = screen.getByRole('rowheader', { name: /Lemon cheesecake/ }).closest('tr')!;
    expect(cheesecake).toHaveTextContent('Optional count');
    expect(within(cheesecake).getAllByRole('cell')[5]).toHaveTextContent('—');
    expect(within(cheesecake).getAllByRole('cell')[7]).toHaveTextContent('Remark missing');
  });

  it('shows the pieces moved to the next day’s Delight reserve', async () => {
    const items = (reviewPayload().items as Record<string, unknown>[]).map((i) => (i.product_id === 'croissant'
      ? { ...i, product_name: 'Croissant Almond', day_end_rule: 'delight_reserve', transfer_qty: 6 } : i));
    state.rpc.mockResolvedValue({ data: reviewPayload({ items }), error: null });
    mount();
    const table = await screen.findByRole('table', { name: /^Display count per product/ });
    const row = within(table).getByRole('rowheader', { name: 'Croissant Almond' }).closest('tr')!;
    expect(within(row).getAllByRole('cell')[5]).toHaveTextContent('6 pcsto the Delight reserve');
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
