// Lot F6-02 — décision de Mamat du 2026-11-30 (D3 révisée) : estimation au
// coût courant tant qu'aucune session du jour n'est clôturée, puis P&L ; les
// comparaisons suivent la source affichée (dayState) et le CSV nomme les deux.

import { describe, expect, it } from 'vitest';
import type { GrossMarginKpi, DashboardKpis } from '../../hooks/useDashboardOverview.js';
import type { JournalGrossMargin } from '../../hooks/useJournalGrossMargin.js';
import { ESTIMATE_NOTE, resolveMarginTile } from '../marginTile.js';
import { hasNoComparisonBase } from '../dayState.js';

const KPI: GrossMarginKpi = {
  value: 61.8, vs_yesterday_pt: -1.4, vs_d7_pt: 0.5, basis: 'current_cost_price', cost_coverage_pct: 90,
};
const journal = (over: Partial<JournalGrossMargin>): JournalGrossMargin => ({
  value: 57, vs_yesterday_pt: 1, vs_d7_pt: 2, isLoading: false, isError: false, hasJournal: true, ...over,
});

describe('resolveMarginTile', () => {
  it('estimate mode: current-cost figure and its own comparisons while the P&L is empty', () => {
    const t = resolveMarginTile(KPI, journal({ hasJournal: false, value: null }), true);
    expect(t).toMatchObject({ mode: 'estimate', value: 61.8, vsYesterdayPt: -1.4, vsD7Pt: 0.5, showDeltas: true, linksToPnl: false });
    expect(t.note).toBe(ESTIMATE_NOTE);
  });

  it('journal mode: the P&L figure, no partial-vs-full comparison, linked to the P&L', () => {
    const t = resolveMarginTile(KPI, journal({}), true);
    expect(t).toMatchObject({ mode: 'journal', value: 57, vsYesterdayPt: null, vsD7Pt: null, showDeltas: false, linksToPnl: true });
  });

  it('loading mode while the P&L request runs', () => {
    expect(resolveMarginTile(KPI, journal({ isLoading: true }), true).mode).toBe('loading');
  });

  it('falls back to the estimate when the P&L fails or cannot be read', () => {
    expect(resolveMarginTile(KPI, journal({ isError: true }), true).note).toMatch(/P&L unavailable/);
    expect(resolveMarginTile(KPI, journal({}), false).mode).toBe('estimate');
    expect(resolveMarginTile({ ...KPI, restricted: true }, journal({}), true).mode).toBe('restricted');
  });
});

describe('hasNoComparisonBase follows the margin actually shown', () => {
  const kpis = {
    net_revenue: { value: 1, vs_yesterday: null, vs_d7: 3 },
    orders: { value: 1, vs_yesterday: null, vs_d7: 3 },
    customers: { value: 1, vs_yesterday: null, vs_d7: 3 },
    items_sold: { value: 1, vs_yesterday: null, vs_d7: 3 },
    avg_basket: { value: 1, vs_yesterday: null, vs_d7: 3 },
    gross_margin: KPI,
    cash_on_hand: { value: 0, wallets: [] },
  } as DashboardKpis;

  it('the estimate delta keeps the yesterday column open', () => {
    const t = resolveMarginTile(KPI, journal({ hasJournal: false }), true);
    expect(hasNoComparisonBase(kpis, 'yesterday', t)).toBe(false);
  });

  it('the hidden journal delta does not keep the column open', () => {
    const t = resolveMarginTile(KPI, journal({}), true);
    expect(hasNoComparisonBase(kpis, 'yesterday', t)).toBe(true);
  });
});
