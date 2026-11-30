// apps/backoffice/src/features/dashboard/utils/marginTile.ts
//
// Tuile « Gross margin » du tableau de bord — quel chiffre, sur quelle base.
//
// Décision D3 de Mamat (2026-11-30), révisée le même jour :
//   • tant qu'AUCUNE session du jour n'est clôturée (P&L du jour vide), la
//     tuile montre l'estimation au coût courant servie par
//     `get_dashboard_overview` (`kpis.gross_margin`), libellée « Live estimate
//     (current cost) », avec SES comparaisons (même base des deux côtés) ;
//   • dès qu'une session est clôturée, elle montre la marge du P&L (journal),
//     le même chiffre que l'état. Ce P&L du jour ne couvre que les sessions
//     clôturées : le comparer à une veille complète mélangerait une journée
//     partielle et une journée entière. Les comparaisons sont donc MASQUÉES
//     dans ce mode, et la note le dit.
//   • sans le droit de lire le P&L, la tuile reste sur l'estimation (choix
//     d'implémentation : l'estimation est déjà servie à ce rôle par la RPC du
//     tableau de bord, et son libellé dit sa base).
//   • pendant le chargement du P&L : un tiret neutre, sans affirmation.

import type { GrossMarginKpi } from '../hooks/useDashboardOverview.js';
import type { JournalGrossMargin } from '../hooks/useJournalGrossMargin.js';

export type MarginTileMode = 'restricted' | 'loading' | 'estimate' | 'journal';

export interface MarginTile {
  mode:          MarginTileMode;
  value:         number | null;
  /** Comparaisons affichables (base comparable), sinon `null`. */
  vsYesterdayPt: number | null;
  vsD7Pt:        number | null;
  /** Faux quand aucune comparaison ne doit être montrée (mode journal partiel). */
  showDeltas:    boolean;
  note:          string;
  /** La tuile mène au P&L seulement quand elle en montre le chiffre. */
  linksToPnl:    boolean;
}

export const ESTIMATE_NOTE = 'Live estimate (current cost)';
export const JOURNAL_NOTE = 'P&L · closed shifts so far · no comparison until the day is closed';

export function resolveMarginTile(
  kpi: GrossMarginKpi,
  journal: JournalGrossMargin | null,
  canReadPnl: boolean,
): MarginTile {
  if (kpi.restricted === true) {
    return {
      mode: 'restricted', value: null, vsYesterdayPt: null, vsD7Pt: null,
      showDeltas: false, note: 'restricted — financial permission required', linksToPnl: false,
    };
  }
  const estimate = (note: string): MarginTile => ({
    mode: 'estimate', value: kpi.value, vsYesterdayPt: kpi.vs_yesterday_pt, vsD7Pt: kpi.vs_d7_pt,
    showDeltas: true, note, linksToPnl: false,
  });
  if (!canReadPnl || journal === null) return estimate(ESTIMATE_NOTE);
  if (journal.isLoading) {
    return {
      mode: 'loading', value: null, vsYesterdayPt: null, vsD7Pt: null,
      showDeltas: false, note: '', linksToPnl: false,
    };
  }
  if (journal.isError) return estimate(`${ESTIMATE_NOTE} · P&L unavailable`);
  if (!journal.hasJournal) return estimate(ESTIMATE_NOTE);
  return {
    mode: 'journal', value: journal.value, vsYesterdayPt: null, vsD7Pt: null,
    showDeltas: false, note: JOURNAL_NOTE, linksToPnl: true,
  };
}
