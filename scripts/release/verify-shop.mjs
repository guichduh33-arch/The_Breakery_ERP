// Vérification autonome : aucune dépendance npm, aucun appel métier.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PRODUCTION_REF = 'yjhhhmjgsmyzyymvixot';
export const SELF_HOSTED_PRODUCTION_URL = 'https://erp-api.the-breakery.com';

export const VALIDATION_URL = 'https://shop-validation.invalid';

export function productionBackendUrl(projectRef, configured) {
  if (projectRef !== PRODUCTION_REF || configured !== SELF_HOSTED_PRODUCTION_URL)
    throw new Error('Unapproved production backend target: cible VPS explicite requise');
  return configured;
}

export function verifyBackendTargets(scripts, expected) {
  // Examiner les autorités entières, sans confondre les liens externes de l'UI
  // avec une configuration Supabase. Ne jamais journaliser les URL rejetées.
  const origins = new Set();
  for (const script of scripts) {
    const text = script.replaceAll('\\/', '/');
    for (const match of text.matchAll(/(?:https?:)?\/\/[^\s/'"`?#,;()<>\\]+/gi)) {
      const origin = match[0];
      const prefix = text.slice(Math.max(0, match.index - 80), match.index);
      // Les bundles incluent des constantes de routage, du bridge et de bibliothèques.
      const literal = /^https?:\/\/[\w.-]+(?::\d+)?$/i.test(origin) && /['"`]$/.test(prefix) && /^\/?['"`]/.test(text.slice(match.index + origin.length));
      const libraryConstant = /^(?:https?:\/\/localhost(?::3001)?|http:\/\/localhost:9999|https:\/\/(?:local\.invalid|sheetjs\.com)|http:\/\/macVmlSchemaUri)$/.test(origin);
      // Un lien de navigation explicite n'est pas une seconde configuration.
      // Continuer à refuser les hôtes réservés, y compris dans les liens.
      const navigation = /\bhref["']?\s*[:=]\s*['"`]$/i.test(prefix);
      if ((literal && !libraryConstant && !navigation) || /\.supabase\.co\b|erp-api[.\w-]*|shop-validation\.invalid/i.test(origin)
          || /\b(?:VITE_SUPABASE_URL|supabaseUrl|backendUrl|createClient)\b["']?\s*[:=(]\s*['"`]$/i.test(prefix))
        origins.add(origin);
    }
  }
  if (origins.size !== 1 || !origins.has(expected)) throw new Error('Backend bundle target mismatch');
}

// Empreinte de compilation, pas une signature. La provenance reste assurée
// par la CI et le digest de l'archive. L'installateur reste autonome (Node).
export function backendStamp(component, expected, html, scripts) {
  const entries = [...html.matchAll(/<script type="module" crossorigin src="\/([\w./-]+\.js)"><\/script>/g)];
  const entry = scripts.get(entries[0]?.[1]);
  if (entries.length !== 1 || (html.match(/<script\b/gi) ?? []).length !== 1 ||
      /<base\b/i.test(html) || !entry?.includes('VITE_SUPABASE_URL:' + JSON.stringify(expected)) ||
      !entry.includes('.VITE_SUPABASE_URL,anonKey:') || !entry.includes('Supabase client target mismatch'))
    throw new Error('Missing backend target in Vite entry');
  const digests = [...scripts.keys()].sort().map(path => [path, hash(scripts.get(path))]);
  return '<!-- backend-v2:' + hash(JSON.stringify(['backend-v2', component, expected, hash(html), digests])) + ' -->\n';
}

export function verifyCompiledBackend(paths, read, expected, component) {
  const scripts = new Map(paths.filter(path => /\.[cm]?js$/i.test(path)).map(path => [path, read(path)]));
  const pages = paths.filter(path => /\.html$/i.test(path)).map(read);
  verifyBackendTargets([...scripts.values(), ...pages], expected);
  if (expected === `https://${PRODUCTION_REF}.supabase.co`) {
    if (![...scripts.values()].some(text => ['"', "'", '`'].some(q => text.includes(q + expected + q)))) throw new Error('Missing historical target');
    return;
  }
  const html = paths.includes('index.html') && read('index.html');
  const stamp = html && /<!-- backend-v2:[a-f0-9]{64} -->\n$/.exec(html);
  if (!stamp || stamp[0] !== backendStamp(component, expected, html.slice(0, stamp.index), scripts))
    throw new Error('Missing or mismatched backend target evidence');
}

export function packageBackendUrl(manifest) {
  if (manifest.installable === false) {
    if (manifest.projectRef !== PRODUCTION_REF || manifest.backendUrl !== VALIDATION_URL ||
        !Array.isArray(manifest.proofs) || manifest.proofs.length !== 0)
      throw new Error('Invalid validation target; validation packages cannot be installed');
    return VALIDATION_URL;
  }
  return productionBackendUrl(manifest.projectRef, manifest.backendUrl);
}
export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export function regularPath(root, name) {
  if (typeof name !== 'string' || !name || name.includes('\\') || name.split('/').some((p) => !p || p === '.' || p === '..' || p.includes(':')))
    throw new Error('Invalid package path');
  const base = resolve(root), target = resolve(base, name), rel = relative(base, target);
  if (isAbsolute(rel) || rel.startsWith(`..${sep}`)) throw new Error('Invalid package path');
  let current = base;
  for (const part of name.split('/')) {
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) throw new Error('Package links are forbidden');
  }
  if (!lstatSync(target).isFile()) throw new Error('Regular file required');
  return target;
}
export function files(root, prefix = '') {
  const result = [];
  for (const item of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isSymbolicLink()) throw new Error('Package links are forbidden');
    if (item.isDirectory()) result.push(...files(root, path));
    else if (item.isFile()) result.push(path);
    else throw new Error('Regular file required');
  }
  return result.sort();
}
function readShop(root, expectedSha, historical) {
  const manifest = JSON.parse(readFileSync(regularPath(root, 'release.json'), 'utf8'));
  if (manifest.version !== 1 || typeof manifest.installable !== 'boolean' || manifest.projectRef !== PRODUCTION_REF || !/^[a-f0-9]{40}$/.test(manifest.sha)
    || (expectedSha && manifest.sha !== expectedSha) || manifest.platform !== 'win32-x64'
    || !Array.isArray(manifest.files) || !manifest.files.length) throw new Error('Wrong shop release identity');
  const actual = files(root).filter((path) => path !== 'release.json');
  const expected = manifest.files.map((item) => item.path).sort();
  if (new Set(expected.map((p) => p.toLowerCase())).size !== expected.length || JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error('Package inventory mismatch');
  for (const item of manifest.files) {
    const bytes = readFileSync(regularPath(root, item.path));
    if (bytes.length !== item.bytes || hash(bytes) !== item.sha256) throw new Error('Package integrity mismatch');
  }
  const entry = 'payload/apps/print-bridge/dist/server.js';
  regularPath(root, entry);
  const bridge = JSON.parse(readFileSync(regularPath(root, 'payload/apps/print-bridge/package.json'), 'utf8'));
  if (bridge.type !== 'module') throw new Error('Bridge ESM package required');
  regularPath(root, 'payload/apps/pos/dist/index.html');
  const legacy = `https://${PRODUCTION_REF}.supabase.co`;
  if (historical && Object.hasOwn(manifest, 'backendUrl') && manifest.backendUrl !== legacy)
    throw new Error('Historical Cloud target required');
  const expectedBackend = historical ? legacy : packageBackendUrl(manifest);
  const prefix = 'payload/apps/pos/dist/';
  verifyCompiledBackend(actual.filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length)),
    path => readFileSync(regularPath(root, prefix + path), 'utf8'), expectedBackend, 'pos');
  if (historical) return { sha: manifest.sha, installable: false, historical: true, backendUrl: legacy };
  return manifest;
}
export function verifyShop(root, expectedSha) {
  return readShop(root, expectedSha, false);
}
// Lecture seule des anciens paquets Cloud. Aucun mode de l'installateur ne l'appelle.
export function inspectHistoricalShop(root, expectedSha) {
  if (!/^[a-f0-9]{40}$/.test(expectedSha ?? '')) throw new Error('Historical SHA required');
  return readShop(root, expectedSha, true);
}
export function requireInstallable(manifest) {
  if (manifest.installable !== true) throw new Error('Validation packages cannot be installed');
  productionBackendUrl(manifest.projectRef, manifest.backendUrl);
  requireReleaseProofs(manifest.sha, manifest.proofs);
}
export function requireReleaseProofs(sha, proofs) {
  if (!/^[a-f0-9]{40}$/.test(sha ?? '') || !Array.isArray(proofs)
    || !['ci.yml', 'pgtap-pr.yml'].every((name) => proofs.some((p) => p.workflow === name
      && p.sha === sha && Number.isSafeInteger(p.runId) && p.runId > 0
      && Number.isSafeInteger(p.runAttempt) && p.runAttempt > 0))) throw new Error('Verified production release proofs required');
}
export async function verifyServed(root, origin) {
  const manifest = verifyShop(root);
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Exact HTTPS shop origin required');
  // Lire les octets servis ; ni impression ni transaction ni modification de shift.
  for (const item of manifest.files.filter((p) => p.path.startsWith('payload/apps/pos/dist/'))) {
    const path = item.path.slice('payload/apps/pos/dist/'.length);
    const response = await fetch(new URL(path, url), { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok || hash(Buffer.from(await response.arrayBuffer())) !== item.sha256) throw new Error('Served POS differs from release');
  }
  const health = await fetch(new URL('/health', url), { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!health.ok || (await health.json()).release_sha !== manifest.sha) throw new Error('Bridge release identity mismatch');
}
export function verifyInstalled(root, destination) {
  const manifest = verifyShop(root);
  const payload = manifest.files.filter((item) => item.path.startsWith('payload/'));
  for (const item of payload) {
    const bytes = readFileSync(regularPath(destination, item.path.slice('payload/'.length)));
    if (bytes.length !== item.bytes || hash(bytes) !== item.sha256) throw new Error('Installed payload differs from release');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major !== 22 || minor < 12) throw new Error('Node 22.12 or newer in the Node 22 series required');
    const root = dirname(fileURLToPath(import.meta.url));
    const manifest = verifyShop(root, process.env.RELEASE_SHA);
    if (process.argv[2] === '--install' && process.argv.length === 3) requireInstallable(manifest);
    else if (process.argv[2] === '--served' && process.argv[3]) await verifyServed(root, process.argv[3]);
    else if (process.argv[2] === '--installed' && process.argv[3]) verifyInstalled(root, process.argv[3]);
    else if (process.argv.length > 2) throw new Error('Invalid verification arguments');
    console.log(JSON.stringify({ verified: true, sha: manifest.sha, projectRef: manifest.projectRef, backendUrl: manifest.backendUrl }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
