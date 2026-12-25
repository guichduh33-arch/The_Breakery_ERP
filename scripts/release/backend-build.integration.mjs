// Après les builds POS et BO avec clé factice et origine VPS, lancer
// node --test scripts/release/backend-build.integration.mjs depuis la racine.
// La CI de gouvernance sans dépendances exécute séparément les *.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createManifest, verifyManifest } from './manifest.mjs';
import { verifyBuild } from './verify-build.mjs';
import { PRODUCTION_REF, SELF_HOSTED_PRODUCTION_URL } from './verify-shop.mjs';
import { createRequire } from 'node:module';
import { checkClient } from './vite-backend.mjs';
import { invalidEntries } from './backend-fixture.mjs';

for (const component of ['pos', 'backoffice']) test('Vite et substitution du script actif ' + component, t => {
  const root = mkdtempSync(join(tmpdir(), 'backend-vite-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = 'apps/' + component + '/dist';
  const dirs = [join(root, source)];
  if (component === 'backoffice') dirs.push(join(root, '.vercel/output/static'));
  for (const dir of dirs) cpSync(source, dir, { recursive: true });
  cpSync('pnpm-lock.yaml', join(root, 'pnpm-lock.yaml'));
  const options = { component, sha: 'a'.repeat(40), projectRef: PRODUCTION_REF, backendUrl: SELF_HOSTED_PRODUCTION_URL };
  const manifest = createManifest(root, options);
  assert.ok(verifyManifest(root, manifest).verified);
  const verify = () => verifyBuild(root, options.projectRef, options.backendUrl);
  if (component === 'backoffice') assert.ok(verify().verified);
  const html = readFileSync(join(dirs[0], 'index.html'), 'utf8');
  const [, entry] = html.match(/<script type="module" crossorigin src="\/([^"]+)"/);
  const original = readFileSync(join(dirs[0], entry), 'utf8');
  const fromApp = createRequire(join(process.cwd(), 'apps', component, 'package.json'));
  const { parseAst } = createRequire(fromApp.resolve('vite'))('rollup/parseAst');
  checkClient(parseAst(original), options.backendUrl);
  const redirected = 'const wrongTarget="https://other.invalid/api";' +
    original.replace(/url:[\w$]+\.VITE_SUPABASE_URL,anonKey:/, 'url:wrongTarget,anonKey:');
  assert.notEqual(redirected.slice(redirected.indexOf(';') + 1), original);
  assert.throws(() => checkClient(parseAst(redirected), options.backendUrl), /target/);
  for (const code of [...invalidEntries, redirected, original + '\n' + invalidEntries[1]]) {
    for (const dir of dirs) {
      writeFileSync(join(dir, 'stale.js'), original);
      writeFileSync(join(dir, entry), code);
    }
    assert.throws(() => createManifest(root, options), /target/);
    if (component === 'backoffice') assert.throws(verify, /cible/);
  }
});
