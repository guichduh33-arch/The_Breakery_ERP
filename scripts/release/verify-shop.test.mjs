import { clientFixture } from './backend-fixture.mjs';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { files, hash, PRODUCTION_REF, inspectHistoricalShop, VALIDATION_URL, productionBackendUrl, verifyBackendTargets, SELF_HOSTED_PRODUCTION_URL, regularPath, requireInstallable, verifyInstalled, verifyShop } from './verify-shop.mjs';
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture(ref = PRODUCTION_REF) {
  const root = mkdtempSync(join(tmpdir(), 'shop-release-')); roots.push(root);
  const client = clientFixture('pos', 'assets/main.js', ref === PRODUCTION_REF ? SELF_HOSTED_PRODUCTION_URL : `https://${ref}.supabase.co`);
  const payload = { 'payload/apps/pos/dist/index.html': client.index,
    'payload/apps/pos/dist/assets/main.js': client.js,
    'payload/apps/print-bridge/dist/server.js': 'export {};',
    'payload/apps/print-bridge/package.json': '{"type":"module"}',
    'verify-shop.mjs': 'export {};', 'install-shop.ps1': '# installer' };
  for (const [path, text] of Object.entries(payload)) {
    mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text);
  }
  const manifest = { version: 1, backendUrl: SELF_HOSTED_PRODUCTION_URL, installable: true, sha: 'a'.repeat(40), projectRef: PRODUCTION_REF, platform: 'win32-x64',
    files: files(root).map((path) => { const bytes = readFileSync(join(root, path)); return { path, bytes: bytes.length, sha256: hash(bytes) }; }) };
  writeFileSync(join(root, 'release.json'), JSON.stringify(manifest));
  return { root, manifest };
}
test('validates the exact payload and production target', () => {
  const f = fixture(); assert.equal(verifyShop(f.root, 'a'.repeat(40)).projectRef, PRODUCTION_REF);
  assert.throws(() => verifyShop(f.root, 'b'.repeat(40)), /identity/);
});
test('refuses installing a validation archive or one missing exact release proofs', () => {
  const f = fixture(); f.manifest.installable = false;
  assert.throws(() => requireInstallable(f.manifest), /cannot be installed/);
  f.manifest.installable = true;
  assert.throws(() => requireInstallable(f.manifest), /release proofs/);
  f.manifest.proofs = ['ci.yml','pgtap-pr.yml'].map((workflow) => ({ workflow, sha: f.manifest.sha, runId: 1, runAttempt: 1 }));
  requireInstallable(f.manifest);
  f.manifest.proofs[0].sha = 'b'.repeat(40);
  assert.throws(() => requireInstallable(f.manifest), /release proofs/);
});
test('rejects dev and mixed targets even with a valid inventory', () => {
  assert.throws(() => verifyShop(fixture('ikcyvlovptebroadgtvd').root), /target/);
});
test('rejects changed assets, extra files and missing bridge runtime', () => {
  const f = fixture(); writeFileSync(join(f.root, 'payload/apps/pos/dist/assets/main.js'), 'tampered');
  assert.throws(() => verifyShop(f.root), /integrity/);
  const g = fixture(); writeFileSync(join(g.root, 'extra'), 'extra'); assert.throws(() => verifyShop(g.root), /inventory/);
  const h = fixture(); rmSync(join(h.root, 'payload/apps/print-bridge/dist/server.js')); assert.throws(() => verifyShop(h.root), /inventory/);
});
test('rejects traversal, Windows path ambiguity and symlinks', () => {
  const f = fixture();
  for (const path of ['../secret', 'C:/secret', 'payload/../secret', 'payload\\secret', '/absolute', 'payload//x']) {
    assert.throws(() => regularPath(f.root, path), /path/);
  }
  symlinkSync(join(f.root, 'release.json'), join(f.root, 'link'));
  assert.throws(() => verifyShop(f.root), /links/);
});
test('rejects case collisions on Windows', () => {
  const f = fixture(); f.manifest.files.push({ ...f.manifest.files[0], path: f.manifest.files[0].path.toUpperCase() });
  writeFileSync(join(f.root, 'release.json'), JSON.stringify(f.manifest)); assert.throws(() => verifyShop(f.root), /inventory/);
});
test('verifies the copied bridge and dependencies before stopping the old service', () => {
  const f = fixture(), destination = mkdtempSync(join(tmpdir(), 'shop-installed-')); roots.push(destination);
  cpSync(join(f.root, 'payload'), destination, { recursive: true });
  verifyInstalled(f.root, destination);
  writeFileSync(join(destination, 'apps/print-bridge/dist/server.js'), 'changed');
  assert.throws(() => verifyInstalled(f.root, destination), /Installed payload/);
});

test('self-hosted production requires explicit manifest identity and rejects cloud, HTTP and spoofed hosts', () => {
  const f = fixture();
  const rel = 'payload/apps/pos/dist/assets/main.js';
  const writeTarget = (text, backendUrl) => {
    const path = join(f.root, rel);
    writeFileSync(path, text);
    const bytes = readFileSync(path);
    Object.assign(f.manifest.files.find((item) => item.path === rel), { bytes: bytes.length, sha256: hash(bytes) });
    if (backendUrl === undefined) delete f.manifest.backendUrl; else f.manifest.backendUrl = backendUrl;
    writeFileSync(join(f.root, 'release.json'), JSON.stringify(f.manifest));
  };
  const selfHosted = clientFixture().js;
  writeTarget(selfHosted, SELF_HOSTED_PRODUCTION_URL);
  assert.equal(verifyShop(f.root).backendUrl, SELF_HOSTED_PRODUCTION_URL);
  writeTarget(selfHosted, undefined);
  assert.throws(() => verifyShop(f.root), /target/);
  writeTarget(selfHosted + `const legacy='https://${PRODUCTION_REF}.supabase.co';`, SELF_HOSTED_PRODUCTION_URL);
  assert.throws(() => verifyShop(f.root), /target/);
  writeTarget(selfHosted.replace('https:', 'http:'), SELF_HOSTED_PRODUCTION_URL);
  assert.throws(() => verifyShop(f.root), /target/);
  writeTarget(selfHosted.replace('.com', '.com.attacker.test'), SELF_HOSTED_PRODUCTION_URL);
  assert.throws(() => verifyShop(f.root), /target/);
  writeTarget(selfHosted, 'https://unapproved.example');
  assert.throws(() => verifyShop(f.root), /target/);
});

test('seule la paire lignée V3 et origine VPS exacte est autorisée', () => {
  const legacy = `https://${PRODUCTION_REF}.supabase.co`;
  const approved = SELF_HOSTED_PRODUCTION_URL;
  assert.equal(productionBackendUrl(PRODUCTION_REF, approved), approved);
  assert.throws(() => productionBackendUrl('z'.repeat(20), approved));
  for (const bad of [undefined, null, '', ' ', legacy, VALIDATION_URL, 'https://ikcyvlovptebroadgtvd.supabase.co',
    'https://unknown.invalid', approved + '/', approved + ':443', approved + '@foreign.invalid', approved + '?a=1']) {
    assert.throws(() => productionBackendUrl(PRODUCTION_REF, bad), /target/);
    assert.throws(() => requireInstallable({ ...fixture().manifest, installable: true, backendUrl: bad,
      proofs: ['ci.yml','pgtap-pr.yml'].map(workflow => ({ workflow, sha: 'a'.repeat(40), runId: 1, runAttempt: 1 })) }));
  }
  for (const bad of [legacy, VALIDATION_URL, 'https://other.invalid', approved + '@foreign.invalid']) {
    assert.throws(() => verifyBackendTargets([`const a="${approved}"`, `const b="${bad}"`], approved), /target/);
  }
});

test('archives Cloud en lecture historique explicite et paquets de validation ininstallables', () => {
  for (const legacy of [false, true]) {
    const { root, manifest } = fixture();
    const file = manifest.files.find(f => f.path.endsWith('main.js'));
    const url = legacy ? `https://${PRODUCTION_REF}.supabase.co` : VALIDATION_URL;
    const client = clientFixture('pos', 'assets/main.js', url);
    const page = manifest.files.find(f => f.path.endsWith('index.html'));
    writeFileSync(join(root, page.path), client.index);
    Object.assign(page, { bytes: Buffer.byteLength(client.index), sha256: hash(client.index) });
    const data = Buffer.from(client.js);
    writeFileSync(join(root, file.path), data);
    Object.assign(file, { bytes: data.length, sha256: hash(data) });
    manifest.proofs = [];
    manifest.installable = false;
    if (legacy) delete manifest.backendUrl;
    else manifest.backendUrl = url;
    const save = () => writeFileSync(join(root, 'release.json'), JSON.stringify(manifest));
    save();
    if (legacy) {
      assert.throws(() => verifyShop(root), /target/);
      assert.throws(() => inspectHistoricalShop(root), /SHA/);
      const old = inspectHistoricalShop(root, manifest.sha);
      assert.equal(old.historical, true);
      assert.throws(() => requireInstallable(old));
    } else {
      const validation = verifyShop(root);
      assert.throws(() => requireInstallable(validation));
    }
    manifest.installable = true;
    save();
    assert.throws(() => verifyShop(root), /target/);
  }
});

test('le workflow Windows sépare le paquet de validation et impose le VPS avant compilation réelle', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/package-shop-release.yml', import.meta.url), 'utf8');
  const [validation, production] = workflow.split(/\n  package:\s*\r?\n/);
  assert.ok(validation.includes('VITE_SUPABASE_URL: ' + VALIDATION_URL));
  assert.doesNotMatch(workflow, /\.supabase\.co|SUPABASE_BACKEND_URL_PRODUCTION\s*\|\|/);
  const guard = production.indexOf('productionBackendUrl(e.SUPABASE_PROJECT_REF_PRODUCTION');
  assert.ok(guard > 0 && guard < production.indexOf('pnpm --filter @breakery/app-pos build'));
  assert.match(production, /verify-shop\.mjs --install/);
});

test('les liens de navigation externes sont distincts des origines réservées', () => {
  const target = SELF_HOSTED_PRODUCTION_URL;
  verifyBackendTargets([JSON.stringify(target), '<a href="https://example.org">', '({href:"https://example.net"})'], target);
  assert.throws(() => verifyBackendTargets([JSON.stringify(target), `<a href="https://${PRODUCTION_REF}.supabase.co">`], target));
});
