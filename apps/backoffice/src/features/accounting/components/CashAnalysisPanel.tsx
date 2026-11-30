// apps/backoffice/src/features/accounting/components/CashAnalysisPanel.tsx
// Cash Wallets module — "Private Analysis" replica panel.
// Calls get_cash_wallet_analysis_v3(p_date_start, p_date_end) — gate accounting.cash.read — and renders:
//   • Top Petty Cash spend categories
//   • Movements summary: bank deposits + boss withdrawals totals
import { useQuery } from '@tanstack/react-query';
import { formatCurrency } from '@breakery/utils';
import { Card } from '@/components/BackofficeUi.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { errorDetailText } from '@/components/errorDetailText.js';
import { supabase } from '@/lib/supabase.js';

// Ce panneau vit sur le MÊME écran que les tuiles de portefeuille, qui
// préfixent « Rp » : l'unité se déclare à chaque montant, jamais à moitié.
// Lot F8-01 (audit Finance 2026-11-30) : le helper commun `formatCurrency`
// remplace le formateur local.

interface Analysis {
  revenue_by_shift:        { d: string; shift: string; total: number }[];
  top_petty_categories:    { category: string; total: number; occurrences: number }[];
  deposits_total:          number;
  boss_withdrawals_total:  number;
}

export function CashAnalysisPanel({ start, end }: { start: string; end: string }) {
  const { data, isLoading, isError, error, refetch } = useQuery<Analysis>({
    queryKey: ['accounting', 'cash-analysis', start, end],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_cash_wallet_analysis_v3', {
        p_date_start: start,
        p_date_end:   end,
      });
      if (error !== null) throw new Error(error.message);
      return data as unknown as Analysis;
    },
  });

  // Lot F8-04 : un échec n'est jamais un panneau absent. Le panneau
  // disparaissait en silence quand la requête échouait — le lecteur concluait
  // qu'il n'y avait rien à analyser.
  if (isError) {
    return (
      <QueryErrorBanner
        detail={errorDetailText(error)}
        onRetry={() => { void refetch(); }}
        data-testid="cash-analysis-error"
      >
        The cash analysis could not be loaded — spend categories and movement
        totals for this period are unknown.
      </QueryErrorBanner>
    );
  }
  if (isLoading) {
    return <p role="status" className="text-sm text-text-muted">Loading cash analysis…</p>;
  }
  if (!data || !Array.isArray(data.top_petty_categories)) return null;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="p-4">
        <h3 className="font-medium mb-2">Top Petty Cash categories</h3>
        {data.top_petty_categories.length === 0 ? (
          <p className="text-sm text-text-muted">No petty-cash expenses in this period.</p>
        ) : (
          <ul className="text-sm space-y-1">
            {data.top_petty_categories.map((c) => (
              <li key={c.category} className="flex justify-between">
                <span>
                  {c.category}{' '}
                  <span className="text-text-muted">×{c.occurrences}</span>
                </span>
                <span className="font-data tabular-nums">{formatCurrency(c.total)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4 space-y-2">
        <h3 className="font-medium mb-2">Movements summary</h3>
        <div className="flex justify-between text-sm">
          <span>Bank deposits</span>
          <span className="font-data tabular-nums">{formatCurrency(data.deposits_total)}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span>Boss withdrawals</span>
          <span className="font-data tabular-nums">{formatCurrency(data.boss_withdrawals_total)}</span>
        </div>
      </Card>
    </div>
  );
}
