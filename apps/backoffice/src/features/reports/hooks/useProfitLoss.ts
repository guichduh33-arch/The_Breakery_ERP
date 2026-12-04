// apps/backoffice/src/features/reports/hooks/useProfitLoss.ts
//
// Wraps `get_profit_loss_v6(p_date_start, p_date_end, p_section_id?)`.
// S50 W1.2 — bumped v1 → v2 (permission gate: reports.financial.read).
// Audit des rapports lot B (2026-12-04) — v6 : sales + discounts +
// adjustments = total (4190 seulement en remises, 7100/7110 en adjustments).
// Returns the full JSONB envelope as a typed shape.

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

export interface PnlLine {
  account_id:    string;
  code:          string;
  name:          string;
  debit:         number;
  credit:        number;
  balance:       number;
  account_class: number;
}

export interface ProfitLoss {
  revenue: {
    sales:       number;
    discounts:   number;
    adjustments: number;
    total:       number;
  };
  cogs: {
    production: number;
    waste:      number;
    other:      number;
    total:      number;
  };
  gross_profit: number;
  opex: {
    salary:      number;
    rent:        number;
    utilities:   number;
    supplies:    number;
    marketing:   number;
    maintenance: number;
    other:       number;
    total:       number;
  };
  operating_profit: number;
  net_profit:       number;
  lines:            PnlLine[];
  period: {
    start:      string;
    end:        string;
    section_id: string | null;
  };
}

export const PROFIT_LOSS_QK = ['reports', 'profit-loss'] as const;

function toNum(v: unknown): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Pendant de `toNum` pour les chaînes. Une réponse `supabase.rpc` est typée
 * `Json` : passer un objet à `String()` rendrait « [object Object] » dans
 * l'écran, en silence. On ne convertit donc que les primitives, et on retombe
 * sur `fallback` pour tout le reste.
 */
function toStr(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return fallback;
}

// Lot F6-02 (D3, 2026-11-30) — `options.enabled` : le tableau de bord et les
// écrans qui se rapprochent du P&L lisent la MÊME requête (même clé de cache),
// mais seulement quand le rôle a le droit de lire le P&L.
export function useProfitLoss(
  dateStart: string,
  dateEnd: string,
  sectionId?: string | null,
  options?: { enabled?: boolean },
) {
  return useQuery<ProfitLoss>({
    queryKey: [...PROFIT_LOSS_QK, dateStart, dateEnd, sectionId ?? null] as const,
    staleTime: 60_000,
    enabled: options?.enabled ?? true,
    queryFn: async () => {
      // `exactOptionalPropertyTypes` in this repo forbids `undefined` values
      // on optional-but-non-nullable properties, so omit the key when no
      // section filter is requested.
      const args: { p_date_start: string; p_date_end: string; p_section_id?: string } = {
        p_date_start: dateStart,
        p_date_end:   dateEnd,
      };
      if (sectionId) {
        args.p_section_id = sectionId;
      }
      const { data, error } = await supabase.rpc('get_profit_loss_v6', args);
      if (error) throw error;
      const r = (data ?? {}) as Record<string, unknown>;
      const rev  = (r.revenue ?? {}) as Record<string, unknown>;
      const cogs = (r.cogs    ?? {}) as Record<string, unknown>;
      const opex = (r.opex    ?? {}) as Record<string, unknown>;
      const period = (r.period ?? {}) as Record<string, unknown>;
      const linesRaw = Array.isArray(r.lines) ? (r.lines as unknown[]) : [];
      return {
        revenue: {
          sales:       toNum(rev.sales),
          discounts:   toNum(rev.discounts),
          adjustments: toNum(rev.adjustments),
          total:       toNum(rev.total),
        },
        cogs: {
          production: toNum(cogs.production),
          waste:      toNum(cogs.waste),
          other:      toNum(cogs.other),
          total:      toNum(cogs.total),
        },
        gross_profit: toNum(r.gross_profit),
        opex: {
          salary:      toNum(opex.salary),
          rent:        toNum(opex.rent),
          utilities:   toNum(opex.utilities),
          supplies:    toNum(opex.supplies),
          marketing:   toNum(opex.marketing),
          maintenance: toNum(opex.maintenance),
          other:       toNum(opex.other),
          total:       toNum(opex.total),
        },
        operating_profit: toNum(r.operating_profit),
        net_profit:       toNum(r.net_profit),
        lines: linesRaw.map((l) => {
          const o = (l ?? {}) as Record<string, unknown>;
          return {
            account_id:    toStr(o.account_id),
            code:          toStr(o.code),
            name:          toStr(o.name),
            debit:         toNum(o.debit),
            credit:        toNum(o.credit),
            balance:       toNum(o.balance),
            account_class: toNum(o.account_class),
          };
        }),
        period: {
          start:      toStr(period.start, dateStart),
          end:        toStr(period.end,   dateEnd),
          section_id: period.section_id != null ? toStr(period.section_id) : null,
        },
      };
    },
  });
}
