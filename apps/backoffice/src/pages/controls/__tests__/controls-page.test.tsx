// apps/backoffice/src/pages/controls/__tests__/controls-page.test.tsx
//
// ADR-060 — la page Contrôles : sections dans l'ordre, regroupement par
// contrôle, état vide, et le jour de rattachement transmis à la RPC de note
// (jour affiché en Daily, fin de période en Weekly, rien si permanente).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const ownerSnapshot = { expires_at: Math.floor(Date.now() / 1000) + 1800 };
const state = vi.hoisted(() => ({
  rpc: vi.fn((_fn: string, _args?: unknown): Promise<{ data: unknown; error: unknown }> =>
    Promise.resolve({ data: null, error: null })),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/lib/supabase.js', () => ({
  supabase: { rpc: (fn: string, args?: unknown) => {
    const result = state.rpc(fn, args);
    return Object.assign(result, { abortSignal: () => result });
  } },
}));
vi.mock('sonner', () => ({
  toast: {
    success: (m: string) => { state.toastSuccess(m); },
    error: (m: string) => { state.toastError(m); },
  },
}));
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) =>
    sel({ isAuthenticated: true, authSnapshot: ownerSnapshot, user: { id: 'synthetic', role_code: 'SUPER_ADMIN' }, hasPermission: () => true }),
}));
// « Aujourd'hui métier » figé : la veille par défaut devient vérifiable.
vi.mock('@breakery/utils', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  todayIsoDate: () => '2026-12-08',
}));

import ControlsPage from '../ControlsPage.js';

const EXPLAINED = { id: 'ex-1', note: 'Known supplier delay', permanent: true, by: 'Owner', at: '2026-12-06T09:00:00+08:00' };

const DAILY = {
  day: '2026-12-07',
  findings: [
    { ctl: 'Q3', sev: 'red', kind: 'void', subject: 'Cashier A', detail: '3 voids', amount: 250000, key: 'Q3:void:A', explanation: null },
    { ctl: 'Q8', sev: 'red', kind: 'negative_cash', subject: '1111 Petty cash', detail: 'Negative', amount: -5000, key: 'Q8:neg:1111', explanation: null },
    { ctl: 'Q3', sev: 'red', kind: 'refund', subject: 'Cashier B', detail: '1 refund', amount: null, key: 'Q3:refund:B', explanation: null },
    { ctl: 'Q2', sev: 'orange', kind: 'waste', subject: 'Croissant', detail: 'High waste', amount: 90000, key: 'Q2:waste:croissant', explanation: null },
    { ctl: 'Q7', sev: 'info', kind: 'unmatched', subject: 'BCA', detail: 'Unmatched lines', amount: null, key: 'Q7:unmatched:bca', explanation: null },
    { ctl: 'Q6', sev: 'red', kind: 'late', subject: 'Hotel X', detail: 'Late delivery', amount: 10000, key: 'Q6:late:x', explanation: EXPLAINED },
  ],
};

function respond(daily: unknown = DAILY) {
  state.rpc.mockImplementation((fn: string, args?: unknown) => {
    // Comme la RPC, la réponse renvoie le jour demandé.
    if (fn === 'controls_exceptions_v2') {
      const unavailable = Promise.resolve({ data: null, error: { code: 'PGRST202' } });
      return Object.assign(unavailable, { abortSignal: () => unavailable });
    }
    // ADR-079 — la section des pièces en trop a ses propres tests.
    if (fn === 'controls_display_surplus_v1') {
      const { p_day: day, p_week: week } = args as { p_day: string; p_week: boolean };
      return Promise.resolve({ data: { day, week, counted_days: 1, rows: [] }, error: null });
    }
    if (fn === 'controls_register_v1') {
      const day = (args as { p_day?: string } | undefined)?.p_day ?? '2026-12-07';
      return Promise.resolve({ data: { ...(daily as object), day }, error: null });
    }
    if (fn === 'controls_weekly_v1') {
      return Promise.resolve({
        data: {
          period_start: '2026-12-01', period_end: '2026-12-07',
          findings: [{ ctl: 'H2', sev: 'orange', kind: 'price', subject: 'Flour', detail: '+12%', amount: 30000, key: 'H2:price:flour', explanation: null }],
        },
        error: null,
      });
    }
    if (fn === 'control_explanation_set_v1') return Promise.resolve({ data: 'new-id', error: null });
    if (fn === 'control_explanation_remove_v1') return Promise.resolve({ data: true, error: null });
    // ADR-061 — la section « Ready to approve » est testée à part (ready-to-approve.test).
    if (fn === 'controls_conforming_v1') return Promise.resolve({ data: { bank: [], waste: [], expenses: [] }, error: null });
    return Promise.resolve({ data: null, error: null });
  });
}

function renderPage(entry = '/backoffice/controls') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <ControlsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function callsOf(fn: string) {
  return state.rpc.mock.calls.filter(([name]) => name === fn).map(([, args]) => args);
}

beforeEach(() => { vi.clearAllMocks(); respond(); });
afterEach(cleanup);

describe('ControlsPage — daily', () => {
  it('asks for yesterday (business day) by default', async () => {
    renderPage();
    await screen.findByTestId('controls-section-review');
    expect(callsOf('controls_register_v1')).toEqual([{ p_day: '2026-12-07' }]);
    expect(screen.getByTestId('controls-date-daily')).toHaveValue('2026-12-07');
  });

  it('renders sections in order with counts, and groups by control', async () => {
    renderPage();
    await screen.findByTestId('controls-section-review');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Ready to approve', 'Yesterday exceptions', 'Extra pieces on display', 'Review today (3)', 'Watch (1)', 'Owner actions (1)', 'Already explained (1)']);
    expect(screen.getByTestId('controls-count-review')).toHaveTextContent('3');

    const review = screen.getByTestId('controls-section-review');
    const groups = within(review).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(groups).toEqual(['Q3 · Register transactions', 'Q8 · Cash and safe']);
    expect(within(screen.getByTestId('controls-group-review-Q3')).getAllByTestId('controls-finding')).toHaveLength(2);
    // Montant formaté en IDR ; aucun montant quand il est nul.
    expect(within(screen.getByTestId('controls-group-review-Q3')).getAllByTestId('controls-amount')).toHaveLength(1);

    const explained = screen.getByTestId('controls-section-explained');
    expect(within(explained).getByTestId('controls-explanation')).toHaveTextContent('Known supplier delay');
    expect(within(explained).getByTestId('controls-explanation')).toHaveTextContent('Owner');
    expect(within(explained).getByTestId('controls-explanation')).toHaveTextContent('Permanent');
    expect(within(explained).getByRole('button', { name: 'Remove note' })).toBeInTheDocument();
    expect(within(explained).queryByRole('button', { name: 'Mark as explained' })).toBeNull();
  });

  it('hides empty sections', async () => {
    respond({ day: '2026-12-07', findings: [DAILY.findings[3]] });
    renderPage();
    await screen.findByTestId('controls-section-watch');
    expect(screen.queryByTestId('controls-section-review')).toBeNull();
    expect(screen.queryByTestId('controls-section-explained')).toBeNull();
    expect(screen.getByTestId('controls-count-review')).toHaveTextContent('0');
  });

  it('shows a clear empty state when nothing is found', async () => {
    respond({ day: '2026-12-07', findings: [] });
    renderPage();
    expect(await screen.findByText('No findings for this day')).toBeInTheDocument();
  });

  it('marks a finding as explained for the displayed day', async () => {
    renderPage('/backoffice/controls?date=2026-12-05');
    const review = await screen.findByTestId('controls-section-review');
    fireEvent.click(within(review).getAllByRole('button', { name: 'Mark as explained' })[0]!);
    const dialog = await screen.findByTestId('controls-explain-dialog');
    fireEvent.click(within(dialog).getByTestId('controls-explain-submit'));
    expect(await within(dialog).findByTestId('controls-explain-error')).toHaveTextContent('Write a note before saving.');
    expect(callsOf('control_explanation_set_v1')).toHaveLength(0);

    fireEvent.change(within(dialog).getByTestId('controls-explain-note'), { target: { value: '  Training day  ' } });
    fireEvent.click(within(dialog).getByTestId('controls-explain-submit'));
    await waitFor(() => { expect(callsOf('control_explanation_set_v1')).toHaveLength(1); });
    expect(callsOf('control_explanation_set_v1')[0]).toEqual({
      p_control_key: 'Q3:void:A', p_note: 'Training day', p_business_day: '2026-12-05',
    });
    await waitFor(() => { expect(state.toastSuccess).toHaveBeenCalledWith('Alert marked as explained.'); });
    // Invalidation : la vue est relue.
    await waitFor(() => { expect(callsOf('controls_register_v1').length).toBeGreaterThan(1); });
  });

  it('omits the business day for a permanent note', async () => {
    renderPage();
    const review = await screen.findByTestId('controls-section-review');
    fireEvent.click(within(review).getAllByRole('button', { name: 'Mark as explained' })[0]!);
    const dialog = await screen.findByTestId('controls-explain-dialog');
    fireEvent.change(within(dialog).getByTestId('controls-explain-note'), { target: { value: 'Always expected' } });
    fireEvent.click(within(dialog).getByTestId('controls-explain-permanent'));
    fireEvent.click(within(dialog).getByTestId('controls-explain-submit'));
    await waitFor(() => { expect(callsOf('control_explanation_set_v1')).toHaveLength(1); });
    expect(callsOf('control_explanation_set_v1')[0]).toEqual({ p_control_key: 'Q3:void:A', p_note: 'Always expected' });
  });

  it('shows a readable English error when the server refuses the note', async () => {
    renderPage();
    const review = await screen.findByTestId('controls-section-review');
    state.rpc.mockImplementation((fn: string) => fn === 'control_explanation_set_v1'
      ? Promise.resolve({ data: null, error: { code: 'P0001', message: 'note_too_long' } })
      : Promise.resolve({ data: DAILY, error: null }));
    fireEvent.click(within(review).getAllByRole('button', { name: 'Mark as explained' })[0]!);
    const dialog = await screen.findByTestId('controls-explain-dialog');
    fireEvent.change(within(dialog).getByTestId('controls-explain-note'), { target: { value: 'x' } });
    fireEvent.click(within(dialog).getByTestId('controls-explain-submit'));
    expect(await within(dialog).findByTestId('controls-explain-error')).toHaveTextContent('The note is limited to 500 characters.');
  });

  it('removes a note', async () => {
    renderPage();
    const explained = await screen.findByTestId('controls-section-explained');
    fireEvent.click(within(explained).getByRole('button', { name: 'Remove note' }));
    await waitFor(() => { expect(callsOf('control_explanation_remove_v1')).toEqual([{ p_id: 'ex-1' }]); });
    await waitFor(() => { expect(state.toastSuccess).toHaveBeenCalled(); });
  });

  it('maps a super_admin_only refusal to an English message', async () => {
    state.rpc.mockImplementation(() => Promise.resolve({ data: null, error: { code: 'P0003', message: 'super_admin_only' } }));
    renderPage();
    expect(await screen.findByTestId('controls-error')).toHaveTextContent('Only the owner can use the controls page.');
  });
});

describe('ControlsPage — weekly', () => {
  it('defaults to today, shows the period, and attaches notes to period_end', async () => {
    renderPage('/backoffice/controls?view=weekly');
    expect(await screen.findByTestId('controls-period')).toHaveTextContent('2026-12-01 to 2026-12-07');
    expect(callsOf('controls_weekly_v1')).toEqual([{ p_end: '2026-12-08' }]);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('H2 · Purchase prices');

    fireEvent.click(screen.getByRole('button', { name: 'Mark as explained' }));
    const dialog = await screen.findByTestId('controls-explain-dialog');
    fireEvent.change(within(dialog).getByTestId('controls-explain-note'), { target: { value: 'New supplier' } });
    fireEvent.click(within(dialog).getByTestId('controls-explain-submit'));
    await waitFor(() => { expect(callsOf('control_explanation_set_v1')).toHaveLength(1); });
    expect(callsOf('control_explanation_set_v1')[0]).toEqual({
      p_control_key: 'H2:price:flour', p_note: 'New supplier', p_business_day: '2026-12-07',
    });
  });
});
