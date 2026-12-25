import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, renderHook, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildCsv } from '@breakery/domain';
import { parseSettlements, settlementColumns, shifts } from '../settlements.js';
import { SettlementsPanel } from '../components/SettlementsPanel.js';
import { useSettlements } from '../hooks/useSettlements.js';

const state = vi.hoisted(() => ({
  hasPermission: () => true,
  user: { role_code: 'SUPER_ADMIN', id: 'synthetic' }, isAuthenticated: true,
  authSnapshot: { expires_at: Math.floor(Date.now() / 1000) + 1800 }, rpc: vi.fn(),
}));
vi.mock('@/stores/authStore.js', () => ({ useAuthStore: (select: (s: unknown) => unknown) => select(state) }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));

const row = {
  ctl: 'R03', kind: 'R03-A', sev: 'info', day: '2026-12-24', event: 'Payroll deduction',
  classification: 'Explained settlement', alias: 'Order-0123456789abcdef', subject: '=WEBSERVICE("bad")',
  key: 'R03-A:private', amount: 70000, proof: { total: 100000, session: 'shift-a',
    payments: [{ session: 'shift-b' }], allocation: 70000, journal: 'private' },
  explanation: { id: 'note', note: '+private', at: '2026-12-24', permanent: true },
};

afterEach(() => {
  cleanup();
  state.user.role_code = 'SUPER_ADMIN';
  state.authSnapshot.expires_at = Math.floor(Date.now() / 1000) + 1800;
  vi.clearAllMocks();
});

describe('R03 evidence', () => {
  it('T13 rejects unavailable or malformed results instead of declaring zero exceptions', () => {
    for (const value of [null, {}, { findings: [{}] }, { findings: [{ ...row, alias: '=formula' }] }]) {
      expect(() => parseSettlements(value)).toThrow('Unavailable');
    }
    expect(parseSettlements({ findings: [] })).toEqual([]);
    expect(shifts(parseSettlements({ findings: [row] })[0]!)).toEqual(['shift-a', 'shift-b']);
  });
  it('T16 exports order value and alias only, without payroll, notes, IDs or formulas', () => {
    const rows = parseSettlements({ findings: [row] });
    const csv = buildCsv(rows, settlementColumns);
    expect(csv).toContain(row.alias);
    expect(csv).toContain('100000');
    expect(csv).not.toMatch(/70000|private|shift-|Payroll|WEBSERVICE|[=+@]/);
    expect(buildCsv(rows.map(r => ({ ...r, alias: ' =1+1' })), settlementColumns)).toContain("' =1+1");
  });
  it.each(['ADMIN', 'MANAGER', 'CASHIER', 'expired'])('T15 hides results and skips the RPC for %s', role => {
    if (role === 'expired') state.authSnapshot.expires_at = 1;
    else state.user.role_code = role;
    const { result } = mount();
    expect(result.current.owner).toBe(false);
    expect(result.current.result).toBeUndefined();
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it('T15 renewed owner session reloads proofs without displaying the previous result', async () => {
    state.rpc.mockReturnValueOnce({ abortSignal: () => Promise.resolve({ data: { findings: [row] }, error: null }) })
      .mockReturnValueOnce({ abortSignal: () => Promise.resolve({ data: { findings: [] }, error: null }) });
    const { result, rerender, client } = mount();
    await waitFor(() => expect(result.current.result?.rows).toHaveLength(1));
    state.authSnapshot.expires_at += 600;
    rerender();
    expect(result.current.result).toBeUndefined();
    await waitFor(() => expect(result.current.result?.rows).toEqual([]));
    expect(state.rpc).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(1));
  });

  it('shows an explained settlement with its shift and allows filtering', async () => {
    state.rpc.mockReturnValue({ abortSignal: () => Promise.resolve({ data: { findings: [row] }, error: null }) });
    render(<QueryClientProvider client={new QueryClient()}><SettlementsPanel day="2026-12-24" /></QueryClientProvider>);
    expect(await screen.findByTestId('controls-section-explained')).toHaveTextContent('Explained settlement');
    expect(screen.getByTestId('controls-finding')).toHaveTextContent('shift-b');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'absent' } });
    expect(screen.queryByTestId('controls-finding')).toBeNull();
  });
  it('T14/T15/T17 requests exclusive end and discards results on a role change', async () => {
    state.rpc.mockReturnValue({ abortSignal: () => Promise.resolve({ data: { findings: [row] }, error: null }) });
    const { result, rerender, client } = mount();
    await waitFor(() => expect(result.current.result?.rows).toHaveLength(1));
    expect(state.rpc).toHaveBeenCalledWith('controls_settlements_v1',
      { p_from: '2026-12-24', p_until: '2027-01-01', p_summary: false });
    state.user = { id: 'next', role_code: 'ADMIN' };
    rerender();
    expect(result.current.result).toBeUndefined();
    await waitFor(() => expect(client.getQueryCache().getAll().every(q => !q.state.data)).toBe(true));
  });
});

function mount() {
  const client = new QueryClient();
  return { client, ...renderHook(() => useSettlements('2026-12-24', '2026-12-31', false), {
    wrapper: ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  }) };
}
