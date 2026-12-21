// A recovery/import identity follows the database lineage, not its current host.
// Only the explicitly approved production replacement and genuine hosted projects
// carry a recognized identity. Unrecognized origins fail closed.
export function backendProjectRef(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        url.pathname !== '/' || url.search || url.hash) return '';
    if (url.hostname === 'erp-api.the-breakery.com') return 'yjhhhmjgsmyzyymvixot';
    return /^([a-z0-9]{20})\.supabase\.co$/.exec(url.hostname)?.[1] ?? '';
  } catch {
    return '';
  }
}
