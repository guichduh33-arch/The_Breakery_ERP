import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { exportRows, matches, initial } from '../components/RegisterFilters.js';
import { RegisterProof } from '../components/RegisterProof.js';
import { buildSections, parseDailyPayload } from '../controlsContract.js';

const state = vi.hoisted(() => ({
  user: { role_code: 'SUPER_ADMIN', id: 'owner' }, isAuthenticated: true,
  authSnapshot: { expires_at: 0, access_token: 'never-key' }, rpc: vi.fn(),
}));
vi.mock('@/stores/authStore.js', () => ({ useAuthStore: (s: (v: unknown) => unknown) => s(state) }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));
const day = '2026-12-24';
const order = '00000000-0000-4000-8000-000000000001';
const key = 'Q3:void:' + order;
const data = { key, day, order, status: 'Review required', event: 'Full void', operator: 'synthetic-op',
  approver: 'synthetic-approver', audit: 'synthetic-audit', payload: 'hidden', tenders: [
    { method: 'store_credit', amount: 200000, reference: 'hidden' }] };

function mount() {
  const client = new QueryClient();
  const view = () => <QueryClientProvider client={client}><RegisterProof day={day} eventKey={key} /></QueryClientProvider>;
  const page = render(view());
  return { client, refresh: () => page.rerender(view()) };
}
function open() {
  fireEvent.click(screen.getByRole('button', { name: 'View evidence' }));
}
function reply(value: unknown) {
  state.rpc.mockReturnValueOnce({ abortSignal: () => Promise.resolve({ data: value, error: null }) });
}
afterEach(() => {
  cleanup();
  state.rpc.mockReset();
  state.user.role_code = 'SUPER_ADMIN';
  state.isAuthenticated = true;
  state.authSnapshot.expires_at = Math.floor(Date.now() / 1000) + 600;
});
state.authSnapshot.expires_at = Math.floor(Date.now() / 1000) + 600;

describe('Q3 register proof', () => {
  it('reads one event only on request and discards evidence when closed', async () => {
    reply(data);
    const { client } = mount();
    expect(state.rpc).not.toHaveBeenCalled();
    open();
    expect(await screen.findByText('synthetic-op')).toBeInTheDocument();
    expect(screen.getByText('synthetic-approver')).toBeInTheDocument();
    expect(screen.getByText(/store_credit/)).toBeInTheDocument();
    expect(screen.queryByText(/hidden/)).toBeNull();
    expect(state.rpc).toHaveBeenCalledWith('controls_register_v1', { p_day: day, p_key: key });
    expect(JSON.stringify(client.getQueryCache().getAll().map(q => q.queryKey))).not.toContain('never-key');
    fireEvent.click(screen.getByRole('button', { name: 'Hide evidence' }));
    await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0));
  });
  it.each(['ADMIN','MANAGER','CASHIER','FINANCE','expired','anonymous'])('denies %s', role => {
    if (role === 'expired') state.authSnapshot.expires_at = 1;
    else if (role === 'anonymous') state.isAuthenticated = false;
    else state.user.role_code = role;
    mount();
    open();
    expect(state.rpc).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Evidence unavailable');
  });
  it.each([{ day: '2026-12-25' }, { key: 'Q3:refund:' + order }, { order: 'wrong' },
    { status: 'unknown' }])('rejects inconsistent proof %o', async change => {
    reply({ ...data, ...change });
    mount();
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Evidence unavailable');
    expect(screen.queryByText('synthetic-op')).toBeNull();
  });
  it('isolates same-second renewal and hides revoked results', async () => {
    reply(data);
    reply(null);
    const { refresh } = mount();
    open();
    await screen.findByText('synthetic-op');
    state.authSnapshot = { ...state.authSnapshot, access_token: 'renewed' };
    refresh();
    expect(screen.queryByText('synthetic-op')).toBeNull();
    expect(screen.getByText('View evidence')).toBeInTheDocument();
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
  it('T25 cancels in-flight proof on profile change even if transport replies late', async () => {
    let complete!: (result: unknown) => void;
    let signal!: AbortSignal;
    state.rpc.mockReturnValueOnce({ abortSignal: (s: AbortSignal) => {
      signal = s;
      return new Promise(resolve => { complete = resolve; });
    } });
    const { refresh, client } = mount();
    open();
    state.user.role_code = 'ADMIN';
    refresh();
    expect(signal.aborted).toBe(true);
    complete({ data, error: null });
    await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0));
    expect(screen.queryByText('synthetic-op')).toBeNull();
  });
  it('T26 exports only safe fields and respects combined filters', () => {
    const finding = { ...data, ctl: 'Q3', kind: 'void', sev: 'red', registerDay: day, amount: 200000,
      alias: 'Event-0000000000000000', explanation: { id: 'old', note: '=private', permanent: true, at: day } };
    const rows = parseDailyPayload({ day, findings: [finding] }).findings;
    expect(exportRows(rows.filter(f => matches(f, { event: data.event, status: data.status, explained: 'Already explained' }))))
      .toEqual([{ day, event: data.event, status: data.status, amount: 200000, reference: finding.alias, explained: 'Already explained' }]);
    expect(rows.filter(f => matches(f, { ...initial, explained: 'Open' }))).toHaveLength(0);
  });
  it.each([
    ['journalAmountConflict', 'Journal amount'], ['tenderCountConflict', 'Refund records'],
    ['voidBeforeRecognition', 'Void timing'], ['mirrorBeforeRecognition', 'Mirror timing'],
  ])('explains %s without exposing private audit contents', async (flag, label) => {
    reply({ ...data, status: 'Confirmed discrepancy', [flag]: true });
    mount();
    open();
    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.queryByText(/hidden/)).toBeNull();
  });
  it('retains the note while keeping contradictions in review', () => {
    const finding = { ctl: 'Q3', kind: 'void', key, sev: 'red', registerDay: day, status: 'Confirmed discrepancy', event: 'Full void', alias: 'Event-0000000000000000',
      explanation: { id: 'old', note: 'Known', permanent: true, at: day } };
    const parsed = parseDailyPayload({ day, findings: [finding] });
    expect(parsed.findings[0]?.explanation?.note).toBe('Known');
    expect(buildSections(parsed.findings)[0]?.id).toBe('review');
  });
});
