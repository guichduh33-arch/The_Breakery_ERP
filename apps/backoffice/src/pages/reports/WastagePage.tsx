// apps/backoffice/src/pages/reports/WastagePage.tsx
//
// Lot F (campagne Reports 2026-08-15) — vague Inventory, page 1/10. Migrée sur
// le socle Report shell v2 (archétype maquette 4c, patron : DailySalesPage).
//
// CE QUI NE CHANGE PAS : les montants viennent de `get_wastage_report_v2` —
// total, ventilation manuel/péremption et `by_product` sont servis tels quels.
// Aucune perte n'est re-valorisée ici. La bannière de troncature (500 lignes de
// détail côté serveur) reste, et elle continue de dire que le TOTAL, lui,
// couvre toute la période.
//
// Ce qui change :
//  1. `lot_id` / `lot_batch_number` / `reason` sont ENFIN AFFICHÉS. Le hook les
//     câble depuis le lot A1 et la page les jetait, alors que la tuile du hub
//     promet « manual waste + auto spoilage by product & lot ». Le motif ouvre
//     une carte de ventilation, le lot prend une colonne dans la table : sans
//     eux, l'écran disait COMBIEN on perd sans jamais dire POURQUOI.
//  2. La table « By product », qui rangeait des barres proportionnelles au pire
//     produit, devient un PARETO. La question d'un écran de pertes est « qu'est-
//     ce qui pèse » : les barres triées et la courbe de cumul y répondent d'un
//     coup d'œil, une barre relative au maximum ne répond à rien.
//     Le cumul se rapporte au jeu COMPLET (`grandTotal`) et non aux barres
//     affichées : huit produits sur quarante refermeraient leur courbe à 100 %,
//     ce qui dirait « ces huit font toute la perte ».
//  3. La comparaison est méritée sur un écran de pertes — chaque tuile porte sa
//     variation contre la période précédente, la HAUSSE en rouge (`invert`).
//
// LOT C DE L'AUDIT DES RAPPORTS (2026-12-05) :
//  · les tuiles « Manual waste » et « Auto spoilage » sont retirées. La
//    péremption de lot est retirée (ADR-004, S2-01) : aucun lot n'expire plus,
//    0 lot expiré en production (relevé du 2026-12-05). La perte manuelle
//    valait donc toujours le total. Même chose pour la barre « Manual vs
//    spoilage » et la colonne « Lot », qu'une perte manuelle ne remplit pas ;
//  · « By reason » lit `by_reason`, que `get_wastage_report_v6` calcule sur
//    TOUTE la période. L'écran la recalculait sur les 500 lignes servies ;
//  · « Waste events » lit `line_count`, sans le plafond des lignes.
//
// ADR-069 (2026-12-12) : chaque perte dit son ORIGINE — saisie du personnel ou
// perte automatique (réserve Delight expirée au comptage). La tuile « Automatic
// waste » lit le résumé serveur sur toute la période ; la colonne « Origin »
// remplace « Type », qui affichait le code brut `manual_waste` sur toutes les
// lignes, et un filtre restreint la table à une origine.
//
// Params URL : `start` / `end` / `cmp` — les bornes portaient déjà les noms du
// socle, aucun repli legacy n'est nécessaire.

import { useMemo, useState, type JSX } from 'react';
import { Select } from '@breakery/ui';
import type { CsvColumn } from '@breakery/domain';
import { PanelCard } from '@/components/PanelCard.js';
import { KpiTile, KPI_NOTE, KPI_NOTE_HERO } from '@/components/kpi/KpiTile.js';
import { Delta } from '@/components/kpi/Delta.js';
import { ReportShell } from '@/features/reports/components/ReportShell.js';
import { KpiBand } from '@/features/reports/components/KpiBand.js';
import { PeriodControl } from '@/features/reports/components/PeriodControl.js';
import { ExportMenu } from '@/features/reports/components/ExportMenu.js';
import {
  BreakdownCard, type BreakdownRow,
} from '@/features/reports/components/BreakdownCard.js';
import { ParetoChart } from '@/features/reports/components/charts/ParetoChart.js';
import { DrilldownLink } from '@/features/reports/components/DrilldownLink.js';
import { useReportPeriod } from '@/features/reports/hooks/useReportPeriod.js';
import {
  familyColor, formatIdrCompact, formatIdrFull,
} from '@/features/reports/utils/chartColors.js';
import {
  formatCount, pctChange, periodLabel, sharePct, topSlice,
} from '@/features/reports/utils/reportFigures.js';
import {
  useWastageReport,
  type WastageByProductRow,
  type WastageByReasonRow,
  type WastageReportLine,
} from '@/features/reports/hooks/useWastageReport.js';
import { isAutomaticWaste, wasteOriginLabel } from '@/features/inventory-production/wasteSource.js';

/** Barres du Pareto. Au-delà, les noms de produit se chevauchent sur l'axe —
 *  et le cumul reste juste puisqu'il se rapporte au total du jeu complet. */
const PARETO_BARS = 8;

const csvColumns: CsvColumn<WastageReportLine>[] = [
  { header: 'Product',    accessor: (r) => r.product_name, format: 'text' },
  { header: 'Origin',     accessor: (r) => wasteOriginLabel(r.source, r.type), format: 'text' },
  { header: 'Qty',        accessor: (r) => r.qty,          format: 'number' },
  { header: 'Value (IDR)', accessor: (r) => r.value,       format: 'idr-round100' },
  { header: 'Date',       accessor: (r) => r.created_at,   format: 'datetime' },
];

/** Filtre de la table par origine (ADR-069). Regroupement d'écran, pas une
 *  valeur de base : « automatic » couvre toutes les sources hors personnel. */
type OriginFilter = 'all' | 'staff' | 'automatic';

function matchesOrigin(line: WastageReportLine, filter: OriginFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'automatic') return isAutomaticWaste(line.source);
  return line.source === 'staff';
}

const NUM_CELL = 'py-2 text-right font-data tabular-nums';

interface ReasonRow { key: string; label: string; value: number; count: number }

/**
 * Ventilation par MOTIF, servie par le serveur sur toute la période. Un motif
 * absent n'est pas un motif « autre » — c'est une saisie sans explication, et
 * le libellé le dit : c'est justement ce que le gérant doit pouvoir repérer.
 */
function toReasonRows(rows: WastageByReasonRow[]): ReasonRow[] {
  return rows
    .map((r) => {
      const label = r.reason ?? 'No reason given';
      return { key: label, label, value: r.value, count: r.count };
    })
    .sort((a, b) => b.value - a.value);
}

/** Nom raccourci pour l'axe du Pareto — un libellé long y passe en travers. */
function shortName(name: string): string {
  return name.length > 13 ? `${name.slice(0, 12)}…` : name;
}

interface KpiDescriptor {
  key: string; label: string; value: string; title?: string;
  delta?: number | null; invert?: boolean; note?: string | undefined;
}

export default function WastagePage(): JSX.Element {
  const period = useReportPeriod();
  const { start, end, compareRange } = period;

  const current = useWastageReport({ start, end });
  const compare = useWastageReport({ start: compareRange.start, end: compareRange.end });

  const data     = current.data;
  const prevData = compare.data;
  const showDelta = period.compare && prevData !== undefined;

  const lines     = useMemo(() => data?.lines ?? [], [data?.lines]);
  const [origin, setOrigin] = useState<OriginFilter>('all');
  const shownLines = useMemo(() => lines.filter((l) => matchesOrigin(l, origin)), [lines, origin]);
  const shownValue = shownLines.reduce((s, l) => s + l.value, 0);
  const byProduct = useMemo(
    () => (data?.by_product ?? []).slice().sort((a, b) => b.total_value - a.total_value),
    [data?.by_product],
  );

  const totalValue    = data?.total_value ?? 0;
  const automaticValue = data?.summary.total_automatic_waste_value ?? 0;
  const eventCount    = data?.line_count ?? 0;
  const truncated     = data?.truncated === true;

  // Le Pareto affiche une COUPE et totalise le jeu complet : `grandTotal` porte
  // la somme de tous les produits, pas celle des huit barres.
  const paretoTotal = byProduct.reduce((s, r) => s + r.total_value, 0);
  const paretoData  = useMemo(
    () => byProduct.slice(0, PARETO_BARS).map((r) => ({
      name:  shortName(r.product_name),
      value: r.total_value,
    })),
    [byProduct],
  );

  const reasons    = useMemo(() => toReasonRows(data?.by_reason ?? []), [data?.by_reason]);
  const reasonTop  = topSlice(reasons, (r) => r.value, 'value lost');
  const reasonRows: BreakdownRow[] = reasonTop.rows.map((r, i) => ({
    key: r.key, label: r.label, amount: r.value,
    sharePct: sharePct(r.value, reasonTop.total),
    color: familyColor('opex', i),
    count: `${formatCount(r.count)}×`,
  }));

  const worst: WastageByProductRow | undefined = byProduct[0];

  const prevProductCount = prevData?.by_product.length;

  const tiles: KpiDescriptor[] = [
    {
      key: 'total', label: 'Total wasted',
      value: formatIdrCompact(totalValue), title: formatIdrFull(totalValue),
      delta: pctChange(totalValue, prevData?.total_value), invert: true,
      note: `${formatCount(byProduct.length)} product${byProduct.length === 1 ? '' : 's'} affected`,
    },
    {
      key: 'products', label: 'Products affected',
      value: formatCount(byProduct.length),
      delta: pctChange(byProduct.length, prevProductCount), invert: true,
    },
    {
      // Le pire produit n'a pas de variation : d'une période à l'autre ce n'est
      // pas le même produit, et comparer deux grandeurs qui ne désignent pas la
      // même chose serait un faux.
      key: 'worst', label: 'Worst product',
      value: formatIdrCompact(worst?.total_value ?? 0),
      title: formatIdrFull(worst?.total_value ?? 0),
      note: worst?.product_name ?? 'nothing wasted',
    },
    {
      // ADR-069 : ce que le système a déclaré seul (réserve Delight expirée).
      key: 'automatic', label: 'Automatic waste',
      value: formatIdrCompact(automaticValue), title: formatIdrFull(automaticValue),
      delta: pctChange(automaticValue, prevData?.summary.total_automatic_waste_value), invert: true,
      note: totalValue > 0 ? `${Math.round(sharePct(automaticValue, totalValue))}% of the total` : undefined,
    },
    {
      key: 'events', label: 'Waste events',
      value: formatCount(eventCount),
      delta: pctChange(eventCount, prevData?.line_count), invert: true,
      note: truncated ? 'first 500 listed below' : undefined,
    },
  ];

  const meta = [
    periodLabel(start, end),
    'waste written off, by product and reason',
  ].join(' · ');

  const toolbar = (
    <>
      <PeriodControl period={period} showCompare />
      <ExportMenu
        csv={{ rows: lines, columns: csvColumns, filename: `wastage-${start}_${end}` }}
        {...(data !== undefined
          ? {
              pdf: {
                template: 'wastage' as const,
                // La forme que le gabarit lit : `period`, `summary`, `by_product`.
                data: { period: data.period, summary: data.summary, by_product: data.by_product },
                period: { start, end },
                filename: `wastage-${start}_${end}`,
              },
            }
          : {})}
        disabled={data === undefined || lines.length === 0}
      />
    </>
  );

  return (
    <ReportShell
      title="Wastage"
      subtitle={meta}
      breadcrumb={[{ label: 'Reports', to: '/backoffice/reports' }, { label: 'Inventory' }]}
      toolbar={toolbar}
      error={current.error}
      isEmpty={!current.isLoading && data !== undefined && lines.length === 0 && totalValue === 0}
      emptyState={{
        title: 'No wastage',
        description: 'No waste recorded for this period.',
      }}
      kpis={
        <KpiBand isLoading={current.isLoading} tiles={tiles.length} labels={tiles.map((t) => t.label)}>
          {tiles.map((t, i) => (
            <KpiTile
              key={t.key}
              label={t.label}
              value={t.value}
              {...(t.title !== undefined ? { valueTitle: t.title } : {})}
              hero={i === 0}
              testId={`kpi-${t.key}`}
            >
              {t.delta !== undefined && (
                <Delta value={t.delta} period="prev" invert={t.invert === true} onInk={i === 0} />
              )}
              {t.note !== undefined && (
                <span className={i === 0 ? KPI_NOTE_HERO : KPI_NOTE}>{t.note}</span>
              )}
            </KpiTile>
          ))}
        </KpiBand>
      }
    >
      {truncated && (
        <p
          className="rounded-sm border border-warning bg-warning-soft px-4 py-2 text-sm text-warning"
          role="status"
          data-testid="wastage-truncated-banner"
        >
          First 500 lines shown — narrow the date range to see them all. The total
          above still covers the whole period.
        </p>
      )}

      <div className="mt-3 grid gap-3 xl:grid-cols-[1.7fr_1fr]">
        <PanelCard
          title="What weighs"
          subtitle={byProduct.length > PARETO_BARS
            ? `Top ${PARETO_BARS} of ${formatCount(byProduct.length)} products by value lost — the cumulative line runs against the full period.`
            : 'Products ranked by value lost, with the cumulative share.'}
          aside={showDelta ? (
            <span className="text-xs text-text-muted">
              prev. total {formatIdrCompact(prevData?.total_value ?? 0)}
            </span>
          ) : undefined}
          isLoading={current.isLoading}
          testId="chart-wastage-pareto"
        >
          {paretoData.length > 0 ? (
            <ParetoChart
              data={paretoData}
              xKey="name"
              valueKey="value"
              valueName="Value lost"
              grandTotal={paretoTotal}
              ariaLabel={`Products ranked by wastage value with a cumulative line, ${start} to ${end}.`}
            />
          ) : (
            <p className="py-2 text-xs text-text-muted">No product-level wastage in this period.</p>
          )}
        </PanelCard>

        <BreakdownCard
          title="By reason"
          subtitle={reasonTop.note
            ?? 'Why the stock was written off, over the whole period.'}
          variant="track"
          rows={reasonRows}
          total={{ label: 'Whole period', amount: reasonTop.total }}
          isLoading={current.isLoading}
          emptyText="No wastage line to ventilate for this period."
          testId="breakdown-wastage-reasons"
        />
      </div>

      <PanelCard
        title="Wastage lines"
        className="mt-3"
        subtitle="Every write-off of the period, with its origin and reason."
        aside={(
          <label className="flex items-center gap-2 text-xs text-text-secondary">
            Origin
            <Select
              value={origin}
              onChange={(e) => { setOrigin(e.target.value as OriginFilter); }}
              className="h-8 w-36 py-1 text-xs"
              data-testid="wastage-origin-filter"
            >
              <option value="all">All</option>
              <option value="staff">Staff</option>
              <option value="automatic">Automatic</option>
            </Select>
          </label>
        )}
        isLoading={current.isLoading}
        testId="wastage-lines"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Product, origin, reason, quantity, value and date per wastage line
            </caption>
            <thead>
              <tr className="border-b border-border-subtle text-text-secondary">
                <th scope="col" className="py-2 text-left">Product</th>
                <th scope="col" className="py-2 text-left">Origin</th>
                <th scope="col" className="py-2 text-left">Reason</th>
                <th scope="col" className="py-2 text-right">Qty</th>
                <th scope="col" className="py-2 text-right">Value</th>
                <th scope="col" className="py-2 text-left">Date</th>
              </tr>
            </thead>
            <tbody>
              {shownLines.map((r) => (
                <tr key={r.id} className="border-b border-border-subtle">
                  <td className="py-2 font-medium">
                    <DrilldownLink entity="product" id={r.product_id} label={r.product_name} icon={false} />
                  </td>
                  <td className="py-2 text-text-secondary">{wasteOriginLabel(r.source, r.type)}</td>
                  <td
                    className="max-w-[18rem] truncate py-2 text-xs text-text-secondary"
                    title={typeof r.reason === 'string' ? r.reason : undefined}
                  >
                    {typeof r.reason === 'string' && r.reason !== '' ? r.reason : '—'}
                  </td>
                  <td className={NUM_CELL}>{formatCount(r.qty)}</td>
                  <td className={NUM_CELL}>{formatIdrFull(r.value)}</td>
                  <td className="py-2 font-data text-xs text-text-secondary">{r.created_at.slice(0, 10)}</td>
                </tr>
              ))}
              {/* Le filtre d'origine peut vider un tableau dont la période a
                  des pertes : on le dit, au lieu d'un en-tête seul. */}
              {shownLines.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-xs text-text-secondary" data-testid="wastage-lines-empty">
                    {origin === 'staff'
                      ? 'No staff wastage in this period.'
                      : origin === 'automatic'
                        ? 'No automatic wastage in this period.'
                        : 'No wastage in this period.'}
                  </td>
                </tr>
              )}
            </tbody>
            {shownLines.length > 0 && (
              <tfoot>
                <tr className="border-t border-border-subtle font-semibold">
                  {/* Le total est celui de la PÉRIODE, pas celui des lignes
                      listées — la bannière de troncature le dit aussi. */}
                  <td className="py-2" colSpan={4}>
                    {origin === 'all' ? 'Total wastage value (whole period)' : 'Total of the listed lines'}
                  </td>
                  <td className={NUM_CELL}>{formatIdrFull(origin === 'all' ? totalValue : shownValue)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </PanelCard>
    </ReportShell>
  );
}
