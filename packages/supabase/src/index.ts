export {
  getSupabaseClient,
  resetSupabaseClient,
  setSupabaseAccessToken,
  setSupabaseCloudEnabled,
  isSupabaseCloudEnabled,
  setSupabaseKioskAccessToken,
  getSupabaseAccessToken,
  setSupabaseAuthErrorHandler,
  type BreakerySupabaseConfig,
} from './client.js';
export type { Database, Json } from './types.generated.js';
// Project-wide typed Supabase client. Re-exported here so app/edge code can type
// a client as SupabaseClient<Database> WITHOUT taking a direct dep on
// @supabase/supabase-js (keeps apps decoupled — cf. apps/pos lanHub.ts decoupling).
import type { SupabaseClient as SupabaseClientGeneric } from '@supabase/supabase-js';
import type { Database as DatabaseGenerated } from './types.generated.js';
export type TypedSupabaseClient = SupabaseClientGeneric<DatabaseGenerated>;
export * from './enums.js';
export { hasPermission, hasAnyPermission, type PermissionCode } from './rls/permissions.js';
export { loginWithPin, getSession, logoutSession, changePin, recordSessionActivity } from './auth/pinAuth.js';
export { startSessionActivity } from './auth/sessionActivity.js';
export { createSessionRevocations } from './auth/sessionRevocations.js';
export type { RevocationStatus } from './auth/sessionRevocations.js';
export type { LoginRequest, LoginResponse, LoginError, ChangePinRequest } from './auth/pinAuth.js';
export { issueKioskJwt } from './auth/kioskAuth.js';
export type {
  KioskScope,
  KioskIssueRequest,
  KioskIssueResponse,
  KioskIssueError,
} from './auth/kioskAuth.js';
export { SETTINGS_CATEGORIES, SETTING_KEYS, LOYALTY_SETTING_KEYS } from './settings-keys.js';
export type { SettingsCategory, SettingKey, LoyaltySettingKey } from './settings-keys.js';
