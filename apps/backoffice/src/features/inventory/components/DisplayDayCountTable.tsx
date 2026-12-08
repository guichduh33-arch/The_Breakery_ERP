// apps/backoffice/src/features/inventory/components/DisplayDayCountTable.tsx
//
// ADR-058, lot L3 — une ligne par produit du comptage du soir (spécification
// 058x, 6.4 à 6.7) : attendu, compté, corrigé, manquant, sortie au
// congélateur ou en réserve Delight, perte de règle,
// remarque sur les pièces manquantes et statut des déclarations (file de
// l'ADR-041, que ce tableau montre sans la modifier).

import type { JSX } from 'react';
import { formatDateTimeShortWita } from '@breakery/utils';
import { formatWasteReason } from '@/features/inventory-production/wasteReasons.js';
import { dayEndRuleLabel, type DisplayCountMode, type DisplayDayEndRule } from '@/features/products/displaySettings.js';
import type { ReviewItem } from '../displayDayReview.js';
import { NUM_CELL, NUM_HEAD, TEXT_HEAD, declarationStatusLabel, qty } from './displayReviewFormat.js';

// Valeur de l'enum `display_count_mode`, vérifiée par le typecheck.
const OPTIONAL: DisplayCountMode = 'optional';

// Destination des pièces sorties au comptage (`transfer_qty`), selon la règle
// saisie. Seules ces deux règles déplacent des pièces sans perte (6.4, point 3).
const MOVED_TO: Partial<Record<DisplayDayEndRule, string>> = {
  freeze: 'to the freezer',
  delight_reserve: 'to the Delight reserve',
};

const REFERENCE_LABELS: Readonly<Record<string, string>> = {
  display: 'Display balance',
  general: 'General stock (legacy)',
  fresh_production: 'Fresh production (legacy)',
};

function Declarations({ item }: { item: ReviewItem }): JSX.Element {
  const lines: string[] = [];
  if (item.rule_loss !== null) lines.push(`Rule loss: ${declarationStatusLabel(item.rule_loss.declaration_status)}`);
  if (item.remark !== null) lines.push(`Missing pieces: ${declarationStatusLabel(item.remark.declaration_status)}`);
  if (lines.length === 0) return <span className="text-text-muted">None</span>;
  return <>{lines.map((l) => <span key={l} className="block whitespace-nowrap">{l}</span>)}</>;
}

// Pièces sorties sans perte : congélateur ou réserve Delight du lendemain.
// Les autres règles ne déplacent rien : un tiret, pas un zéro trompeur.
function Moved({ item }: { item: ReviewItem }): JSX.Element {
  const destination = item.day_end_rule === null ? undefined : MOVED_TO[item.day_end_rule];
  if (destination === undefined || item.transfer_qty === null) return <span className="text-text-muted">—</span>;
  return (
    <>
      <span className="block">{qty(item.transfer_qty, item.unit)}</span>
      <span className="block font-body text-xs text-text-secondary">{destination}</span>
    </>
  );
}

function Remark({ item }: { item: ReviewItem }): JSX.Element {
  const r = item.remark;
  if (r === null) {
    return (item.missing_qty ?? 0) > 0
      ? <span className="font-medium text-danger-as-text">Remark missing</span>
      : <span className="text-text-muted">—</span>;
  }
  return (
    <>
      <span className="block">{formatWasteReason(r.waste_reason, r.note)}</span>
      <span className="block text-xs text-text-secondary">
        {r.recorded_by_name ?? 'Unknown'}{r.recorded_at !== null && ` · ${formatDateTimeShortWita(r.recorded_at)}`}
      </span>
    </>
  );
}

export function DisplayDayCountTable({ items }: { items: ReviewItem[] }): JSX.Element {
  if (items.length === 0) return <p className="text-sm text-text-secondary">This count has no product lines.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">
          Display count per product: expected, counted and corrected remaining, missing pieces, pieces moved to the freezer or the Delight reserve, rule losses, remarks and declaration status
        </caption>
        <thead>
          <tr className="text-text-secondary">
            <th scope="col" className={TEXT_HEAD}>Product</th>
            <th scope="col" className={TEXT_HEAD}>Day-end rule</th>
            <th scope="col" className={NUM_HEAD}>Expected</th>
            <th scope="col" className={NUM_HEAD}>Counted</th>
            <th scope="col" className={NUM_HEAD}>Corrected</th>
            <th scope="col" className={NUM_HEAD}>Missing</th>
            <th scope="col" className={NUM_HEAD}>Moved</th>
            <th scope="col" className={TEXT_HEAD}>Rule loss</th>
            <th scope="col" className={TEXT_HEAD}>Remark</th>
            <th scope="col" className={TEXT_HEAD}>Declarations</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.product_id} className="border-t border-border-subtle align-top">
              <th scope="row" className="p-2 text-left font-medium">
                {item.product_name}
                {item.count_mode === OPTIONAL && <span className="block text-xs font-normal text-text-muted">Optional count</span>}
                {item.reference_basis !== null && item.reference_basis !== 'display' && (
                  <span className="block text-xs font-normal text-text-muted">
                    Reference: {REFERENCE_LABELS[item.reference_basis] ?? item.reference_basis}
                  </span>
                )}
              </th>
              <td className="p-2">{dayEndRuleLabel(item.day_end_rule)}</td>
              <td className={NUM_CELL}>{qty(item.expected_qty, item.unit)}</td>
              <td className={NUM_CELL}>{qty(item.counted_qty, item.unit)}</td>
              <td className={NUM_CELL}>{qty(item.corrected_qty, item.unit)}</td>
              <td className={NUM_CELL}>{qty(item.missing_qty, item.unit)}</td>
              <td className={NUM_CELL}><Moved item={item} /></td>
              <td className="p-2">
                {item.rule_loss === null ? <span className="text-text-muted">—</span> : (
                  <>
                    <span className="block font-mono tabular-nums">{qty(item.rule_loss.quantity, item.unit)}</span>
                    <span className="block text-xs text-text-secondary">
                      {formatWasteReason(item.rule_loss.reason_code, item.rule_loss.reason)}
                    </span>
                  </>
                )}
              </td>
              <td className="p-2"><Remark item={item} /></td>
              <td className="p-2"><Declarations item={item} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
