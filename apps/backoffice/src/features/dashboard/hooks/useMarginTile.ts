// apps/backoffice/src/features/dashboard/hooks/useMarginTile.ts
//
// La tuile « Gross margin » et l'export CSV du tableau de bord lisent la MÊME
// résolution (`utils/marginTile.ts`) : la page et la bande appellent ce hook,
// les requêtes P&L partagent leur clé de cache (aucun aller-retour doublé).

import { useEffect, useState } from 'react';
import { toLocalDateStr } from '@breakery/domain';
import { useAuthStore } from '@/stores/authStore.js';
import { FINANCE_ACCESS, canAccess } from '@/layouts/financeAccess.js';
import type { DashboardKpis } from './useDashboardOverview.js';
import { useJournalGrossMargin } from './useJournalGrossMargin.js';
import { resolveMarginTile, type MarginTile } from '../utils/marginTile.js';

/**
 * Jour métier courant, qui SUIT le changement de jour : un onglet ouvert la
 * veille au soir ne doit pas interroger la veille sous « today ». Une horloge
 * d'une minute suffit ; un `setState` à valeur identique ne rend rien.
 */
export function useBusinessDay(tickMs = 60_000): string {
  const [day, setDay] = useState(() => toLocalDateStr(new Date()));
  useEffect(() => {
    const id = setInterval(() => { setDay(toLocalDateStr(new Date())); }, tickMs);
    return () => { clearInterval(id); };
  }, [tickMs]);
  return day;
}

export function useMarginTile(
  kpis: DashboardKpis | null,
  today: string,
  enabled = true,
): MarginTile | null {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const roleCode = useAuthStore((s) => s.user?.role_code);
  const canReadPnl = canAccess(FINANCE_ACCESS.profitLoss, hasPermission, roleCode);
  const journal = useJournalGrossMargin(
    today,
    enabled && canReadPnl && kpis !== null && kpis.gross_margin.restricted !== true,
  );
  if (kpis === null) return null;
  return resolveMarginTile(kpis.gross_margin, journal, canReadPnl);
}
