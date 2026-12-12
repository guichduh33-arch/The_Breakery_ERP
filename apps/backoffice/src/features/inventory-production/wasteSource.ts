// apps/backoffice/src/features/inventory-production/wasteSource.ts
//
// ADR-069 — origine d'une déclaration de perte : saisie du personnel ou perte
// automatique (réserve Delight expirée au comptage, règle de fin de journée
// d'un ancien comptage). Les VALEURS viennent de l'enum Postgres
// `stock_declaration_source` via les types générés : le `Record` force le
// typecheck à casser si une valeur est ajoutée ou retirée côté base.

import type { Database } from '@breakery/supabase';

export type WasteSource = Database['public']['Enums']['stock_declaration_source'];

export const WASTE_SOURCE_LABELS: Record<WasteSource, string> = {
  staff:                  'Staff',
  delight_reserve_expiry: 'Automatic — Delight reserve expired',
  closing_rule:           'Automatic — closing rule',
};

export function isWasteSource(value: unknown): value is WasteSource {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WASTE_SOURCE_LABELS, value);
}

/** Vrai pour toute perte que le système a déclarée seul. */
export function isAutomaticWaste(source: WasteSource | null | undefined): boolean {
  return source != null && source !== 'staff';
}

/** Libellé court d'une ligne de rapport. Sans déclaration, la ligne est une
 *  péremption de lot (`type` = 'spoilage') ou une annulation de commande. */
export function wasteOriginLabel(source: WasteSource | null | undefined, type?: string): string {
  if (source == null) return type === 'spoilage' ? 'Batch expiry' : 'Other';
  return isAutomaticWaste(source) ? 'Automatic' : 'Staff';
}
