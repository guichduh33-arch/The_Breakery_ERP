// apps/backoffice/src/features/inventory-production/productionEntryErrors.ts
//
// Phrases des refus de la production par lot qui n'ont pas d'effet d'écran
// propre (les pénuries et le forçage restent dans la carte de saisie).

import type { RecordBatchProductionErrorCode } from './hooks/useRecordBatchProduction.js';

const PHRASES: Partial<Record<RecordBatchProductionErrorCode, string>> = {
  invalid_production_date: 'Invalid production date/time.',
  recipe_not_found: 'A selected product has no active recipe.',
  waste_reason_required: 'Every line with waste needs a valid waste reason.',
  invalid_waste_reason: 'Every line with waste needs a valid waste reason.',
  unit_conversion_missing: 'A recipe line uses a unit that cannot be converted to the material stock unit. Fix the recipe first.',
  invalid_fresh_qty: 'Pieces from the display must be zero or more, with at most three decimals.',
  fresh_base_not_found: 'The recipe of a selected product changed. Reload the page and enter it again.',
  fresh_qty_exceeds_recipe: 'More pieces from the display than the recipe uses. Check the quantities.',
};

export function batchProductionErrorText(code: RecordBatchProductionErrorCode): string {
  return PHRASES[code] ?? `Error: ${code}`;
}
