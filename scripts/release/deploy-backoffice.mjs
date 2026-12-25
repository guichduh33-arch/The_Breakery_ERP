import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { verifyBuild } from './verify-build.mjs';
import { verifyManifest } from './manifest.mjs';
import { safePath } from './bundle-files.mjs';
import { isMain, ROOT } from '../agents/lib.mjs';
import { validateProject, validateSha } from './preflight.mjs';
import { productionBackendUrl, requireReleaseProofs } from './verify-shop.mjs';

/** Les deux modes utilisent les mêmes précontrôles et le même bundle vérifié. */
export function deploymentArgs(env) {
  validateSha(env.RELEASE_SHA);
  validateProject(env.SUPABASE_PROJECT_REF_PRODUCTION);
  productionBackendUrl(env.SUPABASE_PROJECT_REF_PRODUCTION, env.SUPABASE_BACKEND_URL_PRODUCTION);
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REF !== 'refs/heads/master' ||
      env.RELEASE_ENABLED !== 'true' || env.RELEASE_APPROVED !== 'true') {
    throw new Error('Publication réservée au workflow Production approuvé sur master.');
  }
  for (const name of ['VERCEL_TOKEN', 'VERCEL_ORG_ID', 'VERCEL_PROJECT_ID']) {
    if (typeof env[name] !== 'string' || !env[name].trim()) throw new Error(`Configuration absente : ${name}`);
  }
  const mode = env.RELEASE_STAGE_ONLY ?? 'false';
  if (!['true', 'false'].includes(mode)) throw new Error('RELEASE_STAGE_ONLY doit être true ou false.');
  return ['deploy', '--prebuilt', '--prod', '--yes',
    ...(mode === 'true' ? ['--skip-domain'] : []), '--meta', `githubCommitSha=${env.RELEASE_SHA}`];
}

export function checkVercelTarget(env, root = ROOT) {
  const target = productionBackendUrl(env.SUPABASE_PROJECT_REF_PRODUCTION, env.SUPABASE_BACKEND_URL_PRODUCTION);
  const pulled = parseEnv(readFileSync(safePath(root, '.vercel/.env.production.local'), 'utf8'));
  if (pulled.VITE_SUPABASE_URL !== target || (env.VITE_SUPABASE_URL !== undefined && env.VITE_SUPABASE_URL !== target))
    throw new Error('Cible Vercel différente du VPS de production.');
}

export function deployBackoffice(env, execute = spawnSync, root = ROOT) {
  const args = deploymentArgs(env);
  const manifest = JSON.parse(readFileSync(safePath(root, '.release-manifests/backoffice/release-manifest.json'), 'utf8'));
  if (manifest.component !== 'backoffice' || manifest.sourceSha !== env.RELEASE_SHA ||
      manifest.backendUrl !== env.SUPABASE_BACKEND_URL_PRODUCTION)
    throw new Error('Manifeste BO incompatible avec la publication.');
  verifyBuild(root, manifest.projectRef, manifest.backendUrl);
  verifyManifest(root, manifest);
  requireReleaseProofs(manifest.sourceSha, manifest.proofs);
  // Le jeton reste dans l'environnement ; il n'entre ni dans les arguments ni dans le reçu.
  const result = execute('vercel', args, { env, stdio: 'inherit' });
  if (result.error) throw new Error('Vercel CLI indisponible.', { cause: result.error });
  if (result.status !== 0) throw new Error(`Déploiement Vercel non réussi (code ${result.status ?? 'inconnu'}).`);
  return { sourceSha: env.RELEASE_SHA, staged: env.RELEASE_STAGE_ONLY === 'true' };
}

if (isMain(import.meta.url)) {
  try {
    if (process.argv.length === 3 && process.argv[2] === '--check-target') checkVercelTarget(process.env);
    else if (process.argv.length === 2) console.log(JSON.stringify(deployBackoffice(process.env)));
    else throw new Error('Option inconnue.');
  }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
