import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain, ROOT } from '../agents/lib.mjs';
import { inventory } from './bundle-files.mjs';
import { validateProject } from './preflight.mjs';
import { productionBackendUrl, verifyCompiledBackend } from './verify-shop.mjs';

export function verifyBuild(root, projectRef, backendUrl) {
  validateProject(projectRef);
  const expected = productionBackendUrl(projectRef, backendUrl);
  const output = join(root, '.vercel/output/static');
  const localFiles = inventory(root, 'apps/backoffice/dist');
  const outputFiles = inventory(root, '.vercel/output/static');
  if (!localFiles.some((file) => file.path === 'index.html') || JSON.stringify(localFiles) !== JSON.stringify(outputFiles))
    throw new Error('La sortie Vercel ne correspond pas à tous les fichiers du bundle BO construit.');
  const scripts = outputFiles.filter((file) => /\.(?:[cm]?js|html)$/i.test(file.path)).map((file) => file.path);
  try { verifyCompiledBackend(scripts, file => readFileSync(join(output, file), 'utf8'), expected, 'backoffice'); }
  catch (error) { throw new Error('Le bundle doit référencer uniquement la cible Supabase production confirmée.', { cause: error }); }
  return { verified: true, scripts: scripts.length, target: projectRef, backendUrl: expected };
}
if (isMain(import.meta.url)) {
  try { console.log(JSON.stringify(verifyBuild(ROOT, process.env.SUPABASE_PROJECT_REF_PRODUCTION, process.env.SUPABASE_BACKEND_URL_PRODUCTION))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
