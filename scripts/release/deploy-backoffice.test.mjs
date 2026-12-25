import { clientFixture } from './backend-fixture.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createManifest } from './manifest.mjs';
import { PRODUCTION_REF, SELF_HOSTED_PRODUCTION_URL } from './verify-shop.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { checkVercelTarget, deployBackoffice, deploymentArgs } from './deploy-backoffice.mjs';

const env = {
  RELEASE_SHA: 'a'.repeat(40), SUPABASE_PROJECT_REF_PRODUCTION: PRODUCTION_REF, SUPABASE_BACKEND_URL_PRODUCTION: SELF_HOSTED_PRODUCTION_URL,
  GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/master',
  RELEASE_ENABLED: 'true', RELEASE_APPROVED: 'true', RELEASE_STAGE_ONLY: 'false',
  VERCEL_TOKEN: 'test-only-placeholder', VERCEL_ORG_ID: 'org', VERCEL_PROJECT_ID: 'project',
};

test('master ne déclenche pas une publication Git avant les contrôles du workflow', () => {
  for (const path of ['../../vercel.json', '../../apps/backoffice/vercel.json']) {
    const config = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
    assert.deepEqual(config.git.deploymentEnabled, { master: false });
  }
});

test('publication normale conservée ; staging ajoute seulement le flag fixe sans bascule de domaine', () => {
  const normal = deploymentArgs(env);
  const staged = deploymentArgs({ ...env, RELEASE_STAGE_ONLY: 'true' });
  assert.deepEqual(normal, ['deploy', '--prebuilt', '--prod', '--yes', '--meta', `githubCommitSha=${env.RELEASE_SHA}`]);
  assert.deepEqual(staged.filter(arg => arg !== '--skip-domain'), normal);
  assert.equal(staged.filter(arg => arg === '--skip-domain').length, 1);
  assert.deepEqual(deploymentArgs({ ...env, RELEASE_STAGE_ONLY: undefined }), normal);
  assert.equal(staged.some(arg => arg.includes(env.VERCEL_TOKEN) || arg.startsWith('--token')), false);
});

test('aucune CLI lancée avec mode ambigu, cible dev, SHA ou confirmation invalide', () => {
  const invalid = [
    ...[undefined, '', ' ', 'https://unknown.invalid', `https://${PRODUCTION_REF}.supabase.co`]
      .map(SUPABASE_BACKEND_URL_PRODUCTION => ({ SUPABASE_BACKEND_URL_PRODUCTION })),
    { RELEASE_STAGE_ONLY: '' }, { RELEASE_STAGE_ONLY: 'TRUE' }, { RELEASE_STAGE_ONLY: '1' },
    { RELEASE_STAGE_ONLY: '--skip-domain --scope other' }, { RELEASE_SHA: 'master' },
    { SUPABASE_PROJECT_REF_PRODUCTION: 'ikcyvlovptebroadgtvd' },
    { RELEASE_APPROVED: 'false' }, { RELEASE_ENABLED: 'false' },
    { GITHUB_ACTIONS: 'false' }, { GITHUB_REF: 'refs/heads/other' },
    { VERCEL_TOKEN: '' }, { VERCEL_ORG_ID: '' }, { VERCEL_PROJECT_ID: '' },
  ];
  for (const patch of invalid) {
    let called = false;
    assert.throws(() => deployBackoffice({ ...env, ...patch }, () => { called = true; return { status: 0 }; }));
    assert.equal(called, false);
  }
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'bo-production-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(path, value) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), value);
  }
  for (const dir of ['apps/backoffice/dist', '.vercel/output/static']) {
    const client = clientFixture('backoffice', 'app.js');
    put(dir + '/index.html', client.index);
    put(dir + '/app.js', client.js);
  }
  put('pnpm-lock.yaml', 'test');
  const proof = { sha: env.RELEASE_SHA, projectRef: PRODUCTION_REF, backendUrl: SELF_HOSTED_PRODUCTION_URL,
    proofs: ['ci.yml','pgtap-pr.yml'].map(workflow => ({ workflow, sha: env.RELEASE_SHA, runId: 1, runAttempt: 1 })) };
  const manifest = createManifest(root, { proof, component: 'backoffice', sha: env.RELEASE_SHA,
    projectRef: PRODUCTION_REF, backendUrl: SELF_HOSTED_PRODUCTION_URL });
  return { root, put, manifest, path: '.release-manifests/backoffice/release-manifest.json' };
}

test('Vercel refuse la mauvaise configuration avant build et les manifestes absents ou contradictoires', (t) => {
  const { root, put, manifest, path } = fixture(t);
  const set = (url) => put('.vercel/.env.production.local', 'VITE_SUPABASE_URL=' + url);
  set('https://wrong.invalid');
  assert.throws(() => checkVercelTarget(env, root), /Vercel/);
  set(SELF_HOSTED_PRODUCTION_URL);
  checkVercelTarget(env, root);
  assert.throws(() => checkVercelTarget({ ...env, VITE_SUPABASE_URL: '' }, root), /Vercel/);
  let called = false;
  const run = () => deployBackoffice(env, () => { called = true; return { status: 0 }; }, root);
  assert.throws(run);
  for (const patch of [{ backendUrl: undefined }, { backendUrl: 'https://wrong.invalid' }, { sourceSha: 'b'.repeat(40) }]) {
    put(path, JSON.stringify({ ...manifest, ...patch }));
    assert.throws(run, /Manifeste/);
  }
  put(path, JSON.stringify({ ...manifest, proofs: [] }));
  assert.throws(run, /release proofs/);
  assert.equal(called, false);
});

test('CLI factice reçoit le bundle préconstruit et son environnement ; aucun reçu réussi après échec', (t) => {
  const { root, put, manifest, path } = fixture(t);
  put(path, JSON.stringify(manifest));
  const stagedEnv = { ...env, RELEASE_STAGE_ONLY: 'true' };
  let calls = 0;
  assert.deepEqual(deployBackoffice(stagedEnv, (command, args, options) => {
    calls += 1;
    assert.equal(command, 'vercel');
    assert.equal(options.env, stagedEnv);
    assert.equal(options.stdio, 'inherit');
    assert.equal(args.includes('--prebuilt'), true);
    assert.equal(args.includes('--skip-domain'), true);
    return { status: 0 };
  }, root), { sourceSha: env.RELEASE_SHA, staged: true });
  assert.equal(calls, 1);
  assert.throws(() => deployBackoffice(env, () => ({ status: 7 }), root), /code 7/);
  assert.throws(() => deployBackoffice(env, () => ({ status: null, error: new Error('missing') }), root), /indisponible/);
});

test('workflow : protections, précontrôles et manifeste restent communs aux deux modes', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/production-backoffice.yml', import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n');
  assert.match(workflow, /stage_only:\s*\n\s*description:.*\n\s*required: true\n\s*type: boolean\n\s*default: false/);
  assert.match(workflow, /environment: Production/);
  assert.match(workflow, /group: backoffice-production\s*\n\s*cancel-in-progress: false/);
  assert.match(workflow, /RELEASE_STAGE_ONLY: \$\{\{ inputs.stage_only \}\}/);
  assert.equal([...workflow.matchAll(/node scripts\/release\/preflight\.mjs/g)].length >= 2, true);
  const check = workflow.indexOf('deploy-backoffice.mjs --check-target');
  assert.ok(check > workflow.indexOf('vercel pull') && check < workflow.indexOf('vercel build --prod'));
  const finalPreflight = workflow.lastIndexOf('node scripts/release/preflight.mjs');
  const verifyManifest = workflow.lastIndexOf('node scripts/release/manifest.mjs backoffice --verify');
  const deploy = workflow.lastIndexOf('node scripts/release/deploy-backoffice.mjs');
  assert.equal(finalPreflight < verifyManifest && verifyManifest < deploy, true);
  assert.match(workflow.slice(workflow.lastIndexOf('      - name:')), /set -euo pipefail/);
  assert.doesNotMatch(workflow, /continue-on-error:\s*true|--token(?:=|\s)/);
});
