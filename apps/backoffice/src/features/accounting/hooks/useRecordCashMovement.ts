// apps/backoffice/src/features/accounting/hooks/useRecordCashMovement.ts
// Cash Wallets module — appelle la famille `record_cash_wallet_movement` (coffre 11101 ;
// ADR-055 règle 6 : dépôt bancaire au-dessus de 1 000 000 IDR, second profil).
// Idempotency key is a useRef UUID, reset on successful mutation so each
// new form submit gets a fresh key while retries within the same attempt reuse it.
import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { CASH_WALLETS_KEY } from './useCashWallets.js';
import { CASH_WALLET_LEDGER_KEY } from './useCashWalletLedger.js';

export type CashMovementType =
  | 'undepo_to_petty'
  | 'petty_to_undepo'
  | 'bank_deposit'
  | 'boss_withdrawal'
  | 'small_money_lend'
  | 'small_money_repay'
  | 'undepo_to_safe'
  | 'safe_to_undepo'
  | 'safe_to_petty'
  | 'safe_bank_deposit'
  | 'adjustment_gain'
  | 'adjustment_loss';

/** Coffres comptables qu'un ajustement de comptage peut viser. */
export type AdjustableWalletCode = '1110' | '11101' | '1111' | '1117';

export interface RecordCashMovementInput {
  movementType:  CashMovementType;
  amount:        number;
  movementDate:  string;                          // ISO date YYYY-MM-DD
  remark:        string;
  walletCode?:   AdjustableWalletCode | null;     // required for adjustments
  /** Second profil (ADR-055 règle 6) : dépôt bancaire au-dessus du seuil. */
  approverId?:   string | undefined;
  approverPin?:  string | undefined;
}

export function useRecordCashMovement() {
  const qc = useQueryClient();
  const idemKey = useRef<string>(crypto.randomUUID());

  return useMutation({
    mutationFn: async (input: RecordCashMovementInput) => {
      const { data, error } = await supabase.rpc('record_cash_wallet_movement_v4', {
        p_movement_type:   input.movementType,
        p_amount:          input.amount,
        p_movement_date:   input.movementDate,
        p_remark:          input.remark,
        p_idempotency_key: idemKey.current,
        ...(input.walletCode != null ? { p_wallet_code: input.walletCode } : {}),
        ...(input.approverId !== undefined && input.approverPin !== undefined
          ? { p_approver_id: input.approverId, p_approver_pin: input.approverPin }
          : {}),
      });
      // Un refus retourné (PIN du second profil) permet au serveur de commiter le compteur PIN.
      if (data && typeof data === 'object' && !Array.isArray(data) && data.ok === false) {
        throw new Error(typeof data.error === 'string' ? data.error : 'invalid_approver_pin');
      }
      if (error !== null) throw new Error(error.message);
      const je = data && typeof data === 'object' && !Array.isArray(data) ? data.je_id : null;
      return typeof je === 'string' ? je : null; // journal_entry_id (UUID)
    },
    onSuccess: () => {
      idemKey.current = crypto.randomUUID(); // fresh key for the next distinct movement
      void qc.invalidateQueries({ queryKey: CASH_WALLETS_KEY });
      void qc.invalidateQueries({ queryKey: CASH_WALLET_LEDGER_KEY });
    },
  });
}
