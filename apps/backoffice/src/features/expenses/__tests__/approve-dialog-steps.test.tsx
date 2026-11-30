// Lot F1 (audit Finance du 2026-11-30) — `approve_expense_v5` ne poste
// l'écriture qu'à la DERNIÈRE étape. Le dialogue annonçait « posts a journal
// entry, cannot be undone » à chaque étape ; il dit maintenant ce que CETTE
// signature produit, et la raison d'un refus de séparation des tâches se lit
// en texte, pas seulement dans un `title`.

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ApproveDialog } from '@/features/expenses/components/ApproveDialog.js';
import { approvalBlockReason, approvalConsequence } from '@/features/expenses/utils/approvalRules.js';

vi.mock('@/features/expenses/hooks/useExpenseActions.js', () => ({
  useApproveExpense: () => ({ mutateAsync: vi.fn(), isPending: false, error: null, reset: vi.fn() }),
}));

describe('approvalConsequence', () => {
  it('posts on a single-step chain', () => {
    const c = approvalConsequence(0, 1);
    expect(c.isFinal).toBe(true);
    expect(c.text).toMatch(/posts the journal entry/);
  });
  it('posts nothing on an intermediate step', () => {
    const c = approvalConsequence(0, 2);
    expect(c.isFinal).toBe(false);
    expect(c.text).toMatch(/Step 1 of 2/);
    expect(c.text).toMatch(/Nothing is posted/);
  });
  it('posts on the last step of a longer chain', () => {
    const c = approvalConsequence(1, 2);
    expect(c.isFinal).toBe(true);
    expect(c.text).toMatch(/Step 2 of 2, the last one/);
  });
  it('treats a missing snapshot as one step', () => {
    expect(approvalConsequence(0, 0).isFinal).toBe(true);
  });
});

describe('approvalBlockReason', () => {
  it('blocks the creator but not a SUPER_ADMIN creator', () => {
    expect(approvalBlockReason({ createdByUserId: 'u1', currentUserId: 'u1', currentUserRole: 'MANAGER' })).toMatch(/you created/);
    expect(approvalBlockReason({ createdByUserId: 'u1', currentUserId: 'u1', currentUserRole: 'SUPER_ADMIN' })).toBeNull();
  });
  it('blocks a second signature by the same approver', () => {
    expect(approvalBlockReason({ createdByUserId: 'x', currentUserId: 'u1', approvals: [{ approver_user_id: 'u1' }] })).toMatch(/already approved/);
  });
});

describe('ApproveDialog wording', () => {
  it('says an intermediate step posts nothing and labels the button accordingly', () => {
    render(<ApproveDialog open expenseId="e1" onClose={vi.fn()} createdByUserId="other" currentUserId="me" approvedSteps={0} totalSteps={2} />);
    expect(screen.getByTestId('approve-consequence')).toHaveTextContent(/Nothing is posted to the ledger yet/);
    expect(screen.getByTestId('approve-submit-btn')).toHaveTextContent('Approve step');
  });
  it('shows the separation-of-duties reason as text', () => {
    render(<ApproveDialog open expenseId="e1" onClose={vi.fn()} createdByUserId="me" currentUserId="me" currentUserRole="MANAGER" />);
    expect(screen.getByTestId('approve-sod-reason')).toHaveTextContent(/you created/);
  });
});
