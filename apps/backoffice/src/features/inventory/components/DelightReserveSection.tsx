// apps/backoffice/src/features/inventory/components/DelightReserveSection.tsx
//
// ADR-058, lot L3 — réserve Delight d'un jour de comptage (spécification
// 058x, section 7) : la réserve créée par ce comptage pour le lendemain, la
// réserve vendue ce jour-là, et les manques du rejeu hors ligne (section 5,
// trace `delight_reserve.shortfall`).

import type { JSX } from 'react';
import { formatDateShortWita, formatDateTimeShortWita } from '@breakery/utils';
import type { ReplayShortfall, ReserveRow } from '../displayDayReview.js';
import { NUM_CELL, NUM_HEAD, TEXT_HEAD, qty } from './displayReviewFormat.js';

function ReserveTable({ rows, caption, empty }: { rows: ReserveRow[]; caption: string; empty: string }): JSX.Element {
  if (rows.length === 0) return <p className="text-sm text-text-secondary">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-text-secondary">
            <th scope="col" className={TEXT_HEAD}>Product</th>
            <th scope="col" className={NUM_HEAD}>In</th>
            <th scope="col" className={NUM_HEAD}>Sold</th>
            <th scope="col" className={NUM_HEAD}>Expired</th>
            <th scope="col" className={NUM_HEAD}>Left</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.business_day}-${r.product_id}`} className="border-t border-border-subtle">
              <th scope="row" className="p-2 text-left font-medium">{r.product_name}</th>
              <td className={NUM_CELL}>{qty(r.quantity_in)}</td>
              <td className={NUM_CELL}>{qty(r.quantity_sold)}</td>
              <td className={NUM_CELL}>{qty(r.quantity_expired)}</td>
              <td className={NUM_CELL}>{qty(r.quantity_left)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ShortfallTable({ rows }: { rows: ReplayShortfall[] }): JSX.Element {
  if (rows.length === 0) return <p className="text-sm text-text-secondary">No offline replay shortfall on this day.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">Offline sales replayed after the Morning Delight reserve ran out</caption>
        <thead>
          <tr className="text-text-secondary">
            <th scope="col" className={TEXT_HEAD}>Recorded</th>
            <th scope="col" className={TEXT_HEAD}>Order</th>
            <th scope="col" className={TEXT_HEAD}>Product</th>
            <th scope="col" className={NUM_HEAD}>Requested</th>
            <th scope="col" className={NUM_HEAD}>From reserve</th>
            <th scope="col" className={NUM_HEAD}>Shortfall</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.audit_id} className="border-t border-border-subtle">
              <td className="whitespace-nowrap p-2">{formatDateTimeShortWita(s.recorded_at)}</td>
              <td className="whitespace-nowrap p-2 font-mono">{s.order_number ?? '—'}</td>
              <th scope="row" className="p-2 text-left font-medium">{s.product_name ?? '—'}</th>
              <td className={NUM_CELL}>{qty(s.requested)}</td>
              <td className={NUM_CELL}>{qty(s.taken_from_reserve)}</td>
              <td className={`${NUM_CELL} text-danger-as-text`}>{qty(s.shortfall)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Props {
  day: string;
  nextDay: string;
  created: ReserveRow[];
  ofDay: ReserveRow[];
  shortfalls: ReplayShortfall[];
}

export function DelightReserveSection({ day, nextDay, created, ofDay, shortfalls }: Props): JSX.Element {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="font-medium">Morning Delight reserve created for {formatDateShortWita(nextDay)}</h3>
        <ReserveTable rows={created} caption={`Morning Delight reserve created by this count for ${nextDay}`}
          empty="This count created no Morning Delight reserve." />
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">Morning Delight reserve sold on {formatDateShortWita(day)}</h3>
        <ReserveTable rows={ofDay} caption={`Morning Delight reserve of ${day}`}
          empty="There was no Morning Delight reserve on this day." />
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">Offline replay shortfalls</h3>
        <p className="text-xs text-text-secondary">
          Offline Morning Delight sales already paid, replayed when the reserve was short. The missing pieces were taken from neither the reserve nor the display.
        </p>
        <ShortfallTable rows={shortfalls} />
      </div>
    </div>
  );
}
