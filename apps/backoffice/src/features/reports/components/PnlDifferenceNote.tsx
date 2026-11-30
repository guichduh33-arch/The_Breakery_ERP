// apps/backoffice/src/features/reports/components/PnlDifferenceNote.tsx
//
// Lot F6-02 (décision D3 de Mamat, 2026-11-30) — aucune paire de chiffres
// homonymes sans explication. Un écran qui affiche une marge ou une charge
// calculée AUTREMENT que le compte de résultat garde son chiffre, mais nomme sa
// base et porte cette ligne : « Why this differs from P&L », l'écart chiffré,
// et un lien vers le P&L de la MÊME période.
//
// Le P&L est lu par son hook existant (même clé de cache que la page P&L) :
// aucune RPC nouvelle. Sans le droit de lire le P&L, la ligne garde
// l'explication mais tait le chiffre du P&L — un lien vers un écran refusé
// renverrait au tableau de bord.

import type { JSX } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { FINANCE_ACCESS, canAccess } from '@/layouts/financeAccess.js';
import { useProfitLoss, type ProfitLoss } from '@/features/reports/hooks/useProfitLoss.js';
import { buildDrilldownUrl } from '@/features/reports/utils/buildDrilldownUrl.js';
import { formatIdrFull } from '@/features/reports/utils/chartColors.js';

export interface PnlDifferenceNoteProps {
  /** Nom du chiffre de cet écran, base de calcul comprise. */
  thisLabel: string;
  thisValue: number | undefined;
  /** Nom du chiffre homonyme du P&L. */
  pnlLabel: string;
  pick: (pnl: ProfitLoss) => number;
  start: string;
  end: string;
  /** Pourquoi les deux bases diffèrent, en une phrase. */
  reason: string;
  testId: string;
  /** Marge externe (défaut : `mt-3`, sous un bloc qui précède). */
  className?: string;
}

/** Écart entre le chiffre de l'écran et celui du P&L (écran − P&L). */
export function pnlGap(thisValue: number, pnlValue: number): number {
  return Math.round((thisValue - pnlValue) * 100) / 100;
}

export function PnlDifferenceNote({
  thisLabel, thisValue, pnlLabel, pick, start, end, reason, testId, className = 'mt-3',
}: PnlDifferenceNoteProps): JSX.Element {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const roleCode = useAuthStore((s) => s.user?.role_code);
  const canReadPnl = canAccess(FINANCE_ACCESS.profitLoss, hasPermission, roleCode);
  const pnl = useProfitLoss(start, end, null, { enabled: canReadPnl });
  const href = buildDrilldownUrl('profit_loss', '', { start, end });
  const pnlValue = pnl.data !== undefined ? pick(pnl.data) : undefined;

  return (
    <div
      className={`${className} rounded-md border border-border-subtle bg-surface-inert px-3 py-2 text-xs text-text-secondary`}
      data-testid={testId}
    >
      <p className="font-semibold text-text-primary">Why this differs from P&amp;L</p>
      <p className="mt-0.5">{reason}</p>
      {canReadPnl && thisValue !== undefined && pnlValue !== undefined && (
        <p className="mt-1" data-testid={`${testId}-gap`}>
          {thisLabel} <span className="font-data tabular-nums">{formatIdrFull(thisValue)}</span>
          {' · '}{pnlLabel} <span className="font-data tabular-nums">{formatIdrFull(pnlValue)}</span>
          {' · '}difference{' '}
          <span className="font-data tabular-nums">{formatIdrFull(pnlGap(thisValue, pnlValue))}</span>
        </p>
      )}
      {canReadPnl && href !== null && (
        <Link
          to={href}
          className={`mt-1 inline-block text-gold hover:underline ${FOCUS_RING}`}
          data-testid={`${testId}-link`}
        >
          Open the P&amp;L for the same period
        </Link>
      )}
    </div>
  );
}
