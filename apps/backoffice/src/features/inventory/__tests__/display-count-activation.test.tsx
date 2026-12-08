// ADR-058, lot L3 — activation du comptage bloquant (activate_display_count_v1) :
// propriétaire seul, jour = veille ou jour courant avec un comptage,
// confirmation explicite, refus d'amorçage expliqués en clair.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { todayIsoDate } from '@breakery/utils';
import { DisplayCountActivation } from '../components/DisplayCountActivation.js';
import { previousIsoDate } from '../displayDayReview.js';

const state = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: state.rpc } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function mount(props: Partial<{ active: boolean; owner: boolean; day: string; hasCount: boolean }> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <DisplayCountActivation active={false} owner day={previousIsoDate(todayIsoDate())} hasCount {...props} />
    </QueryClientProvider>,
  );
  return { invalidate };
}

function openAndConfirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Activate end-of-day count' }));
  fireEvent.click(screen.getByRole('checkbox', { name: /no old shift is still open/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Activate now' }));
}

beforeEach(() => {
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: { active: true, adjusted: 7, bootstrap_closing_id: 'c', idempotent_replay: false }, error: null });
});

describe('End-of-day count activation', () => {
  it('only shows the active state once on', () => {
    mount({ active: true });
    expect(screen.getByText('End-of-day count is active.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activate end-of-day count' })).not.toBeInTheDocument();
  });

  it('offers nothing to a non-owner', () => {
    mount({ owner: false });
    expect(screen.queryByRole('button', { name: 'Activate end-of-day count' })).not.toBeInTheDocument();
  });

  it.each([
    ['a day older than yesterday', { day: '2026-01-01' }, /Choose yesterday or today/],
    ['a day without a count', { hasCount: false }, /No display count was recorded/],
  ])('is disabled for %s', (_case, props, reason) => {
    mount(props);
    expect(screen.getByRole('button', { name: 'Activate end-of-day count' })).toBeDisabled();
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it('warns that it is final and requires the explicit check before calling the RPC', async () => {
    const { invalidate } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Activate end-of-day count' }));
    const dialog = screen.getByTestId('display-count-activation-dialog');
    expect(dialog).toHaveTextContent('This cannot be undone');
    expect(dialog).toHaveTextContent('in the evening');
    expect(dialog).toHaveTextContent('Every till and every waiter tablet');
    expect(dialog).toHaveTextContent('no old shift is still open');
    expect(screen.getByRole('button', { name: 'Activate now' })).toBeDisabled();
    expect(state.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: /no old shift is still open/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Activate now' }));
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('activate_display_count_v1', { p_business_day: previousIsoDate(todayIsoDate()) }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['display-day-review'] }));
  });

  it('names the uncounted products of an incomplete bootstrap, without their ids', async () => {
    state.rpc.mockResolvedValue({ data: null, error: {
      message: 'display_bootstrap_incomplete', code: 'P0001',
      details: 'Brown Bread (0b6f1c1e-1111-4222-8333-944455556666), Opera (1b6f1c1e-1111-4222-8333-944455556666)',
    } });
    mount();
    openAndConfirm();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('were not in this count: Brown Bread, Opera.');
    expect(alert).not.toHaveTextContent('0b6f1c1e');
    expect(alert).not.toHaveTextContent('display_bootstrap_incomplete');
  });

  it('explains a stale bootstrap in plain words', async () => {
    state.rpc.mockResolvedValue({ data: null, error: { message: 'display_bootstrap_stale', code: 'P0001', details: '' } });
    mount();
    openAndConfirm();
    expect(await screen.findByRole('alert')).toHaveTextContent('Display sales were recorded after this count. Correct the count');
  });
});
