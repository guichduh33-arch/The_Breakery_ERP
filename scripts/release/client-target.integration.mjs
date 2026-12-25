// node --test scripts/release/client-target.integration.mjs (avec dépendances).
// Builds en mémoire, SDK remplacé et aucun transport disponible dans le test.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { backendEvidence } from './vite-backend.mjs';
import { PRODUCTION_REF, SELF_HOSTED_PRODUCTION_URL as prod, VALIDATION_URL } from './verify-shop.mjs';

const cloud = `https://${PRODUCTION_REF}.supabase.co`;
const dev = 'https://ikcyvlovptebroadgtvd.supabase.co';
const indirect = 'https://other.invalid/api';
const config = url => ({ url, anonKey: 'fixture-only' });
const appDir = app => join(process.cwd(), 'apps', app);
async function vite(app) {
  const local = createRequire(join(appDir(app), 'package.json'));
  return import(pathToFileURL(join(local.resolve('vite/package.json'), '../dist/node/index.js')).href);
}

for (const app of ['pos', 'backoffice']) {
  for (const [bad, early] of [[indirect, true], [dev, true], [cloud, true], [indirect, false]]) {
    test(`${app} refuse une initialisation ${early ? 'avant' : 'après'} le client officiel (${new URL(bad).hostname})`, async t => {
      const { build } = await vite(app);
      for (const [name, value] of Object.entries({ VITE_SUPABASE_URL: prod, VITE_SUPABASE_ANON_KEY: 'fixture-only' })) {
        const previous = process.env[name];
        t.after(() => {
          if (previous === undefined) delete process.env[name];
          else process.env[name] = previous;
        });
        process.env[name] = value;
      }
      await assert.rejects(build({
        root: appDir(app), envFile: false, logLevel: 'silent',
        build: { write: false },
        plugins: [{
          name: 'extra-call-regression', enforce: 'pre',
          transform(source, id) {
            if (!id.endsWith('/src/lib/supabase.ts')) return;
            const extra = `const wrong = "${bad}";
              getSupabaseClient({url:wrong,anonKey:"fixture-only"});\n`;
            return early ? source.replace('const env =', extra + 'const env =') : source + '\n' + extra;
          },
        }],
      }), /Unexpected Supabase initializer count/);
    });
  }

  for (const target of [prod, VALIDATION_URL, dev]) test(app + ' singleton ' + new URL(target).hostname, async () => {
    const { build } = await vite(app);
    const plugin = backendEvidence(app);
    const bundle = await build({
      root: appDir(app), configFile: false, envFile: false, logLevel: 'silent',
      plugins: [{ name: 'pin-only', configResolved(resolved) {
        plugin.configResolved({ env: { VITE_SUPABASE_URL: target }, environments: resolved.environments });
      } }],
      build: {
        write: false, lib: { entry: join(process.cwd(), 'packages/supabase/src/client.ts'), formats: ['cjs'] },
        rollupOptions: { external: ['@supabase/supabase-js'] },
      },
    });
    const created = [];
    const api = {};
    runInNewContext(bundle[0].output[0].code, {
      exports: api,
      require(name) {
        assert.equal(name, '@supabase/supabase-js');
        return { createClient(url) {
          created.push(url);
          return { realtime: { connect() {} } };
        } };
      },
    });
    for (const bad of [indirect, dev, cloud, prod, VALIDATION_URL, prod + '.invalid', target + '/', '']) {
      if (bad === target) continue;
      api.resetSupabaseClient();
      created.length = 0;
      assert.throws(() => api.getSupabaseClient(config(bad)), /target mismatch/);
      assert.throws(() => api.getSupabaseClient(), /not initialized/);
      assert.deepEqual(created, []);
      let reads = 0;
      const client = api.getSupabaseClient({ ...config(target), get url() { return ++reads === 1 ? target : bad; } });
      assert.throws(() => api.getSupabaseClient(config(bad)), /target mismatch/);
      assert.equal(api.getSupabaseClient(), client);
      assert.equal(api.getSupabaseClient(config(target)), client);
      assert.deepEqual(created, [target]);
      assert.equal(reads, 1);
    }
  });
}
