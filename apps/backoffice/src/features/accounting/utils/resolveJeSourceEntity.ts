// apps/backoffice/src/features/accounting/utils/resolveJeSourceEntity.ts
//
// D'une écriture (`journal_entries.reference_type` + `reference_id`) à la pièce
// qui l'a émise. Réutilise `buildDrilldownUrl` / `DrilldownLink` (rapports) au
// lieu de recoder les routes.
//
// Lot F2 (audit Finance, 2026-11-30) — la table couvre TOUTES les valeurs de la
// contrainte `journal_entries_reference_type_check`. Chaque valeur a une
// règle, et une règle sans cible porte sa raison écrite : un test vérifie
// qu'aucune valeur n'est oubliée.
//
// Le sens de `reference_id` a été relu sur les corps live (`pg_get_functiondef`)
// de la base de dev le 2026-11-30, pas dans les fichiers de migration. Quatre
// sortes de règles :
//
//   · `direct` — `reference_id` EST l'id de la pièce affichable.
//   · `lookup` — `reference_id` est l'id d'une ligne intermédiaire ; la pièce
//     affichable se lit par une colonne de cette ligne (ex. un remboursement →
//     sa commande). La lecture est faite par `useJeSourceTarget`, dans le
//     tiroir d'écriture ; les listes (grand livre) ne la font pas et rendent
//     alors le libellé en texte.
//   · `list` — la pièce n'a pas de page de détail ; le lien ouvre la liste.
//   · `none` — aucun lien, raison écrite.
//
// Piège gardé depuis la revue I-1 (session 59) : pour `sale_refund`,
// `reference_id` est un `refunds.id`, PAS un `orders.id` (trigger
// `fn_create_je_for_refund`, `NEW.id` de la ligne `refunds`). Le mapper vers
// `order` construirait /orders/<refund_uuid>, une 404. D'où la règle `lookup`.

import type { DrilldownEntity } from '@/features/reports/utils/buildDrilldownUrl.js';

/** Valeurs de `journal_entries_reference_type_check`, relues le 2026-11-30 ;
 *  `payroll_deduction` ajoutée le 2026-12-09 (ADR-066), `b2b_payment_void`
 *  le 2026-12-16 (void_b2b_payment_v1). */
export const JE_REFERENCE_TYPES = [
  'sale', 'sale_void', 'sale_refund', 'purchase', 'purchase_return',
  'purchase_payment', 'expense', 'expense_payment', 'shift_close', 'adjustment',
  'waste', 'opname', 'production', 'transfer', 'manual', 'pos_outstanding',
  'pos_outstanding_payment', 'stock_movement', 'void', 'refund', 'cash_movement',
  'b2b_order', 'b2b_payment', 'b2b_adjustment', 'b2b_order_cancel', 'year_close',
  'store_credit_grant', 'store_credit_conversion', 'store_credit_expiry',
  'customer_advance_receipt', 'customer_advance_application',
  'fixed_asset_depreciation', 'fixed_asset_disposal', 'payroll_deduction',
  'b2b_payment_void',
] as const;

export type JeReferenceType = (typeof JE_REFERENCE_TYPES)[number];

/** Table et colonne lues pour passer de la ligne intermédiaire à la pièce. */
export interface JeSourceLookup {
  table: 'refunds' | 'goods_receipt_notes' | 'purchase_payments' | 'customer_store_credit_ledger'
    | 'payroll_deductions';
  column: 'order_id' | 'po_id' | 'purchase_order_id' | 'customer_id';
}

export type JeSourceRule =
  | { kind: 'direct'; entity: DrilldownEntity }
  | { kind: 'lookup'; entity: DrilldownEntity; via: JeSourceLookup }
  | { kind: 'list'; entity: DrilldownEntity }
  | { kind: 'none'; reason: string };

const NO_WRITER = 'No live function writes this source type.';

export const JE_SOURCE_RULES: Readonly<Record<JeReferenceType, JeSourceRule>> = {
  // orders.id — create_sale_journal_entry, retry_sale_journal_entry, _post_pos_outstanding.
  sale:             { kind: 'direct', entity: 'order' },
  sale_void:        { kind: 'direct', entity: 'order' },
  // Aucun émetteur live ; gardé vers la commande comme avant le lot F2.
  void:             { kind: 'direct', entity: 'order' },
  // orders.id — seul l'import historique l'écrit.
  pos_outstanding:  { kind: 'direct', entity: 'order' },
  // refunds.id → refunds.order_id.
  sale_refund:      { kind: 'lookup', entity: 'order', via: { table: 'refunds', column: 'order_id' } },
  refund:           { kind: 'none', reason: NO_WRITER },
  // goods_receipt_notes.id → po_id (la réception, puis son annulation).
  purchase:         { kind: 'lookup', entity: 'purchase_order', via: { table: 'goods_receipt_notes', column: 'po_id' } },
  purchase_return:  { kind: 'lookup', entity: 'purchase_order', via: { table: 'goods_receipt_notes', column: 'po_id' } },
  // purchase_payments.id → purchase_order_id (une contre-passation pointe sa propre ligne).
  purchase_payment: { kind: 'lookup', entity: 'purchase_order', via: { table: 'purchase_payments', column: 'purchase_order_id' } },
  // expenses.id — _emit_expense_je, pay_expense.
  expense:          { kind: 'direct', entity: 'expense' },
  expense_payment:  { kind: 'direct', entity: 'expense' },
  // orders.id d'une commande B2B — create_b2b_order, edit_b2b_order, cancel_b2b_order.
  b2b_order:        { kind: 'direct', entity: 'b2b_order' },
  b2b_order_cancel: { kind: 'direct', entity: 'b2b_order' },
  // record_b2b_payment écrit NULL ; adjust_b2b_balance_v5 écrit l'id de
  // b2b_balance_adjustments, sans page dédiée : la liste des factures.
  b2b_payment:      { kind: 'list', entity: 'b2b_invoices' },
  b2b_adjustment:   { kind: 'list', entity: 'b2b_invoices' },
  // b2b_payments.id du règlement annulé — pas de page pour un règlement seul.
  b2b_payment_void: { kind: 'list', entity: 'b2b_invoices' },
  // Trois sens selon l'émetteur (mouvement, session, clé d'idempotence) : la trésorerie.
  cash_movement:    { kind: 'list', entity: 'cash_treasury' },
  // customer_store_credit_ledger.id → customer_id.
  store_credit_grant:      { kind: 'lookup', entity: 'customer', via: { table: 'customer_store_credit_ledger', column: 'customer_id' } },
  store_credit_conversion: { kind: 'lookup', entity: 'customer', via: { table: 'customer_store_credit_ledger', column: 'customer_id' } },
  store_credit_expiry:     { kind: 'lookup', entity: 'customer', via: { table: 'customer_store_credit_ledger', column: 'customer_id' } },
  // payroll_deductions.id → customer_id (ADR-066, famille settle_outstanding_by_payroll).
  payroll_deduction:       { kind: 'lookup', entity: 'customer', via: { table: 'payroll_deductions', column: 'customer_id' } },
  // fixed_assets.id — _post_fixed_asset_depreciation, dispose_fixed_asset.
  fixed_asset_depreciation: { kind: 'direct', entity: 'fixed_asset' },
  fixed_asset_disposal:     { kind: 'direct', entity: 'fixed_asset' },
  shift_close:      { kind: 'none', reason: 'The back-office has no page for a single shift (pos_sessions).' },
  stock_movement:   { kind: 'none', reason: 'The back-office has no page for a single stock movement.' },
  production:       { kind: 'none', reason: 'The back-office has no page for a single production record.' },
  pos_outstanding_payment: { kind: 'none', reason: 'The reference is an idempotency key, not a document id.' },
  customer_advance_receipt:     { kind: 'none', reason: 'The reference points to one of three payment tables (historical import only).' },
  customer_advance_application: { kind: 'none', reason: 'The reference points to one of three payment tables (historical import only).' },
  manual:           { kind: 'none', reason: 'A manual entry has no source document.' },
  year_close:       { kind: 'none', reason: 'The year close carries no reference; the year is in the description.' },
  adjustment:       { kind: 'none', reason: NO_WRITER },
  waste:            { kind: 'none', reason: NO_WRITER },
  opname:           { kind: 'none', reason: NO_WRITER },
  transfer:         { kind: 'none', reason: NO_WRITER },
};

export function jeSourceRule(referenceType: string | null): JeSourceRule | null {
  if (referenceType === null) return null;
  return (JE_SOURCE_RULES as Readonly<Record<string, JeSourceRule>>)[referenceType] ?? null;
}

export interface JeSourceTarget {
  entity: DrilldownEntity;
  id: string;
}

/**
 * Cible SYNCHRONE : règles `direct` et `list`. Une règle `lookup` ou `none`
 * rend `null` ici — l'appelant rend le libellé en texte, ou passe par
 * `useJeSourceTarget` pour la lecture.
 */
export function resolveJeSourceEntity(
  referenceType: string | null,
  referenceId: string | null,
): JeSourceTarget | null {
  const rule = jeSourceRule(referenceType);
  if (rule === null) return null;
  if (rule.kind === 'direct') return { entity: rule.entity, id: referenceId ?? '' };
  if (rule.kind === 'list') return { entity: rule.entity, id: '' };
  return null;
}
