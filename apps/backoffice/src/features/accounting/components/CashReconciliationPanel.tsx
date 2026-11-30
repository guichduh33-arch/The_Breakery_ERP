// apps/backoffice/src/features/accounting/components/CashReconciliationPanel.tsx
// Cash Wallets module — "counted vs GL" reconciliation panel.
// Posts an adjustment_gain (counted > GL) or adjustment_loss (counted < GL)
// via useRecordCashMovement, which creates a balanced JE.
//
// Lot F1 (audit Finance du 2026-11-30) : « Book overage/shortage » postait
// l'écriture AU PREMIER CLIC — sans confirmation, sans dire les comptes, avec
// un motif enregistré en nombres bruts (« counted 600000 vs GL 620000 »). Le
// geste passe maintenant en deux temps : « Review adjustment » ouvre l'aperçu
// (comptes, soldes avant/après, irréversibilité) et seul « Post adjustment »
// écrit. Le motif enregistré est formaté.
import { useState } from 'react';
import { Card, Button } from '@/components/BackofficeUi.js';
import { formatCurrency, todayIsoDate } from '@breakery/utils';
import type { WalletBalance } from '../hooks/useCashWallets.js';
import { useRecordCashMovement, type AdjustableWalletCode } from '../hooks/useRecordCashMovement.js';
import { useMoneyAccounts } from '../hooks/useMoneyAccounts.js';
import { cashMovementKeys } from '../utils/cashMovementFlow.js';
import { WALLET_LABELS } from '../utils/accountRefs.js';
import { ConsequencePanel } from './ConsequencePanel.js';
import { useAuthStore } from '@/stores/authStore.js';
// Le champ « Counted » rendait ~37 px (`py-2`) sans anneau de focus, contre les
// 44 px et l'anneau or de DESIGN.md § Champs. C'est le champ sur lequel on saisit
// un comptage physique de caisse : `h-touch-min` (44 px) + `FOCUS_RING`.
import { FOCUS_RING } from '@/components/focusRing.js';

// La date du mouvement passe par le helper MUTUALISÉ du fuseau métier. Le
// calcul local qu'il remplace — `new Date().toISOString().slice(0, 10)` —
// rendait de l'UTC : entre minuit et 08 h WITA, l'écart de caisse partait au
// grand livre DATÉ DE LA VEILLE. C'est précisément la plage où l'on compte une
// caisse fermée, et une période déjà close refuse l'écriture (ou pire,
// l'accepte et fausse un rapprochement déjà signé). Même famille de bug que
// `monthStartIsoDate`, même remède.

/** Motif enregistré avec l'ajustement : lisible dans le journal, montants formatés. */
export function reconciliationRemark(wallet: WalletBalance, counted: number): string {
  const name = WALLET_LABELS[wallet.account_code] ?? wallet.account_name;
  return `Cash count ${name}: counted ${formatCurrency(counted)}, ledger ${formatCurrency(wallet.balance)}`;
}

export function CashReconciliationPanel({ wallet }: { wallet: WalletBalance }) {
  const canAdjust = useAuthStore((s) => s.hasPermission('accounting.cash.adjust'));
  const [counted, setCounted] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const mut = useRecordCashMovement();
  const accountOf = useMoneyAccounts();
  const countedValue = counted === '' ? null : Number(counted);
  const diff = countedValue === null || !Number.isFinite(countedValue) ? 0 : countedValue - wallet.balance;
  const type = diff > 0 ? 'adjustment_gain' : 'adjustment_loss';
  const walletCode = wallet.account_code as AdjustableWalletCode;
  const keys = cashMovementKeys(type, walletCode);
  const from = accountOf(keys.from);
  const to = accountOf(keys.to);
  const amount = Math.abs(diff);
  const walletIsFrom = type === 'adjustment_loss';

  const book = () => {
    if (diff === 0 || countedValue === null) return;
    mut.mutate(
      {
        movementType: type,
        amount,
        movementDate: todayIsoDate(),
        remark: reconciliationRemark(wallet, countedValue),
        walletCode,
      },
      { onSuccess: () => { setCounted(''); setReviewing(false); } },
    );
  };

  return (
    <Card className="p-4 space-y-2">
      <h3 className="font-medium">Reconcile {wallet.account_name}</h3>
      <div className="text-sm text-text-muted">
        GL balance:{' '}
        <span className="font-data tabular-nums">{formatCurrency(wallet.balance)}</span>
      </div>
      {/* Le `placeholder` portait déjà le bon texte — mais il s'efface à la
          première frappe, et ce champ décide d'un écart de caisse imputé au
          grand livre. Promu en `<label>` persistant (WCAG 1.3.1 / 4.1.2). */}
      <label
        htmlFor={`cash-counted-${wallet.account_code}`}
        className="font-data font-semibold block text-xs uppercase tracking-widest text-text-secondary"
      >
        Counted (physical)
      </label>
      <input
        id={`cash-counted-${wallet.account_code}`}
        type="number"
        min={0}
        step={1}
        inputMode="numeric"
        value={counted}
        onChange={(e) => { setCounted(e.target.value); setReviewing(false); }}
        className={`h-touch-min w-full rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary ${FOCUS_RING}`}
      />
      {counted !== '' && (
        <div className={`text-sm ${diff === 0 ? 'text-success' : 'text-warning'}`}>
          Difference:{' '}
          <span className="font-data tabular-nums">{formatCurrency(diff)}</span>
        </div>
      )}
      {reviewing && diff !== 0 && (
        <ConsequencePanel
          testId="cash-adjustment-consequence"
          rows={[
            { role: 'From', account: from, amount, direction: 'out', balanceBefore: walletIsFrom ? wallet.balance : null },
            { role: 'To', account: to, amount, direction: 'in', balanceBefore: walletIsFrom ? null : wallet.balance },
          ]}
          footnote="Posts one balanced journal entry dated today, so the ledger matches your count. It cannot be edited afterwards: a mistake is corrected with a new movement."
        />
      )}
      {mut.isError && (
        <p className="text-sm text-danger-as-text" role="alert">{(mut.error).message}</p>
      )}
      {/* `secondary`, pas `ink` : ce panneau vit sur CashTreasuryPage, dont le
        * bandeau porte déjà « New movement » en encre. The One Ink Fill Rule
        * ne se mesure pas sur l'état au repos. */}
      <div className="flex flex-wrap gap-2">
        {!reviewing ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={diff === 0 || mut.isPending || !canAdjust}
            onClick={() => setReviewing(true)}
          >
            {diff === 0 ? 'Balanced' : `Review ${diff > 0 ? 'overage' : 'shortage'}`}
          </Button>
        ) : (
          <>
            <Button variant="secondary" size="sm" onClick={() => setReviewing(false)} disabled={mut.isPending}>
              Back
            </Button>
            <Button variant="secondary" size="sm" onClick={book} disabled={mut.isPending || !canAdjust} data-testid="cash-adjustment-post">
              {mut.isPending ? 'Posting…' : `Post ${diff > 0 ? 'overage' : 'shortage'} of ${formatCurrency(amount)}`}
            </Button>
          </>
        )}
      </div>
      {!canAdjust && (
        <p className="text-xs text-text-muted">Requires cash-adjust permission</p>
      )}
    </Card>
  );
}
