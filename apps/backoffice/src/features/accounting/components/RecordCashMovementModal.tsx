// apps/backoffice/src/features/accounting/components/RecordCashMovementModal.tsx
// Cash Wallets module — modal to record a manual cash movement (posts a balanced JE).
// Native <select> kept (shared `inputCls` with the hand-styled inputs) so every
// control in this modal stays visually uniform.
//
// Le raisonnement qui suivait — « le primitif Select introduirait un champ isolé
// de 44 px parmi eux » — prenait l'écart pour la norme : DESIGN.md § Champs pose
// 44 px, rayon 4 px, fond feuille blanche et anneau or, et c'est `inputCls` qui
// était hors spécification à ~37 px et sans anneau de focus. Corrigé le
// 2026-08-18 en montant TOUS les contrôles du modal à 44 px : l'uniformité est
// conservée, elle est simplement obtenue à la hauteur du système. Un primitif
// posé ici ne détonnerait plus.
//
// Lot F1 (audit Finance du 2026-11-30). Le modal enregistrait sans rien dire de
// ce qu'il écrivait : douze types en liste plate, ni comptes, ni soldes, et une
// erreur que le lecteur d'écran n'annonçait pas. Il montre désormais, avant
// « Record », le compte qui perd l'argent, celui qui le reçoit et les soldes
// avant/après (`ConsequencePanel`, miroir de la table de la RPC dans
// `cashMovementFlow.ts`). Les types sont rangés en familles. Lot F3,
// décision D2 : les libellés disent « Cash to deposit » et « Safe » ; les
// valeurs d'enum (`undepo_to_petty`…) ne changent pas.
import { useState, useEffect } from 'react';
import { Dialog } from '@breakery/ui';
import { DialogContent, DialogHeader, DialogTitle, Button } from '@/components/BackofficeUi.js';
import { formatCurrency, formatDate, todayIsoDate } from '@breakery/utils';
import { useAuthStore } from '@/stores/authStore.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import {
  useRecordCashMovement,
  type AdjustableWalletCode,
  type CashMovementType,
} from '../hooks/useRecordCashMovement.js';
import { useCashWallets } from '../hooks/useCashWallets.js';
import { useMoneyAccounts } from '../hooks/useMoneyAccounts.js';
import { CASH_MOVEMENT_GROUPS, cashMovementKeys } from '../utils/cashMovementFlow.js';
import { WALLET_LABELS } from '../utils/accountRefs.js';
import { ConsequencePanel } from './ConsequencePanel.js';
import { SecondApproverField } from '@/components/SecondApproverField.js';
import { PIN_LENGTH } from '@/components/PinField.js';
import { needsSecondApprover } from '@/lib/secondApprover.js';
import { CASH_MOVEMENT_ERRORS, rpcErrorCopy } from '../utils/rpcErrorCopy.js';

// ADR-055 règle 6 : un dépôt bancaire (caisse ou coffre) au-dessus du seuil exige un second profil.
const BANK_DEPOSIT_TYPES = new Set<CashMovementType>(['bank_deposit', 'safe_bank_deposit']);

const TYPES: { value: CashMovementType; label: string; needsWallet?: boolean; requiresAdjust?: boolean }[] = [
  { value: 'undepo_to_petty',   label: 'Move Cash to deposit → Petty Cash' },
  { value: 'petty_to_undepo',   label: 'Return Petty Cash → Cash to deposit' },
  { value: 'bank_deposit',      label: 'Bank deposit' },
  { value: 'boss_withdrawal',   label: 'Boss withdrawal',                  requiresAdjust: true },
  { value: 'small_money_lend',  label: 'Small Money lends to Cash to deposit' },
  { value: 'small_money_repay', label: 'Repay Small Money' },
  { value: 'undepo_to_safe',    label: 'Move Cash to deposit → Safe' },
  { value: 'safe_to_undepo',    label: 'Return Safe → Cash to deposit' },
  { value: 'safe_to_petty',     label: 'Move Safe → Petty Cash' },
  { value: 'safe_bank_deposit', label: 'Bank deposit from Safe' },
  { value: 'adjustment_gain',   label: 'Adjustment — count overage',       needsWallet: true, requiresAdjust: true },
  { value: 'adjustment_loss',   label: 'Adjustment — count shortage',      needsWallet: true, requiresAdjust: true },
];

const ADJUST_TYPES = new Set<CashMovementType>(['adjustment_gain', 'adjustment_loss', 'boss_withdrawal']);
const DEFAULT_TYPE: CashMovementType = 'undepo_to_petty';
const ADJUSTABLE_WALLETS: readonly AdjustableWalletCode[] = ['1110', '11101', '1111', '1117'];

// `border-border-strong` : la bordure d'un CHAMP est un objet graphique, elle
// doit tenir le 3:1 de WCAG 1.4.11 — `border-border-subtle` sépare des blocs,
// il ne dessine pas une zone de saisie.
const inputCls =
  `h-touch-min w-full rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary ${FOCUS_RING}`;

export function RecordCashMovementModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const canAdjust = useAuthStore((s) => s.hasPermission('accounting.cash.adjust'));

  const [type, setType]     = useState<CashMovementType>(DEFAULT_TYPE);
  const [amount, setAmount] = useState('');
  // `todayIsoDate()` rend le jour MÉTIER en Asia/Makassar (ADR-019). Le
  // `new Date().toISOString().slice(0,10)` local qu'il remplace rendait la date
  // UTC : avant 08h WITA, un mouvement de caisse se pré-datait à la veille —
  // période potentiellement close.
  const [date, setDate]     = useState(todayIsoDate());
  const [remark, setRemark] = useState('');
  const [wallet, setWallet] = useState<AdjustableWalletCode>('1110');
  const [approverId, setApproverId]   = useState('');
  const [approverPin, setApproverPin] = useState('');
  const mut                 = useRecordCashMovement();
  const wallets             = useCashWallets();
  const accountOf           = useMoneyAccounts();

  // Reset to a permitted default if the current selection is gated and perm is lost.
  useEffect(() => {
    if (!canAdjust && ADJUST_TYPES.has(type)) {
      setType(DEFAULT_TYPE);
    }
  }, [canAdjust, type]);

  const typeOf = (value: CashMovementType) => TYPES.find((t) => t.value === value);
  const needsWallet = typeOf(type)?.needsWallet ?? false;
  const amt = Number(amount);
  const amountOk = Number.isFinite(amt) && amt > 0;
  const needsApprover = BANK_DEPOSIT_TYPES.has(type) && amountOk && needsSecondApprover(amt);
  const approverOk = !needsApprover || (approverId !== '' && approverPin.length === PIN_LENGTH);
  const valid = amountOk && (!needsWallet || remark.trim().length > 0) && approverOk;

  const keys = cashMovementKeys(type, wallet);
  const from = accountOf(keys.from);
  const to = accountOf(keys.to);
  const balanceOf = (code: string | null): number | null =>
    code === null ? null : (wallets.data?.find((w) => w.account_code === code)?.balance ?? null);

  const submit = () => {
    if (!valid) return;
    mut.mutate(
      {
        movementType: type,
        amount: amt,
        movementDate: date,
        remark: remark.trim(),
        walletCode: needsWallet ? wallet : null,
        ...(needsApprover ? { approverId, approverPin } : {}),
      },
      {
        onSuccess: () => {
          setAmount('');
          setRemark('');
          setApproverId('');
          setApproverPin('');
          onClose();
        },
        onError: () => {
          setApproverPin('');
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New cash movement</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm">
            Type
            <select
              className={inputCls}
              value={type}
              onChange={(e) => setType(e.target.value as CashMovementType)}
              data-testid="cash-movement-type"
            >
              {CASH_MOVEMENT_GROUPS.map((group) => {
                const options = group.types
                  .map(typeOf)
                  .filter((t): t is NonNullable<typeof t> => t !== undefined && (!t.requiresAdjust || canAdjust));
                if (options.length === 0) return null;
                return (
                  <optgroup key={group.label} label={group.label}>
                    {options.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </label>

          {needsWallet && (
            <label className="block text-sm">
              Wallet
              <select
                className={inputCls}
                value={wallet}
                onChange={(e) => setWallet(e.target.value as AdjustableWalletCode)}
              >
                {ADJUSTABLE_WALLETS.map((code) => (
                  <option key={code} value={code}>{WALLET_LABELS[code]}</option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-sm">
            Amount (IDR)
            <input
              className={inputCls}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-describedby="cash-movement-amount-echo"
              data-testid="cash-movement-amount"
            />
            <span id="cash-movement-amount-echo" className="mt-1 block font-data text-xs tabular-nums text-text-muted">
              {amountOk ? formatCurrency(amt) : 'Whole rupiah, above zero'}
            </span>
          </label>

          <label className="block text-sm">
            Date
            <input
              className={inputCls}
              type="date" lang="id-ID"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>

          <label className="block text-sm">
            Remark{needsWallet ? ' (reason — required)' : ''}
            <input
              className={inputCls}
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
            />
          </label>

          {amountOk && (
            <ConsequencePanel
              testId="cash-movement-consequence"
              rows={[
                { role: 'From', account: from, amount: amt, direction: 'out', balanceBefore: balanceOf(from.code) },
                { role: 'To', account: to, amount: amt, direction: 'in', balanceBefore: balanceOf(to.code) },
              ]}
              footnote={`Posts one balanced journal entry dated ${date === '' ? '—' : formatDate(date)}. It cannot be edited afterwards: a mistake is corrected with a new movement.`}
            />
          )}

          {needsApprover && (
            <SecondApproverField
              permission="accounting.cash.write"
              approverId={approverId}
              onApproverIdChange={setApproverId}
              pin={approverPin}
              onPinChange={setApproverPin}
            />
          )}

          {mut.isError && (
            <p role="alert" className="text-sm text-danger-as-text">{rpcErrorCopy(mut.error.message, CASH_MOVEMENT_ERRORS)}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            {/* `secondary size="sm"` (36 px) et non `ghost` par défaut (56 px) :
              * les modales du back-office déjà corrigées alignent leur paire sur
              * ce cran, et un « Cancel » plus HAUT que l'action terminale
              * inversait la hiérarchie de la paire. */}
            <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
            <Button variant="ink" size="sm" onClick={submit} disabled={!valid || mut.isPending}>
              {mut.isPending ? 'Saving…' : 'Record'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
