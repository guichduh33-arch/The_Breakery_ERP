// apps/pos/src/features/lan/__tests__/offlineReplay.test.ts
// Spec 006x lot 4 §4.3 — replay séquentiel vers les RPCs EXISTANTES avec les
// clés d'idempotence d'ORIGINE ; A4 : p_offline_replay=true sur le paiement ;
// premier échec = arrêt du drain (les intents restants attendent).
import { describe, it, expect, beforeEach, vi } from 'vitest';

const rpcMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: rpcMock } }));

// ADR-015 — la trace d'un replay de paiement en échec est un signal comptable :
// elle doit porter le montant TOTAL de la vente, pas celui du 1ᵉʳ règlement.
const emitPosEventMock = vi.hoisted(() => vi.fn());
vi.mock('@/features/audit/emitPosEvent', () => ({ emitPosEvent: emitPosEventMock }));

import { replayOfflineOutbox, isDefinitiveReplayCode } from '../offlineReplay';
import { enqueueIntent, getPendingIntents } from '../offlineOutbox';
import { useAuthStore } from '@/stores/authStore';
import { useCartStore } from '@/stores/cartStore';
import { useCloudStatusStore } from '../cloudStatusStore';

function seedAuth(): void {
  useAuthStore.setState({ isAuthenticated: true, cloudValidated: true, isLocked: false });
  useCloudStatusStore.setState({ cloudOnline: true });
}

beforeEach(() => {
  localStorage.clear();
  rpcMock.mockReset();
  emitPosEventMock.mockReset();
  seedAuth();
  useCartStore.setState({ pickedUpOrderId: null, offlineOrder: null });
});

async function seedFireAndPay(): Promise<void> {
  await enqueueIntent({
    kind: 'fire', id: 'root-1', root_client_uuid: 'root-1', seq: 1,
    created_at: '2026-07-21T10:00:00.000Z', local_number: 'L-1',
    session_id: 'sess-1', order_type: 'take_out', table_number: null,
    items: [{ product_id: 'p1', quantity: 2, unit_price: 20000, modifiers: [] }],
  });
  await enqueueIntent({
    kind: 'cash_payment', id: 'idem-1', root_client_uuid: 'root-1', seq: 2,
    created_at: '2026-07-21T10:01:00.000Z', local_number: 'L-1',
    payment: { method: 'cash', amount: 40000, cash_received: 50000, change_given: 10000 },
  });
}

// ADR-058 / ADR-018 : une réserve Delight vide ne met jamais une vente déjà
// encaissée en quarantaine ; P0017 reste transitoire au rejeu.
describe('isDefinitiveReplayCode', () => {
  it('keeps P0017 (delight_reserve_exhausted) transient', () => {
    expect(isDefinitiveReplayCode('P0017')).toBe(false);
  });
  it('still treats a business-rule rejection as definitive', () => {
    expect(isDefinitiveReplayCode('P0011')).toBe(true);
  });
});

describe('replayOfflineOutbox', () => {
  it.each(['locked', 'cloud', 'auth', 'validated'])('preserves intents when %s blocks before replay', async (gate) => {
    await seedFireAndPay();
    if (gate === 'cloud') useCloudStatusStore.setState({ cloudOnline: false });
    else if (gate === 'locked') useAuthStore.setState({ isLocked: true });
    else if (gate === 'auth') useAuthStore.setState({ isAuthenticated: false });
    else useAuthStore.setState({ cloudValidated: false });
    expect(await replayOfflineOutbox()).toEqual({ replayed: 0, failed: 0 });
    expect(rpcMock).not.toHaveBeenCalled();
    expect(await getPendingIntents()).toHaveLength(2);
  });

  it.each(['locked', 'cloud', 'auth', 'validated'])('preserves the next intent when %s blocks during an acknowledged fire', async (gate) => {
    await seedFireAndPay();
    rpcMock.mockImplementationOnce(() => {
      if (gate === 'cloud') useCloudStatusStore.setState({ cloudOnline: false });
      else if (gate === 'locked') useAuthStore.setState({ isLocked: true });
      else if (gate === 'auth') useAuthStore.setState({ isAuthenticated: false });
      else useAuthStore.setState({ cloudValidated: false });
      return Promise.resolve({ data: { order_id: 'db-1', order_number: '#1' }, error: null });
    });
    expect(await replayOfflineOutbox()).toEqual({ replayed: 1, failed: 1 });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect((await getPendingIntents()).map((intent) => intent.id)).toEqual(['idem-1']);
  });

  it('conserve les intents jusqu’à revalidation cloud', async () => {
    useAuthStore.setState({ cloudValidated: false });
    await seedFireAndPay();
    expect(await replayOfflineOutbox()).toEqual({ replayed: 0, failed: 0 });
    expect(rpcMock).not.toHaveBeenCalled();
    expect(await getPendingIntents()).toHaveLength(2);
  });
  it('replays fire then payment with the ORIGINAL keys, A4 flag on payment', async () => {
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'fire_counter_order_v15') {
        return Promise.resolve({ data: { order_id: 'db-1', order_number: '#0042', idempotent_replay: false }, error: null });
      }
      return Promise.resolve({ data: { order_id: 'db-1' }, error: null });
    });

    await seedFireAndPay();
    const res = await replayOfflineOutbox();

    expect(res).toEqual({ replayed: 2, failed: 0 });
    expect(rpcMock).toHaveBeenCalledTimes(2);
    const [fireCall, payCall] = rpcMock.mock.calls;
    expect(fireCall![0]).toBe('fire_counter_order_v15');
    expect(fireCall![1]).toMatchObject({ p_client_uuid: 'root-1', p_session_id: 'sess-1', p_order_type: 'take_out' });
    expect(payCall![0]).toBe('pay_existing_order_v27');
    expect(payCall![1]).toMatchObject({
      p_order_id: 'db-1',
      p_idempotency_key: 'idem-1',
      p_offline_replay: true,
      p_payment: { method: 'cash', amount: 40000, cash_received: 50000, change_given: 10000 },
    });
    expect(await getPendingIntents()).toEqual([]);
  });

  it('reconnects the ACTIVE cart to the replayed cloud order (pickedUpOrderId)', async () => {
    rpcMock.mockResolvedValue({ data: { order_id: 'db-1', order_number: '#0042', idempotent_replay: false }, error: null });
    useCartStore.setState({ offlineOrder: { clientUuid: 'root-1', localNumber: 'L-1' } });

    await enqueueIntent({
      kind: 'fire', id: 'root-1', root_client_uuid: 'root-1', seq: 1,
      created_at: '2026-07-21T10:00:00.000Z', local_number: 'L-1',
      session_id: 'sess-1', order_type: 'take_out', table_number: null,
      items: [{ product_id: 'p1', quantity: 1, unit_price: 20000, modifiers: [] }],
    });
    await replayOfflineOutbox();

    expect(useCartStore.getState().pickedUpOrderId).toBe('db-1');
    expect(useCartStore.getState().offlineOrder).toBeNull();
  });

  it('resolves an orphan payment (fire replayed in a previous run) via the idempotent fire lookup', async () => {
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'fire_counter_order_v15') {
        return Promise.resolve({ data: { order_id: 'db-7', order_number: '#0007', idempotent_replay: true }, error: null });
      }
      return Promise.resolve({ data: {}, error: null });
    });

    await enqueueIntent({
      kind: 'cash_payment', id: 'idem-7', root_client_uuid: 'root-7', seq: 5,
      created_at: '2026-07-21T11:00:00.000Z', local_number: 'L-7',
      payment: { method: 'cash', amount: 10000, cash_received: 10000, change_given: 0 },
    });
    const res = await replayOfflineOutbox();

    expect(res.replayed).toBe(1);
    expect(rpcMock.mock.calls[0]![0]).toBe('fire_counter_order_v15');
    expect(rpcMock.mock.calls[0]![1]).toMatchObject({ p_client_uuid: 'root-7' });
    expect(rpcMock.mock.calls[1]![1]).toMatchObject({ p_order_id: 'db-7', p_idempotency_key: 'idem-7' });
  });

  it('stops the drain on first failure — remaining intents stay queued', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: 'boom' } });

    await seedFireAndPay();
    const res = await replayOfflineOutbox();

    expect(res.replayed).toBe(0);
    expect(res.failed).toBe(2);
    expect(res.error).toBe('boom');
    expect((await getPendingIntents()).length).toBe(2);
  });

  it('replays an offline APPEND against the root order (p_order_id)', async () => {
    rpcMock.mockResolvedValue({ data: { order_id: 'db-1', order_number: '#0042', idempotent_replay: false }, error: null });

    await enqueueIntent({
      kind: 'fire', id: 'root-1', root_client_uuid: 'root-1', seq: 1,
      created_at: '2026-07-21T10:00:00.000Z', local_number: 'L-1',
      session_id: 'sess-1', order_type: 'dine_in', table_number: 'T1',
      items: [{ product_id: 'p1', quantity: 1, unit_price: 20000, modifiers: [] }],
    });
    await enqueueIntent({
      kind: 'fire', id: 'append-1', root_client_uuid: 'root-1', seq: 2,
      created_at: '2026-07-21T10:05:00.000Z', local_number: 'L-1',
      session_id: 'sess-1', order_type: 'dine_in', table_number: 'T1',
      items: [{ product_id: 'p2', quantity: 1, unit_price: 15000, modifiers: [] }],
    });
    await replayOfflineOutbox();

    expect(rpcMock).toHaveBeenCalledTimes(2);
    expect(rpcMock.mock.calls[1]![1]).toMatchObject({ p_client_uuid: 'append-1', p_order_id: 'db-1' });
  });

  it('no-ops when unauthenticated (intents wait for the next trigger)', async () => {
    useAuthStore.setState({ isAuthenticated: false });
    await seedFireAndPay();
    const res = await replayOfflineOutbox();
    expect(res).toEqual({ replayed: 0, failed: 0 });
    expect(rpcMock).not.toHaveBeenCalled();
    expect((await getPendingIntents()).length).toBe(2);
  });

  // ── Lot 5 — chaos « double replay » et reprise après interruption (§7.5) ──

  it('chaos: two concurrent replays — the module lock makes the second a no-op', async () => {
    let releaseFire: (() => void) | undefined;
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'fire_counter_order_v15') {
        // Fire suspendu tant que le test ne libère pas — le 2ᵉ replay démarre
        // pendant que le 1ᵉʳ draine encore.
        return new Promise((resolve) => {
          releaseFire = () => resolve({ data: { order_id: 'db-1', order_number: '#0042', idempotent_replay: false }, error: null });
        });
      }
      return Promise.resolve({ data: { order_id: 'db-1' }, error: null });
    });

    await seedFireAndPay();
    const first = replayOfflineOutbox();
    const second = await replayOfflineOutbox(); // verrou → retour immédiat
    expect(second).toEqual({ replayed: 0, failed: 0 });

    releaseFire!();
    const res = await first;
    expect(res).toEqual({ replayed: 2, failed: 0 });
    // Chaque intent n'a été rejoué qu'UNE fois malgré les deux appels.
    expect(rpcMock.mock.calls.filter(([fn]) => fn === 'fire_counter_order_v15')).toHaveLength(1);
    expect(rpcMock.mock.calls.filter(([fn]) => fn === 'pay_existing_order_v27')).toHaveLength(1);
    expect(await getPendingIntents()).toEqual([]);
  });

  it('chaos: drain interrupted mid-run (payment fails) — the retry resumes with the SAME keys', async () => {
    // Run 1 : fire OK, paiement KO (coupure re-tombée en plein replay).
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'fire_counter_order_v15') {
        return Promise.resolve({ data: { order_id: 'db-1', order_number: '#0042', idempotent_replay: false }, error: null });
      }
      return Promise.resolve({ data: null, error: { message: 'network_down' } });
    });
    await seedFireAndPay();
    const run1 = await replayOfflineOutbox();
    expect(run1).toMatchObject({ replayed: 1, failed: 1, error: 'network_down' });
    // Le fire ack'é est sorti de la file, le paiement y reste.
    const left = await getPendingIntents();
    expect(left.map((i) => i.id)).toEqual(['idem-1']);

    // Run 2 : le cloud revient. Le paiement orphelin retrouve son order_id via
    // le fire idempotent (même client_uuid racine) et rejoue la MÊME clé.
    rpcMock.mockClear();
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'fire_counter_order_v15') {
        return Promise.resolve({ data: { order_id: 'db-1', order_number: '#0042', idempotent_replay: true }, error: null });
      }
      return Promise.resolve({ data: { order_id: 'db-1' }, error: null });
    });
    const run2 = await replayOfflineOutbox();
    expect(run2).toEqual({ replayed: 1, failed: 0 });
    expect(rpcMock.mock.calls[0]![1]).toMatchObject({ p_client_uuid: 'root-1', p_items: [] });
    expect(rpcMock.mock.calls[1]![1]).toMatchObject({
      p_order_id: 'db-1', p_idempotency_key: 'idem-1', p_offline_replay: true,
    });
    expect(await getPendingIntents()).toEqual([]);
  });

  // ── ADR-015 — multi-règlements toutes méthodes (p_payments) ────────────────
  //
  // NB : tous les cas ci-dessus utilisent le kind legacy `cash_payment`. Ils
  // valent désormais couverture de non-régression du format historique — un
  // terminal mis à jour avec des ventes en file ne doit rien perdre.

  it('replays a multi-tender payment via p_payments (never p_payment)', async () => {
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'fire_counter_order_v15') {
        return Promise.resolve({ data: { order_id: 'db-9', order_number: '#0099', idempotent_replay: false }, error: null });
      }
      return Promise.resolve({ data: { order_id: 'db-9' }, error: null });
    });

    await enqueueIntent({
      kind: 'fire', id: 'root-9', root_client_uuid: 'root-9', seq: 1,
      created_at: '2026-07-27T09:00:00.000Z', local_number: 'L-9',
      session_id: 'sess-9', order_type: 'take_out', table_number: null,
      items: [{ product_id: 'p1', quantity: 1, unit_price: 25000, modifiers: [] }],
    });
    await enqueueIntent({
      kind: 'payment', id: 'idem-9', root_client_uuid: 'root-9', seq: 2,
      created_at: '2026-07-27T09:01:00.000Z', local_number: 'L-9',
      payments: [
        { method: 'card', amount: 15000 },
        { method: 'cash', amount: 10000, cash_received: 20000, change_given: 10000 },
      ],
    });
    const res = await replayOfflineOutbox();

    expect(res).toEqual({ replayed: 2, failed: 0 });
    const payArgs = rpcMock.mock.calls[1]![1] as Record<string, unknown>;
    expect(payArgs).toMatchObject({
      p_order_id: 'db-9',
      p_idempotency_key: 'idem-9',
      p_offline_replay: true,
      p_payments: [
        { method: 'card', amount: 15000 },
        { method: 'cash', amount: 10000, cash_received: 20000, change_given: 10000 },
      ],
    });
    // La RPC rejette explicitement p_payment ET p_payments ensemble.
    expect(payArgs).not.toHaveProperty('p_payment');
    expect(await getPendingIntents()).toEqual([]);
  });

  it('replays a single non-cash tender via p_payments as well', async () => {
    rpcMock.mockImplementation((fn: string) =>
      fn === 'fire_counter_order_v15'
        ? Promise.resolve({ data: { order_id: 'db-8', order_number: '#0088', idempotent_replay: true }, error: null })
        : Promise.resolve({ data: {}, error: null }));

    await enqueueIntent({
      kind: 'payment', id: 'idem-8', root_client_uuid: 'root-8', seq: 1,
      created_at: '2026-07-27T09:05:00.000Z', local_number: 'L-8',
      payments: [{ method: 'qris', amount: 30000 }],
    });
    const res = await replayOfflineOutbox();

    expect(res.replayed).toBe(1);
    expect(rpcMock.mock.calls[1]![1]).toMatchObject({
      p_order_id: 'db-8', p_payments: [{ method: 'qris', amount: 30000 }], p_offline_replay: true,
    });
  });

  it('a failed multi-tender replay traces the TOTAL amount, not the first tender', async () => {
    rpcMock.mockImplementation((fn: string) =>
      fn === 'fire_counter_order_v15'
        ? Promise.resolve({ data: { order_id: 'db-6', order_number: '#0066', idempotent_replay: true }, error: null })
        : Promise.resolve({ data: null, error: { message: 'boom' } }));

    await enqueueIntent({
      kind: 'payment', id: 'idem-6', root_client_uuid: 'root-6', seq: 1,
      created_at: '2026-07-27T09:10:00.000Z', local_number: 'L-6',
      payments: [{ method: 'edc', amount: 40000 }, { method: 'cash', amount: 10000 }],
    });
    const res = await replayOfflineOutbox();

    expect(res).toMatchObject({ replayed: 0, failed: 1, error: 'boom' });
    expect(emitPosEventMock).toHaveBeenCalledWith('payment_failed', expect.objectContaining({ amount: 50000 }));
    expect((await getPendingIntents()).length).toBe(1);
  });

  it('replays a tablet order with the original client_uuid', async () => {
    rpcMock.mockResolvedValue({ data: 'tab-order-1', error: null });

    await enqueueIntent({
      kind: 'tablet_order', id: 'tab-uuid-1', seq: 1,
      created_at: '2026-07-21T12:00:00.000Z', local_number: 'L-3',
      waiter_id: 'w-1', table_number: 'T4', order_type: 'dine_in', notes: 'no gluten',
      items: [{ product_id: 'p1', quantity: 1, unit_price: 20000, modifiers: [] }],
    });
    const res = await replayOfflineOutbox();

    expect(res.replayed).toBe(1);
    expect(rpcMock.mock.calls[0]![0]).toBe('create_tablet_order_v12');
    expect(rpcMock.mock.calls[0]![1]).toMatchObject({
      p_client_uuid: 'tab-uuid-1', p_waiter_id: 'w-1', p_table_number: 'T4', p_notes: 'no gluten',
    });
  });
});
