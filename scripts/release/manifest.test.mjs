import { clientFixture, invalidEntries } from './backend-fixture.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { BUNDLES, createManifest, inspectHistoricalManifest, verifyManifest } from './manifest.mjs';
import { inventory, safePath, writeEvidence } from './bundle-files.mjs';
import { verifyBuild } from './verify-build.mjs';
import { PRODUCTION_REF, SELF_HOSTED_PRODUCTION_URL } from './verify-shop.mjs';

const sha = 'a'.repeat(40), projectRef = PRODUCTION_REF, backendUrl = SELF_HOSTED_PRODUCTION_URL;
function fixture(t, component = 'pos') {
  const root = mkdtempSync(join(tmpdir(), 'breakery-manifest-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, content = 'test') => {
    mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content);
  };
  put('pnpm-lock.yaml', 'lockfileVersion: 9');
  const bundle = BUNDLES[component];
  const client = clientFixture(component, 'z.js');
  for (const dir of component === 'backoffice' ? [bundle + '/static', 'apps/backoffice/dist'] : [bundle]) {
    put(dir + '/z.js', client.js);
    put(dir + '/index.html', client.index);
  }
  return { root, put, bundle, options: { component, sha, projectRef, backendUrl } };
}
test('manifestes : composants, inventaire trié, empreintes stables et preuve minimale sans extras', (t) => {
  for (const component of Object.keys(BUNDLES)) {
    const { root, put, bundle, options } = fixture(t, component);
    const proof = { sha, projectRef, backendUrl, secret: 'never-copy', proofs: [{ workflow: 'ci.yml', runId: 1, sha, token: 'never-copy' }] };
    const manifest = createManifest(root, { ...options, proof });
    assert.deepEqual(manifest, createManifest(root, { ...options, proof }));
    assert.deepEqual(manifest.files.map((file) => file.path), ['index.html', 'z.js'].map(path => component === 'backoffice' ? 'static/' + path : path));
    assert.equal(manifest.scope, 'bundle-identity-only');
    assert.equal(manifest.files.every((file) => /^[a-f0-9]{64}$/.test(file.sha256)), true);
    assert.doesNotMatch(JSON.stringify(manifest), /never-copy/);
    assert.equal(verifyManifest(root, manifest).verified, true);
    const path = writeEvidence(root, component, 'release-manifest.json', manifest);
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), manifest);
    // Seul le manifeste officiel, hors bundle, est exclu de ses propres empreintes.
    assert.deepEqual(manifest, createManifest(root, { ...options, proof }));
    put(`${bundle}/release-manifest.json`, '{}');
    assert.throws(() => verifyManifest(root, manifest), /Manifeste/);
    assert.ok(createManifest(root, { ...options, proof }).files.some((file) => file.path === 'release-manifest.json'));
  }
});
test('manifestes : altération, ajout, suppression, lockfile et métadonnées modifiés refusés', (t) => {
  for (const mutate of [
    ({ put, bundle }) => put(`${bundle}/z.js`, 'changed'),
    ({ put, bundle }) => put(`${bundle}/new.js`),
    ({ root, bundle }) => rmSync(join(root, bundle, 'z.js')),
    ({ put }) => put('pnpm-lock.yaml', 'different'),
  ]) {
    const f = fixture(t); const manifest = createManifest(f.root, f.options); mutate(f);
    assert.throws(() => verifyManifest(f.root, manifest), /Manifeste|target/);
  }
  const f = fixture(t), manifest = createManifest(f.root, f.options);
  assert.throws(() => verifyManifest(f.root, { ...manifest, schemaVersion: 2 }), /Manifeste/);
});
test('une archive de composant Cloud nécessite le SHA historique et ne vaut jamais publication', (t) => {
  const f = fixture(t);
  const archived = createManifest(f.root, f.options);
  delete archived.backendUrl;
  f.put(f.bundle + '/z.js', JSON.stringify(`https://${projectRef}.supabase.co`));
  archived.files = inventory(f.root, f.bundle);
  assert.throws(() => verifyManifest(f.root, archived), /target/);
  assert.throws(() => inspectHistoricalManifest(f.root, archived), /SHA/);
  assert.throws(() => inspectHistoricalManifest(f.root, archived, 'b'.repeat(40)), /historique/);
  assert.equal(inspectHistoricalManifest(f.root, archived, sha).installable, false);
  f.put(f.bundle + '/z.js', JSON.stringify(backendUrl));
  assert.throws(() => inspectHistoricalManifest(f.root, archived, sha), /target/);
});

test('manifestes : entrées absentes/vides, mauvaises identités et sorties interdites', (t) => {
  const f = fixture(t);
  assert.throws(() => inventory(f.root, 'absent'));
  mkdirSync(join(f.root, 'empty')); assert.throws(() => inventory(f.root, 'empty'), /vide/);
  assert.throws(() => safePath(f.root, '../escape'), /périmètre/);
  assert.throws(() => safePath(f.root, f.root), /périmètre/);
  assert.throws(() => writeEvidence(f.root, '../outside', 'release-manifest.json', {}));
  assert.throws(() => writeEvidence(f.root, 'pos', '../../outside.json', {}));
  for (const options of [{ component: 'unknown' }, { sha: 'short' }, { projectRef: 'ikcyvlovptebroadgtvd' },
    { proof: { sha: 'b'.repeat(40), projectRef, backendUrl, proofs: [] } },
    { proof: { sha, projectRef, backendUrl, proofs: [{ workflow: 'wrong', runId: 1, sha }] } }])
    assert.throws(() => createManifest(f.root, { ...f.options, ...options }));
});
test('manifestes : liens dans le bundle, répertoire racine et ancêtre de sortie refusés', (t) => {
  const f = fixture(t); mkdirSync(join(f.root, 'external'));
  symlinkSync(join(f.root, 'external'), join(f.root, f.bundle, 'linked'), 'junction');
  assert.throws(() => createManifest(f.root, f.options), /symbolique/);
  symlinkSync(join(f.root, 'external'), join(f.root, 'linked-root'), 'junction');
  assert.throws(() => inventory(f.root, 'linked-root'), /symbolique/);
  symlinkSync(join(f.root, 'external'), join(f.root, '.release-manifests'), 'junction');
  assert.throws(() => writeEvidence(f.root, 'pos', 'release-manifest.json', {}), /symbolique/);
});
test('manifestes : fichiers sensibles et secrets connus refusés sans valeur dans les erreurs', (t) => {
  const serviceJwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"service_role"}').toString('base64url')}.fake_signature`;
  for (const [file, value] of [['.env.production', 'private-value'], ['key.pem', 'private-value'],
    ['a.js', 'sb_secret_NOT_A_REAL_KEY_123456'], ['a.js', serviceJwt], ['a.js', '-----BEGIN PRIVATE KEY-----']]) {
    const f = fixture(t); f.put(`${f.bundle}/${file}`, value);
    assert.throws(() => createManifest(f.root, f.options), (error) => !error.message.includes(value) && /interdit|Secret/.test(error.message));
  }
});
test('bundle BO : chaque asset compte, même si index.html est identique', (t) => {
  const f = fixture(t, 'backoffice');
  // Un artefact Vercel complet contient sa configuration et son répertoire static.
  f.put('.vercel/output/config.json', '{"version":3}');
  for (const dir of ['apps/backoffice/dist', '.vercel/output/static']) {
    const client = clientFixture('backoffice', 'app.js');
    f.put(`${dir}/index.html`, client.index);
    f.put(`${dir}/app.js`, client.js);
    rmSync(join(f.root, dir, 'z.js'));
    f.put(`${dir}/style.css`, 'body{}');
  }
  assert.equal(verifyBuild(f.root, projectRef, backendUrl).verified, true);
  f.put('.vercel/output/static/release-manifest.json', '{}');
  assert.throws(() => verifyBuild(f.root, projectRef, backendUrl), /tous les fichiers/);
  rmSync(join(f.root, '.vercel/output/static/release-manifest.json'));
  f.put('.vercel/output/static/style.css', 'altered');
  assert.throws(() => verifyBuild(f.root, projectRef, backendUrl), /tous les fichiers/);
  f.put('.vercel/output/static/style.css', 'body{}');
  rmSync(join(f.root, '.vercel/output/static/app.js'));
  assert.throws(() => verifyBuild(f.root, projectRef, backendUrl), /tous les fichiers/);
});

test('self-hosted BO manifests bind backend and proof to the approved HTTPS endpoint', (t) => {
  const f = fixture(t, 'backoffice');
  for (const dir of ['apps/backoffice/dist', '.vercel/output/static']) {
    const client = clientFixture('backoffice', 'app.js');
    f.put(`${dir}/index.html`, client.index);
    f.put(`${dir}/app.js`, client.js);
    rmSync(join(f.root, dir, 'z.js'));
  }
  assert.equal(verifyBuild(f.root, PRODUCTION_REF, SELF_HOSTED_PRODUCTION_URL).backendUrl, SELF_HOSTED_PRODUCTION_URL);
  assert.throws(() => verifyBuild(f.root, PRODUCTION_REF), /cible/);
  const options = { ...f.options, projectRef: PRODUCTION_REF, backendUrl: SELF_HOSTED_PRODUCTION_URL };
  assert.throws(() => createManifest(f.root, { ...options, proof: { sha, projectRef: PRODUCTION_REF, proofs: [] } }), /preuves/);
  const proof = { sha, projectRef: PRODUCTION_REF, backendUrl: SELF_HOSTED_PRODUCTION_URL, proofs: [] };
  const manifest = createManifest(f.root, { ...options, proof });
  assert.equal(manifest.backendUrl, SELF_HOSTED_PRODUCTION_URL);
  assert.equal(verifyManifest(f.root, manifest).verified, true);
  for (const dir of ['apps/backoffice/dist', '.vercel/output/static']) {
    f.put(`${dir}/app.js`, `const url="${SELF_HOSTED_PRODUCTION_URL}";const wrong="https://ikcyvlovptebroadgtvd.supabase.co";`);
  }
  assert.throws(() => verifyBuild(f.root, PRODUCTION_REF, SELF_HOSTED_PRODUCTION_URL), /cible/);
});

test('aucun manifeste sans origine compilée dans le JS, même si le HTML annonce le VPS', (t) => {
  const f = fixture(t);
  f.put(f.bundle + '/index.html', backendUrl);
  f.put(f.bundle + '/z.js', 'export {}');
  assert.throws(() => createManifest(f.root, f.options), /target/);
  f.put(f.bundle + '/z.js', JSON.stringify(backendUrl));
  f.put(f.bundle + '/second.mjs', 'const backendUrl="https://foreign.invalid/api"');
  assert.throws(() => createManifest(f.root, f.options), /target/);
});

test('POS et BO refusent une entrée sans cible ou indirecte malgré un chunk VPS résiduel', t => {
  for (const component of ['pos', 'backoffice']) for (const code of invalidEntries) {
    const f = fixture(t, component);
    const manifest = createManifest(f.root, f.options);
    for (const dir of component === 'pos' ? [f.bundle] : [f.bundle + '/static', 'apps/backoffice/dist']) {
      f.put(dir + '/stale.js', clientFixture(component).js);
      f.put(dir + '/z.js', code);
    }
    manifest.files = inventory(f.root, f.bundle);
    assert.throws(() => createManifest(f.root, f.options), /target/);
    assert.throws(() => verifyManifest(f.root, manifest), /target/);
    if (component === 'backoffice') assert.throws(() => verifyBuild(f.root, projectRef, backendUrl), /cible/);
  }
});
