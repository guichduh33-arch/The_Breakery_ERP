// apps/backoffice/src/features/expenses/utils/approvalRules.ts
//
// Lot F1 (audit Finance du 2026-11-30) — deux règles d'approbation lues par la
// fiche dépense ET par le dialogue d'approbation, pour que la fiche dise avant
// le clic ce que le dialogue refuserait après.

import type { ExpenseApprovalRow } from '../hooks/useExpenseApprovals.js';

export interface ApprovalBlockInput {
  createdByUserId?: string | null | undefined;
  approvals?: readonly Pick<ExpenseApprovalRow, 'approver_user_id'>[];
  currentUserId?: string | null | undefined;
  currentUserRole?: string | null | undefined;
}

/**
 * Raison pour laquelle l'utilisateur courant ne peut pas approuver, ou null.
 * Miroir des deux blocs de séparation des tâches d'`approve_expense_v5` :
 * le créateur n'approuve pas sa dépense (sauf SUPER_ADMIN, politique
 * mono-opérateur), et personne n'approuve deux fois.
 */
export function approvalBlockReason({ createdByUserId, approvals = [], currentUserId, currentUserRole }: ApprovalBlockInput): string | null {
  const isSuperAdmin = currentUserRole === 'SUPER_ADMIN';
  const known = currentUserId !== null && currentUserId !== undefined;
  if (!isSuperAdmin && known && createdByUserId !== null && createdByUserId !== undefined && currentUserId === createdByUserId) {
    return 'You cannot approve an expense you created (separation of duties). Another approver must sign it.';
  }
  if (known && approvals.some((a) => a.approver_user_id === currentUserId)) {
    return 'You have already approved this expense. The next step needs another approver.';
  }
  return null;
}

/**
 * Ce que CETTE approbation produit. `approve_expense_v5` (corps live relu le
 * 2026-11-30) n'appelle `_emit_expense_je` qu'à la DERNIÈRE étape : une étape
 * intermédiaire enregistre la signature et ne poste rien. Le dialogue disait
 * l'inverse à chaque étape.
 */
export function approvalConsequence(approvedSteps: number, totalSteps: number): { isFinal: boolean; text: string } {
  const total = Math.max(1, totalSteps);
  const step = Math.min(total, approvedSteps + 1);
  if (step >= total) {
    return {
      isFinal: true,
      text: total === 1
        ? 'Approval posts the journal entry for this expense. This cannot be undone.'
        : `Step ${step} of ${total}, the last one: your approval posts the journal entry for this expense. This cannot be undone.`,
    };
  }
  return {
    isFinal: false,
    text: `Step ${step} of ${total}: your approval is recorded and the expense waits for the next approver. Nothing is posted to the ledger yet.`,
  };
}
