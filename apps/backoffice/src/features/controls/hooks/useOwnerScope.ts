import { useEffect, useState } from 'react';
import { useAuthStore } from '@/stores/authStore.js';

// Un renouvellement, même dans la même seconde, ne réutilise pas les preuves.
// Le snapshot est remplacé par authStore. Aucun jeton dans la clé ni dans le journal.
const scopes = new WeakMap<object, number>();
let nextScope = 0;

function scopeOf(snapshot: object) {
  const known = scopes.get(snapshot);
  if (known !== undefined) return known;
  const id = ++nextScope;
  scopes.set(snapshot, id);
  return id;
}

export function useOwnerScope() {
  const profile = useAuthStore(s => s.user);
  const signedIn = useAuthStore(s => s.isAuthenticated);
  const snapshot = useAuthStore(s => s.authSnapshot);
  const exp = snapshot?.expires_at;
  const [expired, setExpired] = useState<number>();
  useEffect(() => {
    if (exp === undefined || !Number.isFinite(exp)) return;
    const timer = window.setTimeout(() => setExpired(exp), Math.max(0, exp * 1000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [exp]);
  return signedIn && profile?.role_code === 'SUPER_ADMIN' && profile.id && snapshot
    && exp !== undefined && Number.isSafeInteger(exp) && exp !== expired && exp * 1000 > Date.now()
    ? [profile.id, exp, scopeOf(snapshot)] as const : null;
}
