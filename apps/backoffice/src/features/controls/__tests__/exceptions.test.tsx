import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ExceptionDashboard } from '../components/ExceptionDashboard.js';
const state = vi.hoisted(() => ({
  user: { id: 'owner', role_code: 'SUPER_ADMIN' },
  isAuthenticated: true,
  authSnapshot: { expires_at: 0, access_token: 'private-token' },
  rpc: vi.fn(),
}));
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (s: (v: unknown) => unknown) => s(state),
}));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));
vi.mock('@/features/reports/components/ExportMenu.js', () => ({ ExportMenu: () => null }));
import { parseExceptions, exceptionExport } from '../exceptions.js';
const day = '2026-01-07',
  at = day + 'T10:11:00+08:00',
  key = 'EX-' + 'a'.repeat(32),
  terminal = 'POS-123456789a';
const row = {
  key,
  kind: 'open',
  at,
  terminal: null,
  ref: 'SYN-7',
  stations: ['bakery'],
  amount: 400,
  closed: null,
  kitchen: null,
  status: 'Needs review',
  snapshot: null,
  detail: null,
};
const gesture = {
  ...row,
  key: 'EX-' + 'b'.repeat(32),
  kind: 'remove',
  snapshot: { scope: 'line', name: 'SYN roll', product: null, quantity: 2 },
  ref: null,
  terminal,
  amount: null,
  stations: [],
  status: 'Missing evidence',
};
const report = {
  day,
  week: false,
  asOf: at,
  rows: [row, gesture],
  activity: { [terminal]: 0 },
  adds: 0,
  late: 0,
  terminals: 1,
};
const id = '11111111-1111-4111-8111-111111111111';
const detail = {
  source: id,
  order: id,
  line: null,
  actor: null,
  syncedBy: null,
  received: null,
  shift: id,
  original: null,
  before: null,
  after: null,
  audit: null,
  note: null,
  noteId: null,
  removedNotes: [],
};
function reply(data: unknown) {
  state.rpc.mockReturnValueOnce({ abortSignal: () => Promise.resolve({ data, error: null }) });
}
function mount() {
  state.authSnapshot = { expires_at: (Date.now() / 1000) | 0, access_token: 'private-token' };
  state.authSnapshot.expires_at += 100;
  const client = new QueryClient();
  const view = () => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ExceptionDashboard day={day} week={false} />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const page = render(view());
  return () => page.rerender(view());
}
afterEach(() => {
  cleanup();
  state.rpc.mockReset();
  state.user.id = 'owner';
  vi.unstubAllGlobals();
});
describe('exception dashboard', () => {
  it.each([
    null,
    {},
    { ...report, week: true },
    { ...report, day: '2026-01-06' },
    { ...report, rows: [row, row] },
    { ...report, adds: 2 },
    { ...report, rows: [{ ...gesture, at: '2026-01-06T23:59:59+08:00' }] },
  ])('rejects wrong or incomplete data %j', (bad) => {
    expect(() => parseExceptions(bad, day, false)).toThrow();
  });
  it('keeps earlier open orders and validates weekly boundaries', () => {
    const data = {
      ...report,
      week: true,
      day: '2026-01-08',
      rows: [{ ...row, at: '2025-01-01T12:00:00+08:00' }, gesture],
    };
    expect(parseExceptions(data, data.day, true).rows).toHaveLength(2);
    expect(() => parseExceptions(data, data.day, true, key)).toThrow();
  });
  it('exports no raw reference, device, identity, note or payload', () => {
    const d = parseExceptions(
      {
        ...report,
        rows: [{ ...row, ref: '=SECRET', detail: { ...detail, noteId: id, note: 'PRIVATE' } }],
      },
      day,
      false,
      key,
    );
    const csv = JSON.stringify(exceptionExport(d.rows));
    expect(csv).not.toMatch(/SECRET|PRIVATE|11111111|bakery/);
    expect(() => exceptionExport(d.rows.map((r) => ({ ...r, key: '=injection' })))).toThrow();
  });
  it.each([0, 1])('separates zero from absent coverage %i', async (terminals) => {
    reply({
      ...report,
      terminals,
      activity: terminals ? { [terminal]: 1 } : {},
      adds: terminals,
      rows: [],
    });
    mount();
    expect(
      await screen.findByText(terminals ? 'No exceptions observed' : /Terminal data unavailable/),
    ).toBeTruthy();
  });
  it('falls back when RPC missing', async () => {
    state.rpc.mockReturnValueOnce({
      abortSignal: () => Promise.resolve({ data: null, error: { code: 'PGRST202' } }),
    });
    mount();
    expect(await screen.findByText('Data unavailable')).toBeTruthy();
  });
  it.each(['expire', 'change'])('opens evidence on demand and purges on %s', async (action) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
      },
    );
    reply(report);
    reply({ ...report, rows: [{ ...row, detail }] });
    const refresh = mount();
    fireEvent.click(await screen.findByRole('button', { name: /View orders/ }));
    expect(screen.getByText(/Historical comparison unavailable/)).toBeTruthy();
    expect(state.rpc).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'View evidence SYN-7' }));
    expect(await screen.findByText('Still open at last check')).toBeTruthy();
    if (action === 'expire') state.authSnapshot.expires_at = 1;
    else {
      state.user.id = 'next';
      reply(null);
    }
    refresh();
    await waitFor(() => expect(screen.queryByText('Still open at last check')).toBeNull());
    expect(screen.queryByText('SYN-7')).toBeNull();
  });
});

describe('POS evidence limits', () => {
  const sample = {
    ...gesture,
    detail: {
      ...detail,
      order: null,
      line: id,
      received: null,
      removedNotes: [{ id, note: 'Previous review', removedAt: at }],
    },
  };
  const read = (r: unknown) =>
    parseExceptions({ ...report, rows: [r] }, day, false, gesture.key).rows[0];
  it('keeps missing receipt time unknown and does not invent an order', () => {
    const parsed = read(sample);
    if (!parsed) throw new Error('Expected a removal row');
    expect(parsed.detail?.received).toBeNull();
    expect(parsed.detail?.order).toBeNull();
    expect(parsed.detail?.history[0]?.note).toBe('Previous review');
    expect(JSON.stringify(exceptionExport([parsed]))).not.toMatch(/SYN roll|Previous review/);
  });
  it('rejects supplement quantity, malformed product and line quantity', () => {
    for (const patch of [
      { scope: 'extra' },
      { quantity: -1 },
      { product: 'not-id' },
      { quantity: '2' },
    ])
      expect(() => read({ ...sample, snapshot: { ...gesture.snapshot, ...patch } })).toThrow();
  });
  it('distinguishes supplement and line and shows unknown restoration', async () => {
    const extra = { ...gesture, snapshot: { ...gesture.snapshot, scope: 'extra', quantity: null } };
    reply({ ...report, rows: [extra] });
    reply({ ...report, rows: [{ ...extra, detail: sample.detail }] });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /View evidence SYN roll/ }));
    expect(await screen.findByText(/Supplement removed/)).toBeTruthy();
    expect(screen.getByText(/Restoration is not logged/)).toBeTruthy();
    expect(screen.getByText(/Server receipt time unavailable/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Save explanation/ })).toBeNull();
  });
  it('sorts by event time and searches snapshots', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
      },
    );
    reply({ ...report, rows: [row, { ...gesture, at: day + 'T09:10:00+08:00' }] });
    mount();
    fireEvent.change(await screen.findByLabelText('Sort exceptions'), {
      target: { value: 'Oldest first' },
    });
    expect(screen.getAllByRole('button', { name: /View evidence/ })[0]?.textContent).toContain(
      'SYN roll',
    );
    fireEvent.change(screen.getByLabelText('Search reference'), { target: { value: 'roll' } });
    expect(screen.getAllByRole('button', { name: /View evidence/ })).toHaveLength(1);
  });
});
