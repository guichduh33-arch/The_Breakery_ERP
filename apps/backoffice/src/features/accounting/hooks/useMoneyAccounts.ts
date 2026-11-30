// apps/backoffice/src/features/accounting/hooks/useMoneyAccounts.ts
//
// Lot F1 — résout les clés de mapping en comptes lisibles pour les aperçus de
// gestes d'argent. `accounting_mappings` se lit par tout compte connecté
// (RLS `auth_read`, relevée sur la base dev le 2026-11-30) ; pendant le
// chargement ou après un échec, le repli de `accountRefs.ts` répond. Un aperçu
// ne bloque jamais un geste.

import { useCallback } from 'react';
import { useMappings } from '@/features/accounting-mappings/hooks/useMappings.js';
import { resolveMoneyAccount, type AccountRef, type MoneyMappingKey } from '../utils/accountRefs.js';

export function useMoneyAccounts(): (key: MoneyMappingKey) => AccountRef {
  const mappings = useMappings();
  const data = mappings.data;
  return useCallback((key: MoneyMappingKey) => resolveMoneyAccount(key, data), [data]);
}
