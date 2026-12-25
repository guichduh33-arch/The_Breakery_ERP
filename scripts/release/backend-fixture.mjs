import { backendStamp, SELF_HOSTED_PRODUCTION_URL as approved } from './verify-shop.mjs';

export const invalidEntries = [
  'console.log("no client")',
  'const x="https://other.invalid/api";createClient(x,key)',
  'const x="https://erp-api.the-breakery.com.attacker.invalid/api";createClient(x,key)',
];

export function clientFixture(component = 'pos', path = 'assets/main.js', url = approved) {
  const js = `function getSupabaseClient(c){if(c.url!=="${url}")throw Error("Supabase client target mismatch")}const cfg={VITE_SUPABASE_URL:"${url}"},e=parseAppEnv(cfg),client=getSupabaseClient({url:e.VITE_SUPABASE_URL,anonKey:e.VITE_SUPABASE_ANON_KEY});`;
  const html = `<script type="module" crossorigin src="/${path}"></script>`;
  return { js, index: html + backendStamp(component, url, html, new Map([[path, js]])) };
}
