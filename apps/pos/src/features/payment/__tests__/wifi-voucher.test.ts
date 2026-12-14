import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const rpc = vi.fn<(fn: string, args: unknown) => Promise<unknown>>();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (fn: string, args: unknown) => rpc(fn, args) } }));

import { claimWifiVoucher } from '../wifiVoucher';

describe('claimWifiVoucher (ADR-072)', () => {
  beforeEach(() => {
    rpc.mockReset();
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the reserved code for the order', async () => {
    rpc.mockResolvedValue({ data: { code: 'K7P2M9', ssid: 'the breakery', valid_until: '2026-12-14T14:00:00Z' }, error: null });
    await expect(claimWifiVoucher('order-1')).resolves.toEqual({ code: 'K7P2M9', ssid: 'the breakery' });
    expect(rpc).toHaveBeenCalledWith('claim_wifi_voucher_v1', { p_order_id: 'order-1' });
  });

  it('returns null without calling the server when there is no order id', async () => {
    await expect(claimWifiVoucher(undefined)).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns null without calling the server when offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    await expect(claimWifiVoucher('order-1')).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns null when the pool is empty or the server refuses', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(claimWifiVoucher('order-1')).resolves.toBeNull();
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'permission_denied' } });
    await expect(claimWifiVoucher('order-1')).resolves.toBeNull();
    rpc.mockRejectedValueOnce(new Error('network'));
    await expect(claimWifiVoucher('order-1')).resolves.toBeNull();
  });

  it('gives up after the timeout so the receipt is never held', async () => {
    vi.useFakeTimers();
    rpc.mockReturnValue(new Promise<never>(() => undefined));
    const pending = claimWifiVoucher('order-1', 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toBeNull();
  });
});
