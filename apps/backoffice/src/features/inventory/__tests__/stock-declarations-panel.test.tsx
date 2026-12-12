import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Database } from '@breakery/supabase';
import { StockDeclarationsPanel } from '../components/StockDeclarationsPanel.js';
type Rpc = (fn: string, args?: unknown) => Promise<{ data: unknown; error: { message: string } | null }>;
const mocks = vi.hoisted((): { rpc: Mock<Rpc>; user: { id: string; role_code: string } | null } => ({ rpc: vi.fn<Rpc>(), user: { id: 'owner', role_code: 'SUPER_ADMIN' } }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock('@/stores/authStore.js', () => ({ useAuthStore: (select: (s: unknown) => unknown) => select({ user: mocks.user }) }));
type DeclarationPayload = Omit<Database['public']['Tables']['stock_declarations']['Row'], 'baseline_quantity' | 'result'> & {
  product_name: string; product_sku: string; unit: string;
  declared_by_name: string; reviewed_by_name: string | null;
};
// Contrat du RPC : les colonnes de la déclaration et les noms joints, sans created_at.
const declaration = {
  id: 'd', operation: 'waste', product_id: 'flour', product_name: 'Flour', product_sku: 'FLOUR', quantity: 1.25,
  reason: 'Damaged bag', unit: 'kg', declared_by: 'cashier', declared_by_name: 'Cashier', status: 'pending',
  declared_at: '2026-11-06T18:30:33.80305+08:00', idempotency_key: 'declaration-key',
  reviewed_by: null, reviewed_by_name: null, reviewed_at: null, rejection_reason: null,
  display_withdrawal_applied: false, waste_reason: 'damaged', self_reviewed: false, source: 'staff',
} satisfies DeclarationPayload;
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><StockDeclarationsPanel /></QueryClientProvider>);
  return client;
}
beforeEach(() => {
  mocks.user = { id: 'owner', role_code: 'SUPER_ADMIN' };
  mocks.rpc.mockReset();
  mocks.rpc.mockImplementation((fn: string) => Promise.resolve({ data: fn === 'get_stock_declarations_v1' ? [declaration] : {}, error: null }));
});
it('renders the RPC declaration date in WITA without a created_at alias', async () => {
  expect(declaration).not.toHaveProperty('created_at');
  mount();
  const time = await screen.findByText('06 Nov 2026, 18:30');
  expect(time.tagName).toBe('TIME');
  expect(time).toHaveAttribute('dateTime', declaration.declared_at);
  expect(screen.getByText('Cashier — Damaged · Damaged bag')).toBeInTheDocument();
  expect(mocks.rpc.mock.calls.every(([fn]) => fn === 'get_stock_declarations_v1')).toBe(true);
});
it('shows declared quantity and unit without a baseline or resulting stock', async () => {
  mocks.user = { id: 'cashier', role_code: 'CASHIER' };
  mount();
  await screen.findByText('Flour · FLOUR');
  expect(screen.getByText(/Stock loss · 1.25 kg · pending/)).toBeInTheDocument();
  expect(screen.queryByText(/baseline|expected|resulting stock/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Approve Flour' })).not.toBeInTheDocument();
});
// ADR-062 — le propriétaire traite aussi ses propres déclarations restées en attente.
it('lets an Owner approve their own pending declaration', async () => {
  mocks.user = { id: 'cashier', role_code: 'SUPER_ADMIN' };
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Approve Flour' }));
  await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('approve_stock_declaration_v6', { p_declaration_id: 'd' }));
  expect(screen.getByRole('button', { name: 'Reject Flour' })).toBeInTheDocument();
});
it('marks a declaration reviewed by its own declarant', async () => {
  mocks.rpc.mockResolvedValue({ data: [{ ...declaration, status: 'approved', self_reviewed: true }], error: null });
  mount();
  expect(await screen.findByText(/Stock loss · 1.25 kg · approved by the declarant \(owner\)/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Approve Flour' })).not.toBeInTheDocument();
});
it('approves a different declarant and invalidates stock and declaration caches', async () => {
  const client = mount();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  fireEvent.click(await screen.findByRole('button', { name: 'Approve Flour' }));
  await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('approve_stock_declaration_v6', { p_declaration_id: 'd' }));
  expect(mocks.rpc).not.toHaveBeenCalledWith('approve_stock_declaration_v5', expect.anything());
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['stock-declarations'] }));
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['display-day-review'] }));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['stock-levels'] });
});
it('requires a rejection reason and displays a server refusal', async () => {
  mocks.rpc.mockImplementation((fn: string) => Promise.resolve(fn === 'get_stock_declarations_v1'
    ? { data: [declaration], error: null } : { data: null, error: { message: 'declaration_not_pending' } }));
  mount();
  const reject = await screen.findByRole('button', { name: 'Reject Flour' });
  expect(reject).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Rejection reason'), { target: { value: 'Count again' } });
  fireEvent.click(reject);
  await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('reject_stock_declaration_v2', { p_declaration_id: 'd', p_reason: 'Count again' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('declaration_not_pending');
});
it('does not fetch without an authenticated profile', () => {
  mocks.user = null;
  mount();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it.each(['pending', 'approved', 'rejected'])('explains the display withdrawal for a %s display loss without applying stock client-side', async (status) => {
  mocks.rpc.mockImplementation((fn: string) => Promise.resolve({ data: fn === 'get_stock_declarations_v1'
    ? [{ ...declaration, operation: 'display_waste', status, display_withdrawal_applied: true }]
    : {}, error: null }));
  mount();
  expect(await screen.findByText(/Display quantity already removed/)).toHaveTextContent('Rejection does not restore the display quantity.');
  expect(mocks.rpc.mock.calls.every(([fn]) => fn === 'get_stock_declarations_v1')).toBe(true);
});
it('keeps a legacy display loss distinct from a withdrawal already applied', async () => {
  mocks.rpc.mockResolvedValue({ data: [{ ...declaration, operation: 'display_waste', display_withdrawal_applied: false }], error: null });
  mount();
  expect(await screen.findByText('Display withdrawal has not been applied.')).toBeInTheDocument();
  expect(screen.queryByText(/Display quantity already removed/)).not.toBeInTheDocument();
});
// ADR-069 — une perte automatique ne s'affiche pas comme une saisie du compteur.
it('labels an automatic Delight expiry instead of blaming the counter', async () => {
  mocks.rpc.mockResolvedValue({ data: [{ ...declaration, operation: 'display_waste', reason: 'expired',
    waste_reason: 'expired', source: 'delight_reserve_expiry', display_withdrawal_applied: true }], error: null });
  mount();
  expect(await screen.findByTestId('waste-source-d')).toHaveTextContent('Automatic — Delight reserve expired');
  expect(screen.getByText('Expired · triggered by the count of Cashier')).toBeInTheDocument();
  expect(screen.queryByText('Cashier — Expired')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Approve Flour' })).toBeInTheDocument();
});
it('keeps a staff loss under its declarant name, without an automatic badge', async () => {
  mount();
  await screen.findByText('Cashier — Damaged · Damaged bag');
  expect(screen.queryByTestId('waste-source-d')).not.toBeInTheDocument();
});
// S1-18 — le motif d'une perte vient de la liste fermée ; les lignes anciennes n'ont pas de code.
it.each([
  ['a loss with a code and no note', { reason: 'expired', waste_reason: 'expired' }, 'Cashier — Expired'],
  ['a loss with a code and a note', { reason: 'Freezer failure', waste_reason: 'other' }, 'Cashier — Other · Freezer failure'],
  ['an old loss without a code', { reason: 'Spoiled overnight', waste_reason: null }, 'Cashier — Unspecified · Spoiled overnight'],
  ['an old display loss without a code', { operation: 'display_waste', reason: 'Dropped', waste_reason: null }, 'Cashier — Unspecified · Dropped'],
  ['a stock count, which keeps its free text', { operation: 'adjust', reason: 'Recount after delivery', waste_reason: null }, 'Cashier — Recount after delivery'],
] as const)('labels the reason of %s', async (_case, patch, expected) => {
  mocks.rpc.mockResolvedValue({ data: [{ ...declaration, ...patch }], error: null });
  mount();
  expect(await screen.findByText(expected)).toBeInTheDocument();
});
