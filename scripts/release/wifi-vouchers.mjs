// ADR-072 — lot quotidien de codes du portail Wi-Fi clients.
//
// Crée (ou retrouve) le lot du jour dans le contrôleur Omada par son Open API,
// lit ses codes, puis les importe dans la réserve Supabase
// (`import_wifi_vouchers_v1`). Le POS en réserve un par commande sur place,
// avant ou après paiement. Chaque code vaut WIFI_DEVICES_PER_CODE appareils
// (2 par défaut) pendant WIFI_DURATION_MINUTES (120 par défaut).
//
// À lancer depuis une machine qui joint le contrôleur (PC boutique sur le
// réseau local, ou serveur relié par tunnel) et Supabase. Aucun secret dans le
// dépôt : tout vient de variables d'environnement. Sans --run, le script
// affiche le plan sans rien appeler. Le certificat du contrôleur se fait
// confiance par NODE_EXTRA_CA_CERTS ; la vérification TLS n'est jamais coupée.
import { pathToFileURL } from 'node:url';

const REQUIRED = ['OMADA_URL', 'OMADA_ID', 'OMADA_SITE_ID', 'OMADA_CLIENT_ID', 'OMADA_CLIENT_SECRET',
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];

function positiveInt(value, fallback, name) {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer.`);
  return n;
}

/** Appareils autorisés par code : 2 par défaut (téléphone + ordinateur), 10 au plus. */
function devicesPerCode(raw) {
  const n = positiveInt(raw, 2, 'WIFI_DEVICES_PER_CODE');
  if (n > 10) throw new Error('WIFI_DEVICES_PER_CODE must be 10 or less.');
  return n;
}

export function loadWifiConfig(env = process.env) {
  const missing = REQUIRED.filter((key) => !env[key] || env[key].trim() === '');
  if (missing.length) throw new Error(`Missing environment: ${missing.join(', ')}`);
  for (const key of ['OMADA_URL', 'SUPABASE_URL']) {
    if (!/^https:\/\//.test(env[key])) throw new Error(`${key} must be an https address.`);
  }
  const closing = (env.WIFI_CLOSING_TIME ?? '22:00').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(closing)) throw new Error('WIFI_CLOSING_TIME must be HH:MM.');
  return {
    omadaUrl: env.OMADA_URL.replace(/\/+$/, ''),
    omadacId: env.OMADA_ID.trim(),
    siteId: env.OMADA_SITE_ID.trim(),
    clientId: env.OMADA_CLIENT_ID.trim(),
    clientSecret: env.OMADA_CLIENT_SECRET.trim(),
    supabaseUrl: env.SUPABASE_URL.replace(/\/+$/, ''),
    serviceKey: env.SUPABASE_SERVICE_ROLE_KEY.trim(),
    ssid: (env.WIFI_SSID ?? 'the breakery').trim(),
    amount: positiveInt(env.WIFI_DAILY_CODES, 300, 'WIFI_DAILY_CODES'),
    durationMinutes: positiveInt(env.WIFI_DURATION_MINUTES, 120, 'WIFI_DURATION_MINUTES'),
    codeLength: positiveInt(env.WIFI_CODE_LENGTH, 6, 'WIFI_CODE_LENGTH'),
    devicesPerCode: devicesPerCode(env.WIFI_DEVICES_PER_CODE),
    closing,
  };
}

/** Jour métier et heure de fermeture, à Makassar (UTC+8, sans heure d'été). */
export function businessDay(now = new Date(), closing = '22:00') {
  const local = new Date(now.getTime() + 8 * 3600_000);
  const day = local.toISOString().slice(0, 10);
  const closingAt = new Date(`${day}T${closing}:00+08:00`);
  return { day, closingAt };
}

/**
 * Corps de création du lot. Les valeurs d'énumération suivent la documentation
 * Open API intégrée au contrôleur ; elles se vérifient sur la version
 * installée avant le premier lancement réel.
 */
export function voucherGroupBody(config, name, closingAt, now = new Date()) {
  return {
    name,
    amount: config.amount,
    codeLength: config.codeLength,
    codeForm: [0, 1],
    limitType: 1, // limité en nombre d'appareils connectés
    limitNum: config.devicesPerCode,
    durationType: 0,
    duration: config.durationMinutes,
    timingType: 0,
    rateLimit: { mode: 0, customRateLimit: { downLimitEnable: false, downLimit: 0, upLimitEnable: false, upLimit: 0 } },
    trafficLimitEnable: false,
    applyToAllPortals: true,
    validityType: 2, // valable entre deux dates
    effectiveTime: now.getTime(),
    expirationTime: closingAt.getTime(),
  };
}

async function json(response, what) {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || (body.errorCode !== undefined && body.errorCode !== 0)) {
    throw new Error(`${what} failed (HTTP ${response.status}, code ${body?.errorCode ?? 'n/a'}).`);
  }
  return body;
}

export async function syncWifiVouchers(config, { fetchImpl = fetch, now = new Date(), run = false, log = console.log } = {}) {
  const { day, closingAt } = businessDay(now, config.closing);
  const name = `ticket-${day}`;
  const body = voucherGroupBody(config, name, closingAt, now);
  if (closingAt.getTime() - now.getTime() < 30 * 60_000) {
    log(`Closing time ${config.closing} is less than 30 minutes away: no batch for ${day}.`);
    return { day, imported: 0, skipped: true };
  }
  if (!run) {
    log(`Dry run: would create or reuse voucher group "${name}" (${config.amount} codes, ${config.durationMinutes} min, expires ${closingAt.toISOString()}) and import its codes for SSID "${config.ssid}".`);
    return { day, imported: 0, dryRun: true, body };
  }

  const site = `${config.omadaUrl}/openapi/v1/${config.omadacId}/sites/${config.siteId}`;
  const token = await json(await fetchImpl(`${config.omadaUrl}/openapi/authorize/token?grant_type=client_credentials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ omadacId: config.omadacId, client_id: config.clientId, client_secret: config.clientSecret }),
  }), 'Omada token');
  const headers = { 'Content-Type': 'application/json', Authorization: `AccessToken=${token.result?.accessToken}` };

  const findGroup = async () => {
    const list = await json(await fetchImpl(`${site}/hotspot/voucher-groups?page=1&pageSize=100`, { headers }), 'Voucher group list');
    return (list.result?.data ?? []).find((group) => group.name === name)?.id ?? null;
  };
  let groupId = await findGroup();
  if (!groupId) {
    const created = await json(await fetchImpl(`${site}/hotspot/voucher-groups`, {
      method: 'POST', headers, body: JSON.stringify(body),
    }), 'Voucher group creation');
    groupId = created.result?.id ?? (await findGroup());
    if (!groupId) throw new Error('Voucher group created but not found.');
  }

  const codes = [];
  for (let page = 1; page <= 20; page += 1) {
    const detail = await json(await fetchImpl(`${site}/hotspot/voucher-groups/${encodeURIComponent(groupId)}?page=${page}&pageSize=1000`, { headers }), 'Voucher group detail');
    const rows = detail.result?.data ?? [];
    for (const row of rows) if (typeof row.code === 'string' && /^[A-Za-z0-9]{4,16}$/.test(row.code)) codes.push(row.code);
    if (rows.length < 1000) break;
  }
  if (codes.length === 0) throw new Error(`Voucher group "${name}" returned no codes.`);

  const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/import_wifi_vouchers_v1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: config.serviceKey, Authorization: `Bearer ${config.serviceKey}` },
    body: JSON.stringify({ p_batch_label: name, p_ssid: config.ssid, p_valid_until: closingAt.toISOString(), p_codes: codes }),
  });
  if (!response.ok) throw new Error(`Supabase import failed (HTTP ${response.status}).`);
  const imported = Number(await response.json());
  log(`Voucher group "${name}": ${codes.length} codes read, ${imported} new codes imported.`);
  return { day, imported, read: codes.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  syncWifiVouchers(loadWifiConfig(), { run: process.argv.includes('--run') })
    .catch((error) => { console.error(error.message); process.exitCode = 1; });
}
