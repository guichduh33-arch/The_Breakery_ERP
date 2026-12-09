// Pièces de présentation communes au rapprochement bancaire : fil d'Ariane,
// pastille d'état, en-têtes de table. Présentation seulement, aucune donnée.
import { NavBreadcrumb } from '@/components/NavBreadcrumb.js';

/** Libellé mono en capitales — rôle `label` de DESIGN.md (en-têtes de table, repères). */
export const BANK_LABEL = 'font-data text-xs font-semibold uppercase tracking-[0.14em] text-text-muted';
/** En-tête de table : papier inerte, libellé mono, cellule 14/10. */
export const BANK_TH = `${BANK_LABEL} bg-surface-inert px-3.5 py-2.5 text-left`;
export const BANK_TD = 'px-3.5 py-2.5 align-top';

// Lot F4-02 : le fil se dérive du menu (« Finance › Money › Bank
// reconciliation ») ; un relevé ouvert y ajoute sa feuille.
export function BankBreadcrumb({ current }: { current?: string }) {
  return current === undefined || current === '' ? <NavBreadcrumb /> : <NavBreadcrumb leaf={current} leafMono />;
}

/** Source d'une écriture du compte bancaire, en mots. Un type inconnu s'affiche tel quel, sans soulignés. */
const SOURCE: Record<string, string> = {
  purchase_payment: 'Supplier payment', b2b_payment: 'B2B payment', customer_advance_receipt: 'Customer advance',
  expense: 'Expense', expense_payment: 'Expense payment', pos_outstanding_payment: 'Unpaid order settled',
  sale: 'Sale', sale_refund: 'Refund', manual: 'Manual entry',
};
export const sourceLabel = (referenceType: string) => SOURCE[referenceType] ?? referenceType.replace(/_/g, ' ');

/** Pastille d'état : contour et texte de la couleur d'état, jamais d'aplat. */
export function BankStatus({ finalized }: { finalized: boolean }) {
  return <span className={`inline-flex h-6 items-center rounded-sm border px-2 ${BANK_LABEL} ${finalized ? 'border-success text-success' : 'border-warning text-warning'}`}>
    {finalized ? 'Finalized' : 'Draft'}</span>;
}
