import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCartStore } from '@/stores/cartStore';
import { syncOfflineOrderFirst } from '../offlineOrderSync';

const mocks = vi.hoisted(() => ({ replay: vi.fn(), pending: vi.fn(), offline: vi.fn(() => false) }));
vi.mock('../offlineReplay', () => ({ replayOfflineOutbox: mocks.replay }));
vi.mock('../offlineOutbox', () => ({ getPendingIntents: mocks.pending }));
vi.mock('../offlineMode', () => ({ isOfflineMode: mocks.offline }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.offline.mockReturnValue(false);
  useCartStore.setState({ offlineOrder: { clientUuid: 'root', localNumber: 'L-1' }, pickedUpOrderId: null });
});

describe('syncOfflineOrderFirst', () => {
  it('links the order before going on', async () => {
    mocks.replay.mockImplementation(() => { useCartStore.setState({ pickedUpOrderId: 'o1', offlineOrder: null }); return Promise.resolve(); });
    await expect(syncOfflineOrderFirst()).resolves.toBe(true);
  });
  it('blocks while the order still waits to sync', async () => {
    mocks.pending.mockResolvedValue([{ kind: 'fire', root_client_uuid: 'root' }]);
    await expect(syncOfflineOrderFirst()).rejects.toThrow('still syncing');
  });
  it('does not block forever once the send was set aside', async () => {
    mocks.pending.mockResolvedValue([]);
    await expect(syncOfflineOrderFirst()).resolves.toBe(false);
  });
  it('stays out of the way offline', async () => {
    mocks.offline.mockReturnValue(true);
    await expect(syncOfflineOrderFirst()).resolves.toBe(false);
    expect(mocks.replay).not.toHaveBeenCalled();
  });
});
