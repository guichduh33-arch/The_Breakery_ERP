import { test } from 'node:test';
import assert from 'node:assert/strict';
import { businessDay, loadWifiConfig, syncWifiVouchers, voucherGroupBody } from './wifi-vouchers.mjs';

const ENV = {
  OMADA_URL: 'https://controller.test:8043/',
  OMADA_ID: 'omadac-test',
  OMADA_SITE_ID: 'site-test',
  OMADA_CLIENT_ID: 'client-test',
  OMADA_CLIENT_SECRET: 'secret-test',
  SUPABASE_URL: 'https://project.supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'service-test',
};
// 2026-12-14 10:00 à Makassar.
const MORNING = new Date('2026-12-14T02:00:00Z');

function fakeFetch(groups = []) {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url, init });
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (url.includes('/authorize/token')) return ok({ errorCode: 0, result: { accessToken: 'tok' } });
    if (url.includes('/voucher-groups?')) return ok({ errorCode: 0, result: { data: groups } });
    if (url.endsWith('/voucher-groups') && init.method === 'POST') {
      groups.push({ id: 'g-new', name: JSON.parse(init.body).name });
      return ok({ errorCode: 0, result: { id: 'g-new' } });
    }
    if (url.includes('/voucher-groups/')) {
      return ok({ errorCode: 0, result: { data: [{ code: 'K7P2M9' }, { code: 'A1B2C3' }, { code: 'bad code' }] } });
    }
    if (url.includes('/rpc/import_wifi_vouchers_v1')) return ok(2);
    throw new Error(`unexpected ${url}`);
  };
  return { impl, calls };
}

test('config requires every secret from the environment and https addresses', () => {
  assert.throws(() => loadWifiConfig({ ...ENV, OMADA_CLIENT_SECRET: '' }), /OMADA_CLIENT_SECRET/);
  assert.throws(() => loadWifiConfig({ ...ENV, OMADA_URL: 'http://192.0.2.10' }), /https/);
  assert.throws(() => loadWifiConfig({ ...ENV, WIFI_CLOSING_TIME: '25:00' }), /HH:MM/);
  const config = loadWifiConfig(ENV);
  assert.equal(config.omadaUrl, 'https://controller.test:8043');
  assert.equal(config.ssid, 'the breakery');
  assert.equal(config.amount, 300);
  assert.equal(config.durationMinutes, 120);
  assert.equal(config.devicesPerCode, 2);
  assert.equal(loadWifiConfig({ ...ENV, WIFI_DEVICES_PER_CODE: '3' }).devicesPerCode, 3);
  assert.throws(() => loadWifiConfig({ ...ENV, WIFI_DEVICES_PER_CODE: '11' }), /10 or less/);
  assert.throws(() => loadWifiConfig({ ...ENV, WIFI_DEVICES_PER_CODE: '0' }), /positive/);
});

test('business day and closing time follow Makassar time', () => {
  const { day, closingAt } = businessDay(new Date('2026-12-14T17:30:00Z'), '22:00');
  assert.equal(day, '2026-12-15');
  assert.equal(closingAt.toISOString(), '2026-12-15T14:00:00.000Z');
});

test('voucher group: two devices per code, configured duration, expires at closing', () => {
  const config = loadWifiConfig(ENV);
  const { closingAt } = businessDay(MORNING, config.closing);
  const body = voucherGroupBody(config, 'ticket-2026-12-14', closingAt, MORNING);
  assert.equal(body.limitType, 1);
  assert.equal(body.limitNum, 2);
  assert.equal(body.duration, 120);
  assert.equal(body.expirationTime, closingAt.getTime());
  assert.equal('unitPrice' in body, false);
});

test('dry run calls nothing', async () => {
  const { impl, calls } = fakeFetch();
  const result = await syncWifiVouchers(loadWifiConfig(ENV), { fetchImpl: impl, now: MORNING, log: () => {} });
  assert.equal(result.dryRun, true);
  assert.equal(calls.length, 0);
});

test('run creates the day group, keeps valid codes and imports them', async () => {
  const { impl, calls } = fakeFetch();
  const result = await syncWifiVouchers(loadWifiConfig(ENV), { fetchImpl: impl, now: MORNING, run: true, log: () => {} });
  assert.deepEqual(result, { day: '2026-12-14', imported: 2, read: 2 });
  const created = calls.find((c) => c.url.endsWith('/voucher-groups') && c.init.method === 'POST');
  assert.equal(JSON.parse(created.init.body).name, 'ticket-2026-12-14');
  const imported = JSON.parse(calls.at(-1).init.body);
  assert.deepEqual(imported.p_codes, ['K7P2M9', 'A1B2C3']);
  assert.equal(imported.p_ssid, 'the breakery');
  assert.equal(calls.at(-1).init.headers.Authorization, 'Bearer service-test');
});

test('a second run the same day reuses the existing group', async () => {
  const { impl, calls } = fakeFetch([{ id: 'g-old', name: 'ticket-2026-12-14' }]);
  await syncWifiVouchers(loadWifiConfig(ENV), { fetchImpl: impl, now: MORNING, run: true, log: () => {} });
  assert.equal(calls.some((c) => c.url.endsWith('/voucher-groups') && c.init.method === 'POST'), false);
  assert.ok(calls.some((c) => c.url.includes('/voucher-groups/g-old?')));
});

test('no batch when closing is less than 30 minutes away', async () => {
  const { impl, calls } = fakeFetch();
  const late = new Date('2026-12-14T13:45:00Z'); // 21:45 à Makassar
  const result = await syncWifiVouchers(loadWifiConfig(ENV), { fetchImpl: impl, now: late, run: true, log: () => {} });
  assert.equal(result.skipped, true);
  assert.equal(calls.length, 0);
});

test('an Omada error stops the run before any import', async () => {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => ({ errorCode: -1, msg: 'General error.' }) };
  };
  await assert.rejects(
    syncWifiVouchers(loadWifiConfig(ENV), { fetchImpl: impl, now: MORNING, run: true, log: () => {} }),
    /Omada token failed/,
  );
  assert.equal(calls.some((u) => u.includes('/rpc/')), false);
});
