// apps/backoffice/src/features/expenses/components/PayDialog.tsx
//
// Lot F1 (audit Finance du 2026-11-30). Le dialogue ne montrait ni le montant,
// ni le compte qui paie, ni ce que le clic écrit, et pré-choisissait « Cash »
// pour une dépense à crédit. Il dit maintenant la vérité de `pay_expense_v6`
// (corps live relu le 2026-11-30) :
//   · dépense réglée comptant, par virement ou par carte : l'argent est DÉJÀ
//     sorti à l'approbation (`_emit_expense_je` crédite le compte de
//     règlement) ; le paiement ne poste AUCUNE écriture, il marque la dépense ;
//   · dépense à crédit : le paiement solde la dette (débit `EXPENSE_AP`) et
//     sort l'argent du compte du moyen choisi. Aucun moyen n'est pré-choisi :
//     le bouton reste verrouillé, et le dit, tant qu'on n'a pas choisi.
import { useState } from 'react';
import { Dialog, DialogDescription, Select } from '@breakery/ui';
import { formatCurrency } from '@breakery/utils';
import { Button, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/BackofficeUi.js';
import { usePayExpense } from '../hooks/useExpenseActions.js';
import { INVOICE_PAYMENT_MESSAGE } from '@/lib/invoiceFiles.js';
import { ConsequencePanel } from '@/features/accounting/components/ConsequencePanel.js';
import { useMoneyAccounts } from '@/features/accounting/hooks/useMoneyAccounts.js';
import { accountRefLabel, expenseSettlementKey } from '@/features/accounting/utils/accountRefs.js';

export interface PayDialogProps {
  open: boolean;
  expenseId: string;
  recordedPaymentMethod: string;
  /** Montant TTC de la dépense, pour l'aperçu. */
  amount: number;
  onClose: () => void;
  onSuccess?: () => void;
  invoiceBlocked?: boolean;
}

type SettleMethod = 'cash' | 'transfer' | 'card';

const METHOD_LABEL: Record<string, string> = { cash: 'Cash', transfer: 'Bank transfer', card: 'Card' };

export function PayDialog({ open, expenseId, recordedPaymentMethod, amount, onClose, onSuccess, invoiceBlocked = false }: PayDialogProps): JSX.Element {
  const [method, setMethod] = useState<SettleMethod | ''>('');
  const mut = usePayExpense();
  const accountOf = useMoneyAccounts();
  const isCredit = recordedPaymentMethod === 'credit';
  const recordedLabel = METHOD_LABEL[recordedPaymentMethod] ?? recordedPaymentMethod;
  const methodMissing = isCredit && method === '';
  const recordedKey = expenseSettlementKey(recordedPaymentMethod);
  const settleKey = method === '' ? null : expenseSettlementKey(method);

  function handleClose(): void {
    setMethod('');
    onClose();
  }

  async function handleSubmit(): Promise<void> {
    if (invoiceBlocked || mut.isPending || methodMissing) return;
    try {
      await mut.mutateAsync({ id: expenseId, ...(isCredit ? { paymentMethod: method } : {}) });
      onSuccess?.();
      handleClose();
    } catch {
      // surfaced via mut.error
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark expense as paid</DialogTitle>
          <DialogDescription>
            {isCredit
              ? <>This expense was bought on credit. Paying it now settles <span className="font-data tabular-nums">{formatCurrency(amount)}</span> of debt.</>
              : <>Amount <span className="font-data tabular-nums">{formatCurrency(amount)}</span>. The recorded payment method is fixed at approval.</>}
          </DialogDescription>
        </DialogHeader>
        {isCredit ? <div className="space-y-1">
          <label htmlFor="pay-method" className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
            Paid with
          </label>
          <Select
            id="pay-method"
            value={method}
            onChange={(e) => setMethod(e.target.value as SettleMethod | '')}
            className="w-full"
            aria-describedby="pay-method-hint"
          >
            <option value="">Choose how it was paid</option>
            <option value="cash">Cash</option>
            <option value="transfer">Bank transfer</option>
            <option value="card">Card</option>
          </Select>
          {methodMissing && (
            <p id="pay-method-hint" className="text-xs text-text-muted">Choose how it was paid to see the entry and confirm.</p>
          )}
        </div> : <div className="space-y-1">
          <p className="text-sm text-text-secondary">Recorded payment method</p>
          <p className="font-medium text-text-primary">{recordedLabel}</p>
        </div>}

        {isCredit && settleKey !== null && (
          <ConsequencePanel
            testId="pay-consequence"
            rows={[
              { role: 'Paid from', account: accountOf(settleKey), amount, direction: 'out' },
              { role: 'Clears', account: accountOf('EXPENSE_AP'), amount, direction: 'out' },
            ]}
            footnote="Posts one balanced journal entry dated today and marks the expense as paid. It cannot be undone."
          />
        )}
        {!isCredit && (
          <p className="rounded border border-border-subtle bg-surface-inert p-3 text-xs text-text-muted" data-testid="pay-no-entry">
            No journal entry is posted: the money already left{' '}
            {recordedKey === null ? 'its account' : <span className="text-text-secondary">{accountRefLabel(accountOf(recordedKey))}</span>}
            {' '}when the expense was approved. This only records that it was handed over. It cannot be undone.
          </p>
        )}

        {invoiceBlocked && <p role="alert" className="text-sm text-danger-as-text">{INVOICE_PAYMENT_MESSAGE}</p>}
        {mut.error !== null && mut.error !== undefined && (
          <p role="alert" className="text-sm text-danger-as-text">{mut.error.message}</p>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={handleClose}>Cancel</Button>
          <Button type="button" variant="ink" onClick={() => { void handleSubmit(); }} disabled={mut.isPending || invoiceBlocked || methodMissing}>
            {mut.isPending ? 'Marking…' : 'Mark paid'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
