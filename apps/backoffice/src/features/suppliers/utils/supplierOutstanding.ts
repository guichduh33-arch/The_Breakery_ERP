// apps/backoffice/src/features/suppliers/utils/supplierOutstanding.ts
//
// S3-07 — « Combien je dois à ce fournisseur » : une seule règle, celle du
// rapport des paiements fournisseurs (RPC `get_supplier_payments`, CTE
// `open_po` / `open_bal`). Un bon compte s'il est reçu (`status = 'received'`)
// ou partiellement reçu (`status = 'partial'`, audit des rapports lot B,
// 2026-12-04), non supprimé et hors import historique. Son montant dû vaut
// `total_amount` s'il est reçu, la somme de ses réceptions non annulées
// (`goods_receipt_notes.total`) s'il est partiel ; son encours vaut
// `montant dû − Σ purchase_payments.amount`, retenu seulement s'il est > 0.
// Les conditions de paiement (`payment_terms`) n'entrent PAS dans la règle :
// un bon à crédit reçu et jamais payé est dû, c'est le cas que l'ancienne
// heuristique comptait « payé ».
//
// Fonctions pures : pas de React, pas de Supabase.

export interface SupplierLedgerPo {
  status:               string;
  total_amount:         number | string | null;
  is_historical_import: boolean;
  deleted_at:           string | null;
  /** Σ purchase_payments.amount pour ce bon (0 si aucun paiement). */
  paid_amount:          number;
  /** Σ goods_receipt_notes.total non annulées (0 si aucune réception). */
  received_amount:      number;
}

export interface SupplierOutstandingSummary {
  /** Somme des encours positifs — doit égaler `outstanding_total` du rapport. */
  outstanding:  number;
  /** Nombre de bons avec un encours > 0 — `open_po_count` du rapport. */
  openPoCount:  number;
  /** Σ des paiements enregistrés sur les bons non supprimés du fournisseur. */
  totalPaid:    number;
}

/** Encours d'un bon selon la règle du rapport ; 0 s'il n'est pas éligible. */
export function poOutstanding(po: SupplierLedgerPo): number {
  if (po.status !== 'received' && po.status !== 'partial') return 0;
  if (po.deleted_at !== null) return 0;
  if (po.is_historical_import) return 0;
  const due = po.status === 'received' ? Number(po.total_amount ?? 0) : po.received_amount;
  const balance = due - po.paid_amount;
  return balance > 0 ? balance : 0;
}

export function computeSupplierOutstanding(
  pos: readonly SupplierLedgerPo[],
): SupplierOutstandingSummary {
  let outstanding = 0;
  let openPoCount = 0;
  let totalPaid = 0;
  for (const po of pos) {
    const due = poOutstanding(po);
    if (due > 0) {
      outstanding += due;
      openPoCount += 1;
    }
    if (po.deleted_at === null) totalPaid += po.paid_amount;
  }
  return { outstanding, openPoCount, totalPaid };
}

/** Σ des montants d'un embed PostgREST `purchase_payments(amount)`. */
export function sumPayments(payments: readonly { amount: number | string | null }[] | null): number {
  if (payments === null) return 0;
  return payments.reduce((acc, p) => acc + Number(p.amount ?? 0), 0);
}

/**
 * Σ des réceptions non annulées d'un embed PostgREST
 * `goods_receipt_notes(total, cancelled_at)` — la règle de la CTE `grn` du
 * rapport Payables.
 */
export function sumReceipts(
  receipts: readonly { total: number | string | null; cancelled_at: string | null }[] | null,
): number {
  if (receipts === null) return 0;
  return receipts.reduce((acc, g) => (g.cancelled_at === null ? acc + Number(g.total ?? 0) : acc), 0);
}
