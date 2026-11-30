// apps/backoffice/src/features/dashboard/hooks/useJournalGrossMargin.ts
//
// Lot F6-02 (décision D3 de Mamat, 2026-11-30) — la tuile « Gross margin » du
// tableau de bord affiche LA MÊME marge brute que le compte de résultat :
// celle du journal (famille `get_profit_loss`), lue par le hook existant du
// P&L — même clé de cache que la page P&L, aucune RPC nouvelle.
//
// Avant : la tuile lisait `kpis.gross_margin` de `get_dashboard_overview`,
// calculée au coût COURANT des produits (`basis = 'current_cost_price'`) ;
// cliquer dessus pour vérifier aurait mené à un autre nombre.
//
// Décision de Mamat du 2026-11-30 (révision de D3) : tant qu'AUCUNE session
// du jour n'est clôturée, la tuile garde l'estimation au coût courant du
// tableau de bord ; elle bascule sur ce chiffre dès que le P&L du jour porte
// une écriture. Arbitrage dans `utils/marginTile.ts`.
//
// Conséquence assumée et dite dans la tuile : le P&L ne lit que les écritures
// des sessions de caisse CLÔTURÉES (`closed_shift_journal_entries_v1`). Tant
// que la session du jour est ouverte, la marge du jour n'a pas encore de base.
//
// Les comparaisons (veille, J-7) restent en POINTS, sur la même base.

import { useProfitLoss, type ProfitLoss } from '@/features/reports/hooks/useProfitLoss.js';

/** Jour ISO décalé de `days` jours — arithmétique de calendrier, sans fuseau. */
export function shiftIsoDay(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Taux de marge brute du P&L (gross profit ÷ revenue), `null` sans revenu. */
export function pnlMarginPct(pnl: ProfitLoss | undefined): number | null {
  if (pnl === undefined || pnl.revenue.total <= 0) return null;
  return (pnl.gross_profit / pnl.revenue.total) * 100;
}

export interface JournalGrossMargin {
  value:           number | null;
  vs_yesterday_pt: number | null;
  vs_d7_pt:        number | null;
  isLoading:       boolean;
  isError:         boolean;
  /**
   * Vrai dès que le P&L du jour porte une écriture, donc dès qu'une session
   * du jour est clôturée. Faux tant que le P&L du jour est vide.
   */
  hasJournal:      boolean;
}

function diff(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : a - b;
}

export function useJournalGrossMargin(today: string, enabled: boolean): JournalGrossMargin {
  const yesterday = shiftIsoDay(today, -1);
  const d7        = shiftIsoDay(today, -7);
  const cur  = useProfitLoss(today, today, null, { enabled });
  const yest = useProfitLoss(yesterday, yesterday, null, { enabled });
  const week = useProfitLoss(d7, d7, null, { enabled });
  const value = pnlMarginPct(cur.data);
  return {
    value,
    vs_yesterday_pt: diff(value, pnlMarginPct(yest.data)),
    vs_d7_pt:        diff(value, pnlMarginPct(week.data)),
    isLoading:       enabled && cur.isLoading,
    isError:         cur.isError,
    hasJournal:      cur.data !== undefined
      && (cur.data.lines.length > 0 || cur.data.revenue.total !== 0),
  };
}
