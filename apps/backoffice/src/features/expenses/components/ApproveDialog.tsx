// apps/backoffice/src/features/expenses/components/ApproveDialog.tsx
// S28 + H1 audit fix (2026-06-01): approve_expense — PIN collected in dialog,
// passed as the p_manager_pin RPC arg and verified server-side via verify_user_pin.
// S28 Task 5.H: SOD-aware button state (creator cannot approve their own expense; double-approve blocked).
import { useState } from 'react';
import { Dialog, DialogDescription } from '@breakery/ui';
import { Button, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/BackofficeUi.js';
import { useApproveExpense } from '../hooks/useExpenseActions.js';
import type { ExpenseApprovalRow } from '../hooks/useExpenseApprovals.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { INVOICE_APPROVAL_MESSAGE } from '@/lib/invoiceFiles.js';
// Lot F1 : règles partagées avec la fiche dépense (raison SoD avant le clic,
// conséquence de l'étape courante).
import { approvalBlockReason, approvalConsequence } from '../utils/approvalRules.js';

export interface ApproveDialogProps {
  open: boolean;
  expenseId: string;
  onClose: () => void;
  onSuccess?: () => void;
  /** user_profiles.id of whoever created the expense */
  createdByUserId?: string | null;
  /** existing approval rows for this expense */
  approvals?: ExpenseApprovalRow[];
  /** user_profiles.id of the currently logged-in user */
  currentUserId?: string | null;
  /** role_code of the currently logged-in user — SUPER_ADMIN may self-approve (SOD block 1 relaxed) */
  currentUserRole?: string | null;
  invoiceBlocked?: boolean;
  /** Étapes déjà approuvées (`current_approval_step`). */
  approvedSteps?: number;
  /** Nombre d'étapes de la chaîne figée à la soumission (1 sans instantané). */
  totalSteps?: number;
}

export function ApproveDialog({
  open,
  expenseId,
  onClose,
  onSuccess,
  createdByUserId,
  approvals = [],
  currentUserId,
  currentUserRole,
  invoiceBlocked = false,
  approvedSteps = 0,
  totalSteps = 1,
}: ApproveDialogProps): JSX.Element {
  const [pin, setPin] = useState('');
  const mut = useApproveExpense();

  // Separation-of-duties checks.
  // SUPER_ADMIN may self-approve (single-operator policy) — SOD block 1 is relaxed
  // for that role server-side (approve_expense) and mirrored here.
  const sodTooltip = approvalBlockReason({ createdByUserId, approvals, currentUserId, currentUserRole }) ?? undefined;
  const sodBlocked = sodTooltip !== undefined;
  const consequence = approvalConsequence(approvedSteps, totalSteps);

  function handleClose(): void {
    setPin('');
    mut.reset();
    onClose();
  }

  async function handleSubmit(): Promise<void> {
    if (pin.trim().length === 0 || sodBlocked || invoiceBlocked || mut.isPending) return;
    try {
      await mut.mutateAsync({ id: expenseId, manager_pin: pin.trim() });
      setPin('');
      onSuccess?.();
      onClose();
    } catch {
      // surfaced via mut.error
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Approve expense</DialogTitle>
          <DialogDescription data-testid="approve-consequence">
            {consequence.text} Enter your manager PIN to confirm.
          </DialogDescription>
        </DialogHeader>
        {sodBlocked && (
          <p role="note" className="text-sm text-text-secondary" data-testid="approve-sod-reason">{sodTooltip}</p>
        )}
        <div className="space-y-1">
          <label htmlFor="approve-pin" className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
            Manager PIN
          </label>
          <input
            id="approve-pin"
            type="password"
            inputMode="numeric"
            maxLength={8}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••••"
            className={`w-full rounded-md border border-border-strong bg-bg-input px-3 py-2 text-sm text-text-primary tracking-widest placeholder:text-text-muted ${FOCUS_RING}`}
          />
        </div>
        {invoiceBlocked && <p role="alert" className="text-sm text-danger-as-text">{INVOICE_APPROVAL_MESSAGE}</p>}
        {mut.error !== null && mut.error !== undefined && (
          <p role="alert" className="text-sm text-danger-as-text">{mut.error.message}</p>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={handleClose}>Cancel</Button>
          <Button
            data-testid="approve-submit-btn"
            type="button"
            variant="ink"
            onClick={() => { void handleSubmit(); }}
            disabled={sodBlocked || mut.isPending || invoiceBlocked || pin.trim().length === 0}
            title={sodTooltip}
          >
            {mut.isPending ? 'Approving…' : sodBlocked ? 'Cannot approve' : consequence.isFinal ? 'Approve and post' : 'Approve step'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
