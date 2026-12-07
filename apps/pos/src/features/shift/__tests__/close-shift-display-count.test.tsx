// ADR-058 (spécification 058x, section 8) — close_shift_v16 refuse le dernier
// shift sans comptage de vitrine complet : message clair et accès direct au
// comptage, les autres erreurs restent affichées comme avant.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CloseShiftModal } from '../components/CloseShiftModal';
import { useAuthStore } from '@/stores/authStore';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }, Toaster: () => null }));
vi.mock('@/services/print/printService', () => ({ openCashDrawer: vi.fn() }));
vi.mock('../hooks/useDenominationCountEnabled', () => ({ useDenominationCountEnabled: () => false }));
vi.mock('@/features/settings/hooks/useEnabledPaymentMethods', () => ({ useEnabledPaymentMethods: () => new Set(['cash']) }));
vi.mock('@/features/auth/hooks/useLoginUsers', () => ({ useLoginUsers: () => ({ data: [] }) }));
vi.mock('@/features/stock/components/DisplayCountModal', () => ({
  DisplayCountModal: () => <div data-testid="display-count-modal">count</div>,
}));
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc, functions: { invoke: vi.fn() } } }));
vi.mock('@/stores/shiftStore', () => ({ useShiftStore: <T,>(select: (s: { clear: () => void }) => T) => select({ clear: vi.fn() }) }));

function renderModal() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>
    <CloseShiftModal open sessionId="s1" expectedCash={0} thresholdAbs={50_000} thresholdPct={0.005}
      pinThresholdAbs={10_000_000} pinThresholdPct={0.5} onClose={vi.fn()} />
  </QueryClientProvider>);
}
function closeWithZero() {
  fireEvent.change(screen.getByTestId('counted-cash-input'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: /confirm count/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Close Shift' }));
}

beforeEach(() => {
  rpc.mockReset();
  useAuthStore.setState({ permissions: ['display.count'] });
});

describe('close shift refused for a missing display count', () => {
  it('explains the refusal in English and opens the display count directly', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'display_count_required', code: 'P0001',
      hint: 'Submit the display count and its remarks before closing the last shift' } });
    renderModal();
    closeWithZero();
    expect(await screen.findByText(/end-of-day display count is missing/)).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('close_shift_v16', expect.objectContaining({ p_session_id: 's1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open display count' }));
    expect(screen.getByTestId('display-count-modal')).toBeInTheDocument();
  });

  it('tells a user without count access whom to ask', async () => {
    useAuthStore.setState({ permissions: [] });
    rpc.mockResolvedValue({ data: null, error: { message: 'display_count_required', code: 'P0001' } });
    renderModal();
    closeWithZero();
    expect(await screen.findByText(/Ask a team member allowed to count the display/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open display count' })).not.toBeInTheDocument();
  });

  it('keeps other refusals as plain messages', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'unpaid_orders_open', details: null, code: 'P0001' } });
    renderModal();
    closeWithZero();
    expect(await screen.findByText(/Unpaid orders are still open/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open display count' })).not.toBeInTheDocument();
  });
});
