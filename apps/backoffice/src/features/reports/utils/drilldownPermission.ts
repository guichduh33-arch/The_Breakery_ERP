// apps/backoffice/src/features/reports/utils/drilldownPermission.ts
//
// Lot F2 (audit Finance) — un lien de drill-down ne doit jamais mener à une
// page refusée. Cette table reprend le `PermissionGate` de la route cible
// (`routes/index.tsx`, relu le 2026-11-30). Une entité absente de la table
// n'a pas de garde vérifiée ici : l'appelant garde son comportement d'avant.
//
// Elle n'est PAS branchée dans `DrilldownLink` lui-même : tous les rapports
// l'utilisent, et beaucoup de tests le rendent sans magasin d'authentification.
// Les écrans du lot F2 la consultent explicitement.

import type { PermissionCode } from '@breakery/supabase';
import type { DrilldownEntity } from './buildDrilldownUrl.js';

export const DRILLDOWN_PERMISSION: Partial<Record<DrilldownEntity, PermissionCode>> = {
  account:       'accounting.gl.read',
  journal:       'accounting.gl.read',
  journal_entry: 'accounting.gl.read',
  b2b_order:     'b2b.read',
  b2b_invoices:  'b2b.read',
  fixed_asset:   'reports.statements.read',
  customer:      'customers.read',
};

/** Vrai si le lecteur peut ouvrir la cible (ou si aucune garde n'est connue). */
export function canOpenDrilldown(
  entity: DrilldownEntity,
  hasPermission: (code: PermissionCode) => boolean,
): boolean {
  const required = DRILLDOWN_PERMISSION[entity];
  return required === undefined || hasPermission(required);
}
