// ADR-064 décision 6 — côté caisse : le numéro tapé sur l'écran client est
// cherché, montré au caissier, et rattaché SEULEMENT après son geste.
/// <reference types="@testing-library/jest-dom" />
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCartStore } from '@/stores/cartStore';
import type { CustomerWithCategory } from '@/stores/cartTypes';
import { displayChannel } from '@/features/display/displaySource';
import { useDisplayPhoneRequests } from '../hooks/useDisplayPhoneRequests';
import { DisplayPhoneAttach } from '../DisplayPhoneAttach';

class Channel {
  static all = new Set<Channel>();
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor(readonly name: string) { Channel.all.add(this); }
  postMessage(data: unknown) { for (const o of Channel.all) if (o !== this && o.name === this.name) o.onmessage?.({ data } as MessageEvent); }
  close() { Channel.all.delete(this); }
}

/** Côté écran client simulé : envoie et collecte les statuts. */
function displaySide() {
  const received: { type: string; requestId: string; status: string; firstName?: string }[] = [];
  const bc = new Channel(displayChannel());
  bc.onmessage = (e) => { received.push(e.data as never); };
  return {
    received,
    submit: (phone: string, requestId = 'r1') => bc.postMessage({ type: 'customer_phone_submit', requestId, phone }),
    raw: (data: unknown) => bc.postMessage(data),
  };
}

const dewi = { id: 'c1', name: 'Dewi Ayu Lestari', phone: '081234567890', customer_type: 'retail', loyalty_points: 0 } as unknown as CustomerWithCategory;
const dina = { id: 'c2', name: 'Dina Sari', phone: '0812-3456-7890', customer_type: 'retail', loyalty_points: 0 } as unknown as CustomerWithCategory;

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', Channel);
  useCartStore.setState({
    cart: { items: [{ id: 'l1', product_id: 'p1', name: 'Latte', unit_price: 35000, quantity: 1, modifiers: [] }], order_type: 'take_out' },
    attachedCustomer: null,
  } as never);
});
afterEach(() => { Channel.all.clear(); vi.unstubAllGlobals(); });

const statuses = (r: { status: string }[]) => r.map((m) => m.status);

describe('useDisplayPhoneRequests', () => {
  it('ignores malformed or invalid submissions', async () => {
    const findFn = vi.fn().mockResolvedValue([]);
    const { result } = renderHook(() => useDisplayPhoneRequests({ findFn, attachFn: vi.fn() }));
    const d = displaySide();
    act(() => { d.submit('1234'); d.submit('08123456'); d.submit('+6281234567890'); d.raw({ type: 'customer_phone_submit', phone: '081234567890' }); });
    await Promise.resolve();
    expect(findFn).not.toHaveBeenCalled();
    expect(d.received).toHaveLength(0);
    expect(result.current.request).toBeNull();
  });

  it('0 match → not_found on the till, the SAME neutral see_cashier on the display; hand-off to quick-create', async () => {
    const { result } = renderHook(() => useDisplayPhoneRequests({ findFn: vi.fn().mockResolvedValue([]), attachFn: vi.fn() }));
    const d = displaySide();
    act(() => d.submit('081234567890'));
    await waitFor(() => expect(result.current.request?.state).toBe('not_found'));
    expect(statuses(d.received)).toEqual(['looking_up', 'see_cashier']);
    let phone: string | null = null;
    act(() => { phone = result.current.handOffToCreate(); });
    expect(phone).toBe('081234567890');
    expect(result.current.request).toBeNull();
    expect(statuses(d.received)).toEqual(['looking_up', 'see_cashier', 'see_cashier']);
  });

  it('1 match → see_cashier (same as no match), no attach until the cashier taps, then attached with first name only', async () => {
    const attachFn = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() => useDisplayPhoneRequests({ findFn: vi.fn().mockResolvedValue([dewi]), attachFn }));
    const d = displaySide();
    act(() => d.submit('081234567890'));
    await waitFor(() => expect(result.current.request?.state).toBe('matches'));
    expect(attachFn).not.toHaveBeenCalled();
    expect(statuses(d.received)).toEqual(['looking_up', 'see_cashier']);
    await act(async () => { await result.current.attach(dewi); });
    expect(attachFn).toHaveBeenCalledWith(dewi);
    expect(d.received.at(-1)).toEqual({ type: 'customer_phone_status', requestId: 'r1', status: 'attached', firstName: 'Dewi' });
    expect(JSON.stringify(d.received)).not.toContain('Lestari');
    expect(result.current.request).toBeNull();
  });

  it('many matches → the cashier picks; a customer outside the matches is refused', async () => {
    const attachFn = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() => useDisplayPhoneRequests({ findFn: vi.fn().mockResolvedValue([dewi, dina]), attachFn }));
    const d = displaySide();
    act(() => d.submit('081234567890'));
    await waitFor(() => expect(result.current.request?.matches).toHaveLength(2));
    await act(async () => { await result.current.attach({ ...dewi, id: 'intruder' }); });
    expect(attachFn).not.toHaveBeenCalled();
    await act(async () => { await result.current.attach(dina); });
    expect(attachFn).toHaveBeenCalledWith(dina);
    expect(d.received.at(-1)).toMatchObject({ status: 'attached', firstName: 'Dina' });
  });

  it('a failed attach keeps the request open for another try', async () => {
    const { result } = renderHook(() => useDisplayPhoneRequests({ findFn: vi.fn().mockResolvedValue([dewi]), attachFn: vi.fn().mockResolvedValue(false) }));
    const d = displaySide();
    act(() => d.submit('081234567890'));
    await waitFor(() => expect(result.current.request?.state).toBe('matches'));
    await act(async () => { await result.current.attach(dewi); });
    expect(result.current.request).toMatchObject({ state: 'matches', attaching: false });
    expect(statuses(d.received)).not.toContain('attached');
  });

  it('a customer already attached → cancelled, no lookup', () => {
    useCartStore.setState({ attachedCustomer: dewi });
    const findFn = vi.fn();
    renderHook(() => useDisplayPhoneRequests({ findFn, attachFn: vi.fn() }));
    const d = displaySide();
    act(() => d.submit('081234567890'));
    expect(findFn).not.toHaveBeenCalled();
    expect(statuses(d.received)).toEqual(['cancelled']);
  });

  it('Not them → cancelled; an emptied cart also cancels', async () => {
    const { result } = renderHook(() => useDisplayPhoneRequests({ findFn: vi.fn().mockResolvedValue([dewi]), attachFn: vi.fn() }));
    const d = displaySide();
    act(() => d.submit('081234567890'));
    await waitFor(() => expect(result.current.request?.state).toBe('matches'));
    act(() => result.current.dismiss());
    expect(d.received.at(-1)).toMatchObject({ status: 'cancelled', requestId: 'r1' });

    act(() => d.submit('081234567890', 'r2'));
    await waitFor(() => expect(result.current.request?.requestId).toBe('r2'));
    act(() => useCartStore.setState({ cart: { items: [], order_type: 'take_out' } } as never));
    expect(d.received.at(-1)).toMatchObject({ status: 'cancelled', requestId: 'r2' });
    expect(result.current.request).toBeNull();
  });

  it('a lookup failure → cancelled on the display, error on the till', async () => {
    const { result } = renderHook(() => useDisplayPhoneRequests({ findFn: vi.fn().mockRejectedValue(new Error('down')), attachFn: vi.fn() }));
    const d = displaySide();
    act(() => d.submit('081234567890'));
    await waitFor(() => expect(result.current.request?.state).toBe('error'));
    expect(statuses(d.received)).toEqual(['looking_up', 'cancelled']);
  });
});

describe('DisplayPhoneAttach panel', () => {
  it('shows the full name and masked phone, attaches only on tap', async () => {
    const attachFn = vi.fn().mockResolvedValue(true);
    render(<DisplayPhoneAttach findFn={vi.fn().mockResolvedValue([dewi])} attachFn={attachFn} onCreateWithPhone={vi.fn()} />);
    const d = displaySide();
    act(() => d.submit('081234567890'));
    expect(await screen.findByText('Dewi Ayu Lestari')).toBeInTheDocument();
    expect(screen.getAllByText('•••• 7890').length).toBeGreaterThan(0);
    expect(screen.queryByText('081234567890')).not.toBeInTheDocument();
    expect(attachFn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Attach Dewi Ayu Lestari' }));
    await waitFor(() => expect(attachFn).toHaveBeenCalledWith(dewi));
    await waitFor(() => expect(screen.queryByTestId('display-phone-attach')).not.toBeInTheDocument());
  });

  it('0 match offers quick-create prefilled with the phone', async () => {
    const onCreateWithPhone = vi.fn();
    render(<DisplayPhoneAttach findFn={vi.fn().mockResolvedValue([])} attachFn={vi.fn()} onCreateWithPhone={onCreateWithPhone} />);
    const d = displaySide();
    act(() => d.submit('081234567890'));
    expect(await screen.findByText('No customer with this number')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Create customer/ }));
    expect(onCreateWithPhone).toHaveBeenCalledWith('081234567890');
  });
});
