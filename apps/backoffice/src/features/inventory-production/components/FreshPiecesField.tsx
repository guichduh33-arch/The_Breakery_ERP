// apps/backoffice/src/features/inventory-production/components/FreshPiecesField.tsx
//
// ADR-079 — combien de pièces de cette production viennent du frais ? La
// question n'apparaît que si la recette contient un produit de vitrine
// alimenté par la production (Croissant pour Croissant Almond).

import type { JSX } from 'react';
import { cn } from '@breakery/ui';
import type { EntryRow } from '../productionEntryValidation.js';
import { FOCUS_RING_INK, INK_FIELD_BOX_CELL } from '../inkPanel.js';

export function FreshPiecesField({ row, onChange }: {
  row: EntryRow;
  onChange: (fresh: string) => void;
}): JSX.Element | null {
  const base = row.product.fresh_base ?? null;
  if (base === null) return null;
  const helpId = `fresh-help-${row.rowId}`;
  const missing = (row.fresh ?? '').trim() === '';
  return (
    <label className="mt-3 block max-w-56 text-xs text-ink-fg-dim">
      <span className="block">{base.name} from the display</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step="1"
        required
        value={row.fresh ?? ''}
        onChange={(e) => { onChange(e.target.value); }}
        aria-label={`${base.name} from the display for ${row.product.name}`}
        aria-describedby={helpId}
        className={cn(INK_FIELD_BOX_CELL, 'mt-1 h-9 w-20', FOCUS_RING_INK, missing && 'border-ink-danger')}
      />
      <span id={helpId} className="mt-1 block">
        Fresh pieces taken from today’s display. Enter 0 if none.
      </span>
    </label>
  );
}
