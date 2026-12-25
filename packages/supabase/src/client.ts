import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './types.generated.js';

// Vite substitutes a literal in POS and BO builds. The release plugin refuses
// to stamp a bundle unless it sees that literal in this module. Dev servers
// and unbundled tests have no pin and still cannot retarget a live singleton.
const compiledBackend = (import.meta as ImportMeta & { breakeryClientTarget?: string }).breakeryClientTarget;
let initializedBackend: string | undefined;
let _client: SupabaseClient<Database> | null = null;
let _accessToken: string | null = null;
let _onAuthError: ((status: number) => void) | null = null;
let _cloudEnabled = true;

/** Barrière POS uniquement ; le BO conserve le comportement par défaut. */
export function setSupabaseCloudEnabled(enabled: boolean): void {
  _cloudEnabled = enabled;
  if (!enabled) void _client?.realtime.disconnect();
  else if (_client?.realtime.getChannels().length) _client.realtime.connect();
}
export function isSupabaseCloudEnabled(): boolean { return _cloudEnabled; }

/**
 * Configuration injected on first {@link getSupabaseClient} call.
 *
 * @property url     - Supabase project URL (e.g. `http://localhost:54321` for local CLI).
 * @property anonKey - Supabase anon API key. Used as the `apikey` header alongside
 *                     the Authorization bearer token from {@link setSupabaseAccessToken}.
 */
export interface BreakerySupabaseConfig {
  url: string;
  anonKey: string;
}

/**
 * Set the PIN-issued access token used by the PostgREST/Realtime/Functions
 * clients. We do NOT call `supabase.auth.setSession()` because the PIN EF mints
 * HS256 JWTs while modern supabase CLI ships ES256-only GoTrue, which 403s on
 * `/auth/v1/user`. Instead, we inject the token directly into the Authorization
 * header on every request via a custom fetch.
 *
 * @param token - PIN-issued JWT (HS256) from {@link loginWithPin}, or `null` to clear.
 *
 * @example
 * ```ts
 * const res = await loginWithPin(url, { user_id, pin, device_type: 'pos' });
 * setSupabaseAccessToken(res.auth.access_token);
 * // subsequent supabase queries now carry Authorization: Bearer <token>
 * ```
 */
export function setSupabaseAccessToken(token: string | null): void {
  _accessToken = token;
  // P0-2 (audit 2026-06-12) : le realtime roule en WebSocket, pas via le fetch
  // wrapper — sans setAuth, les subscriptions postgres_changes s'authentifient
  // en anon (révoqué S20) et ne reçoivent aucun événement.
  _client?.realtime.setAuth(token).catch(() => undefined);
}

/**
 * Read the currently injected PIN access token.
 *
 * @returns The active token, or `null` if no user is signed in.
 */
export function getSupabaseAccessToken(): string | null {
  return _accessToken;
}

/**
 * Observe authenticated requests that come back 401 — i.e. the injected bearer
 * (PIN or kiosk JWT) was refused. The handler fires only when a token was
 * attached: anonymous traffic (pre-login RPCs) never triggers it. Consumers use
 * it to detect an expired/revoked session and re-probe or surface a re-auth
 * gate instead of letting every query fail silently.
 *
 * @param handler - Called with the HTTP status (401), or `null` to unregister.
 */
export function setSupabaseAuthErrorHandler(handler: ((status: number) => void) | null): void {
  _onAuthError = handler;
}

/**
 * Inject a kiosk JWT (from `kiosk-issue-jwt` EF) into the bearer header.
 *
 * Mechanically identical to {@link setSupabaseAccessToken} — both PIN and
 * kiosk tokens are HS256 signed with `SUPABASE_JWT_SECRET` and ride the same
 * custom-fetch wrapper. The wrapper exists to make intent explicit at call
 * sites (KDS/Display/Tablet boot vs. PIN login).
 *
 * @param token - Kiosk JWT (HS256), or `null` to clear.
 */
export function setSupabaseKioskAccessToken(token: string | null): void {
  _accessToken = token;
  // P0-2 : même propagation realtime que setSupabaseAccessToken — les écrans
  // kiosk (KDS/Display/Tablet) dépendent aussi de postgres_changes.
  _client?.realtime.setAuth(token).catch(() => undefined);
}

/**
 * Lazily create (or reuse) the singleton Supabase client.
 *
 * The client is configured with `autoRefreshToken: false` and
 * `persistSession: false` because session lifecycle is owned by the PIN
 * Edge Functions (see {@link loginWithPin}/{@link logoutSession}), not by
 * GoTrue. Authorization is injected by {@link setSupabaseAccessToken} via
 * a custom `global.fetch` wrapper.
 *
 * @param config - Required on first call. Subsequent configurations must match the active URL.
 * @returns The shared `SupabaseClient<Database>` instance.
 * @throws {Error} `Supabase client not initialized` if called without `config`
 *                  before the first initialization.
 */
export function getSupabaseClient(config?: BreakerySupabaseConfig): SupabaseClient<Database> {
  // Read once, before creating any transport and before returning a cached
  // client. A failed first call leaves the singleton uninitialized.
  const url = config?.url;
  if (config && (typeof url !== 'string' || !url ||
      (compiledBackend !== undefined && url !== compiledBackend) ||
      (initializedBackend !== undefined && url !== initializedBackend))) {
    throw new Error('Supabase client target mismatch');
  }
  if (_client) return _client;
  if (!config || !url) throw new Error('Supabase client not initialized — pass config on first call');
  _client = createClient<Database>(url, config.anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { 'x-app': 'breakery' },
      fetch: (input, init) => {
        // Réponse locale non-retryable par supabase-js : aucun paquet ne sort.
        if (!_cloudEnabled) return Promise.resolve(new Response(JSON.stringify({ code: 'CLOUD_SESSION_NOT_VALIDATED', message: 'Cloud session awaits validation' }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }));
        const headers = new Headers(init?.headers);
        const hadToken = _accessToken !== null;
        if (_accessToken) {
          headers.set('Authorization', `Bearer ${_accessToken}`);
          headers.set('apikey', config.anonKey);
        }
        return fetch(input, { ...init, headers }).then((res) => {
          if (res.status === 401 && hadToken && _onAuthError) {
            // The observer must never break the request path.
            try { _onAuthError(res.status); } catch { /* observer error swallowed */ }
          }
          return res;
        });
      },
    },
  });
  initializedBackend = url;
  // Le SDK rafraîchit le token après chaque join et à la reconnexion.
  // Son fournisseur GoTrue ignore les JWT PIN/kiosk et écraserait setAuth()
  // avec anon. Préserver son repli, mais privilégier notre bearer courant.
  const sdkRealtimeAccessToken = _client.realtime.accessToken;
  _client.realtime.accessToken = async () => {
    if (_accessToken) return _accessToken;
    const fallback = await sdkRealtimeAccessToken?.();
    return _accessToken ?? fallback ?? config.anonKey;
  };
  // Toute reconnexion, y compris depuis subscribe() ou un timer, passe ici.
  const connect = _client.realtime.connect.bind(_client.realtime);
  _client.realtime.connect = () => { if (_cloudEnabled) connect(); };
  // Reload flow : authStore réinjecte le token persisté AVANT le premier accès
  // au client — ré-applique-le au RealtimeClient fraîchement créé.
  if (_accessToken) _client.realtime.setAuth(_accessToken).catch(() => undefined);
  return _client;
}

/**
 * Reset the singleton client and clear the access token. Intended for tests
 * (forces a fresh `createClient` on next {@link getSupabaseClient} call).
 */
export function resetSupabaseClient(): void {
  _client = null;
  initializedBackend = undefined;
  _accessToken = null;
  _onAuthError = null;
  _cloudEnabled = true;
}
