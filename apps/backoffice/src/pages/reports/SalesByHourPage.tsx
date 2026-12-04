// apps/backoffice/src/pages/reports/SalesByHourPage.tsx
//
// Lot D (campagne Reports 2026-08-15) — vague Sales, page 1/6. Migrée sur le
// socle Report shell v2 (archétype maquette 4c, patron : DailySalesPage).
//
// Audit des rapports, lot A (2026-12-04) — et S3-23 : la page lit TOUTE la
// période. Jusque-là, `get_sales_by_hour_v5` ne prenait qu'un jour : la page
// lisait la borne haute de la fenêtre et comparait à la veille, quelle que
// soit la période choisie. Elle lit désormais `get_sales_by_hour_range_v1`
// (jour ISO × heure) et en tire :
//   · la série horaire de la période, comparée à la période PRÉCÉDENTE de même
//     longueur (et non plus à la veille) ;
//   · une carte heure × jour de semaine, en MOYENNE par occurrence du jour :
//     une période de dix jours compte deux lundis et un seul jeudi, et une somme
//     brute ferait passer le lundi pour plus chargé qu'il ne l'est ;
//   · les filtres de commande du socle S3-22 (type, moyen de paiement, table).
//
// Points conservés :
//  1. Pas d'or dans les séries : `PairedBarsChart` trace la série normée de
//     `chartColors.ts` et sa comparaison sur le cran pâle de la même rampe.
//  2. Ancien lien `?date=YYYY-MM-DD` : lu en repli par `useReportPeriod`, un
//     lien copié avant l'unification ouvre toujours ce jour-là.
//  3. S32 / Wave 3.J — le drill-down par heure vers la liste des commandes, sur
//     la période entière.

import { useMemo, type JSX } from 'react';
import { Link } from 'react-router-dom';
import type { CsvColumn } from '@breakery/domain';
import { PanelCard } from '@/components/PanelCard.js';
import { KpiTile, KPI_NOTE, KPI_NOTE_HERO } from '@/components/kpi/KpiTile.js';
import { Delta } from '@/components/kpi/Delta.js';
import { ReportShell } from '@/features/reports/components/ReportShell.js';
import { KpiBand } from '@/features/reports/components/KpiBand.js';
import { PeriodControl } from '@/features/reports/components/PeriodControl.js';
import { ExportMenu } from '@/features/reports/components/ExportMenu.js';
import { ReportFilterBar } from '@/features/reports/components/ReportFilterBar.js';
import {
  PaymentFilterNote, SALES_ORDER_FILTER_DEFS, toSalesOrderFilters,
} from '@/features/reports/components/salesOrderFilters.js';
import { PairedBarsChart } from '@/features/reports/components/charts/PairedBarsChart.js';
import { IntensityGrid, type IntensityRow } from '@/features/reports/components/charts/IntensityGrid.js';
import { useReportPeriod } from '@/features/reports/hooks/useReportPeriod.js';
import { useReportFilters } from '@/features/reports/hooks/useReportFilters.js';
import { useSalesByHourRange, type SalesHourCell } from '@/features/reports/hooks/useSalesByHourRange.js';
import { buildDrilldownUrl } from '@/features/reports/utils/buildDrilldownUrl.js';
import { formatIdrCompact, formatIdrFull } from '@/features/reports/utils/chartColors.js';
import type { SalesOrderFilters } from '@/features/reports/utils/salesFilters.js';
import {
  eachDay, formatCount, formatPct1, pctChange, periodLabel, sharePct,
} from '@/features/reports/utils/reportFigures.js';
import { REVENUE_BASIS } from '@/features/reports/utils/revenueBasis.js';

/** Une heure de la période : la somme des sept jours de semaine. */
interface SalesHourRow {
  hour:        number;
  total:       number;
  order_count: number;
}

const csvColumns: CsvColumn<SalesHourRow>[] = [
  { header: 'Hour',        accessor: (r) => r.hour,        format: 'number' },
  { header: 'Revenue',     accessor: (r) => r.total,       format: 'idr-round100' },
  { header: 'Order Count', accessor: (r) => r.order_count, format: 'number' },
];

/** Lundi-premier, comme le jour ISO du serveur (1 = lundi). */
const DOW_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DOW_NAMES  = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const NUM_CELL = 'py-2 text-right font-data tabular-nums';
const INK_LINK = 'text-gold underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold';

interface KpiDescriptor {
  key: string; label: string; value: string;
  title?: string; delta?: number | null; note?: string;
}

function hourLabel(h: number): string {
  return `${String(h).padStart(2, '0')}:00`;
}

/** Les 168 cellules repliées en 24 heures, zéro-remplies. */
function rollupByHour(cells: SalesHourCell[]): SalesHourRow[] {
  const rows = Array.from({ length: 24 }, (_, hour) => ({ hour, total: 0, order_count: 0 }));
  for (const c of cells) {
    const row = rows[c.hour];
    if (row === undefined) continue;
    row.total += c.total;
    row.order_count += c.order_count;
  }
  return rows;
}

/** Les 168 cellules repliées en 7 jours ISO (index 0 = lundi). */
function rollupByDow(cells: SalesHourCell[]): { total: number; orders: number }[] {
  const days = Array.from({ length: 7 }, () => ({ total: 0, orders: 0 }));
  for (const c of cells) {
    const day = days[c.dow - 1];
    if (day === undefined) continue;
    day.total += c.total;
    day.orders += c.order_count;
  }
  return days;
}

/** Nombre d'occurrences de chaque jour ISO dans la période (index 0 = lundi). */
function weekdayOccurrences(start: string, end: string): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const iso of eachDay(start, end)) {
    // getUTCDay : 0 = dimanche … 6 = samedi → index ISO 0 = lundi … 6 = dimanche.
    const js = new Date(`${iso}T00:00:00Z`).getUTCDay();
    const idx = (js + 6) % 7;
    counts[idx] = (counts[idx] ?? 0) + 1;
  }
  return counts;
}

function sumRows(rows: SalesHourRow[]): { total: number; orders: number } {
  return rows.reduce(
    (acc, r) => ({ total: acc.total + r.total, orders: acc.orders + r.order_count }),
    { total: 0, orders: 0 },
  );
}

// Une moyenne non nulle sous 0,05 s'arrondirait à « 0 » dans une cellule
// pourtant colorée : elle s'écrit « <0.1 ».
const formatAvg = (v: number): string =>
  v > 0 && v < 0.05 ? '<0.1' : v.toLocaleString('en-US', { maximumFractionDigits: 1 });

export default function SalesByHourPage(): JSX.Element {
  // `date` est l'ancien nom du paramètre : il alimente les DEUX bornes, donc un
  // lien copié rouvre exactement la même journée.
  const period = useReportPeriod({ legacyKeys: { start: 'date', end: 'date' } });
  const { start, end, compareRange } = period;

  const filters = useReportFilters(SALES_ORDER_FILTER_DEFS);
  const { order_type: orderType, payment_method: paymentMethod, table_number: tableNumber } =
    filters.values;
  const orderFilters = useMemo<SalesOrderFilters>(() => toSalesOrderFilters({
    order_type: orderType, payment_method: paymentMethod, table_number: tableNumber,
  }), [orderType, paymentMethod, tableNumber]);

  // Courant et comparaison sous la MÊME portée : sinon chaque delta comparerait
  // un jeu filtré à un jeu entier.
  const current = useSalesByHourRange(start, end, orderFilters);
  const compare = useSalesByHourRange(compareRange.start, compareRange.end, orderFilters);

  const cells    = useMemo(() => current.data ?? [], [current.data]);
  const rows     = useMemo(() => rollupByHour(cells), [cells]);
  const cmpRows  = useMemo(() => rollupByHour(compare.data ?? []), [compare.data]);
  const byDow    = useMemo(() => rollupByDow(cells), [cells]);
  const sums     = useMemo(() => sumRows(rows), [rows]);
  const prevSums = useMemo(() => sumRows(cmpRows), [cmpRows]);
  const occurrences = useMemo(() => weekdayOccurrences(start, end), [start, end]);

  // La période précédente est requêtée en permanence : la bande KPI promet une
  // comparaison sur chaque tuile. Le bouton « Compare » ne pilote que la SÉRIE
  // du graphe et l'annexe du PDF.
  const comparable = compare.data !== undefined ? prevSums : undefined;
  const hasCompare = period.compare && compare.data !== undefined;

  // La comparaison s'aligne par HEURE, jamais par rang.
  const chartData = useMemo(() => rows.map((r) => ({
    hour:    r.hour,
    current: r.total,
    compare: cmpRows[r.hour]?.total ?? 0,
  })), [rows, cmpRows]);

  const active = rows.filter((r) => r.order_count > 0);
  const peak   = rows.reduce<SalesHourRow | null>(
    (best, r) => (r.total > 0 && (best === null || r.total > best.total) ? r : best),
    null,
  );

  // Jour de semaine le plus fort, en MOYENNE par occurrence : la somme brute
  // favoriserait le jour qui revient le plus souvent dans la période.
  const busiestDow = byDow.reduce<{ idx: number; avg: number } | null>((best, d, idx) => {
    const n = occurrences[idx] ?? 0;
    const avg = n > 0 ? d.total / n : 0;
    return avg > 0 && (best === null || avg > best.avg) ? { idx, avg } : best;
  }, null);

  // Carte : une ligne par heure qui a vendu au moins une fois, une colonne par
  // jour ISO ; la cellule = commandes moyennes par occurrence de ce jour.
  const gridRows: IntensityRow[] = useMemo(() => {
    const byKey = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c]));
    return active.map((r) => ({
      key:   String(r.hour),
      label: hourLabel(r.hour),
      cells: DOW_LABELS.map((_, idx) => {
        const c = byKey.get(`${idx + 1}-${r.hour}`);
        const n = occurrences[idx] ?? 0;
        const orders = c?.order_count ?? 0;
        const value = n > 0 ? orders / n : 0;
        return {
          value,
          ...(orders > 0 ? {
            title: `${DOW_NAMES[idx] ?? ''} ${hourLabel(r.hour)}: ${formatAvg(value)} orders on average`
              + ` · ${formatCount(orders)} over ${formatCount(n)} day${n === 1 ? '' : 's'}`
              + ` · ${formatIdrFull(c?.total ?? 0)}`,
          } : {}),
        };
      }),
    }));
  }, [cells, active, occurrences]);

  const avgBasket     = sums.orders > 0 ? sums.total / sums.orders : 0;
  const prevAvgBasket = comparable !== undefined && comparable.orders > 0
    ? comparable.total / comparable.orders
    : undefined;

  const tiles: KpiDescriptor[] = [
    {
      key: 'revenue', label: 'Revenue',
      value: formatIdrCompact(sums.total), title: formatIdrFull(sums.total),
      delta: pctChange(sums.total, comparable?.total),
    },
    {
      key: 'orders', label: 'Orders', value: formatCount(sums.orders),
      delta: pctChange(sums.orders, comparable?.orders),
    },
    {
      key: 'avg-basket', label: 'Avg basket',
      value: formatIdrCompact(avgBasket), title: formatIdrFull(avgBasket),
      delta: pctChange(avgBasket, prevAvgBasket),
    },
    {
      // Pas de variation : « l'heure de pointe a bougé de 12 % » n'a pas de sens.
      key: 'peak-hour', label: 'Peak hour',
      value: peak !== null ? hourLabel(peak.hour) : '—',
      note:  peak !== null
        ? `${formatPct1(sharePct(peak.total, sums.total))} of revenue`
        : 'no sale in this period',
    },
    {
      key: 'busiest-day', label: 'Busiest weekday',
      value: busiestDow !== null ? (DOW_NAMES[busiestDow.idx] ?? '—') : '—',
      note:  busiestDow !== null
        ? `${formatIdrCompact(busiestDow.avg)} per day on average`
        : 'no sale in this period',
    },
  ];

  const activeCount = Object.keys(filters.active).length;
  const meta = [
    periodLabel(start, end),
    'hourly buckets, business time',
    ...(activeCount > 0 ? [`${activeCount} filter${activeCount === 1 ? '' : 's'} active`] : []),
  ].join(' · ');

  const filterBar = (
    <ReportFilterBar
      defs={SALES_ORDER_FILTER_DEFS}
      filters={filters}
      note={paymentMethod !== '' ? <PaymentFilterNote /> : undefined}
    />
  );

  const toolbar = (
    <>
      <PeriodControl period={period} showCompare />
      <ExportMenu
        csv={{ rows: active, columns: csvColumns, filename: `sales-by-hour-${start}_${end}` }}
        pdf={{
          template: 'sales_by_hour',
          data:     rows,
          period:   { start, end },
          filename: `sales-by-hour-${start}_${end}`,
          ...(hasCompare ? { comparePrevious: { data: cmpRows } } : {}),
        }}
        disabled={active.length === 0}
      />
    </>
  );

  return (
    <ReportShell
      title="Sales by Hour"
      subtitle={meta}
      basis={REVENUE_BASIS.order}
      breadcrumb={[{ label: 'Reports', to: '/backoffice/reports' }, { label: 'Sales' }]}
      toolbar={toolbar}
      filters={filterBar}
      error={current.error}
      isEmpty={!current.isLoading && current.data !== undefined && active.length === 0}
      emptyState={{ title: 'No orders', description: 'No orders in the selected period and filters.' }}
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
                <Delta value={t.delta} period="prev" onInk={i === 0} />
              )}
              {t.note !== undefined && (
                <span className={i === 0 ? KPI_NOTE_HERO : KPI_NOTE}>{t.note}</span>
              )}
            </KpiTile>
          ))}
        </KpiBand>
      }
    >
      <PanelCard
        title="Revenue by hour"
        aside={peak !== null ? (
          <span className="text-xs text-text-muted">
            Peak {hourLabel(peak.hour)} · {formatIdrCompact(peak.total)}
          </span>
        ) : undefined}
        isLoading={current.isLoading}
        testId="chart-revenue-by-hour"
      >
        <PairedBarsChart
          data={chartData}
          xKey="hour"
          currentKey="current"
          currentName="This period"
          {...(hasCompare ? { compareKey: 'compare', compareName: 'Previous period' } : {})}
          xTickFormatter={(v) => hourLabel(Number(v))}
          ariaLabel={`Revenue per hour from ${start} to ${end}, 24 hourly buckets${hasCompare ? ', compared with the previous period' : ''}.`}
        />
      </PanelCard>

      <PanelCard
        title="Orders by hour and weekday"
        aside={<span className="text-xs text-text-muted">Average orders per day · darker is busier</span>}
        className="mt-3"
        isLoading={current.isLoading}
        testId="sbh-weekday-grid"
      >
        <IntensityGrid
          columns={DOW_LABELS}
          rows={gridRows}
          rowHeader="Hour"
          format={formatAvg}
          caption="Average number of orders per hour and weekday over the period — darker cells are busier"
        />
      </PanelCard>

      {/* Drill-down par heure (S32 Wave 3.J) — chaque heure ouvre la liste des
          commandes filtrée sur ce créneau, sur toute la période. */}
      <PanelCard
        title="Per-hour detail"
        className="mt-3"
        isLoading={current.isLoading}
        testId="sbh-hour-detail"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Revenue and order count per hour over the period</caption>
            <thead>
              <tr className="border-b border-border-subtle text-text-secondary">
                <th scope="col" className="py-2 text-left">Hour</th>
                <th scope="col" className="py-2 text-right">Revenue</th>
                <th scope="col" className="py-2 text-right">Share</th>
                <th scope="col" className="py-2 text-right">Orders</th>
              </tr>
            </thead>
            <tbody>
              {active.map((r) => {
                const url = buildDrilldownUrl('order_list', '', { hour: r.hour, start, end });
                return (
                  <tr key={r.hour} className="border-b border-border-subtle">
                    <td className="py-2 font-data font-medium tabular-nums">
                      {url !== null
                        ? <Link to={url} className={INK_LINK}>{hourLabel(r.hour)}</Link>
                        : hourLabel(r.hour)}
                    </td>
                    <td className={NUM_CELL}>{formatIdrFull(r.total)}</td>
                    <td className={NUM_CELL}>{formatPct1(sharePct(r.total, sums.total))}</td>
                    <td className={NUM_CELL}>{formatCount(r.order_count)}</td>
                  </tr>
                );
              })}
            </tbody>
            {active.length > 0 && (
              <tfoot>
                <tr className="border-t border-border-subtle font-semibold">
                  <td className="py-2">Total</td>
                  <td className={NUM_CELL}>{formatIdrFull(sums.total)}</td>
                  <td className={NUM_CELL} />
                  <td className={NUM_CELL}>{formatCount(sums.orders)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </PanelCard>
    </ReportShell>
  );
}
