// apps/backoffice/src/features/controls/hooks/useConforming.ts
//
// ADR-061 — liste des éléments conformes et validation élément par élément.
// Chaque validation passe par la fonction déjà en service et par son appelant
// existant quand il est réutilisable :
//   · rapprochement : `sendBankManage` (même contrôle de session et de réponse
//     que l'écran de rapprochement) ;
//   · dépense : `useApproveExpense` (PIN en argument, refus `invalid_pin`) ;
//   · perte : `approve_stock_declaration_v5`, appelée comme dans le panneau des
//     déclarations, dont la mutation est en ligne et non exportée.

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';
import { captureFinancialSession } from '@/lib/useFinancialAttempt.js';
import { sendBankManage } from '@/features/accounting/bank-reconciliation/api.js';
import { useApproveExpense } from '@/features/expenses/hooks/useExpenseActions.js';
import { invalidateStockQueries } from '@/features/inventory/invalidateStockQueries.js';
import {
  parseConformingPayload,
  type ConformingBank,
  type ConformingExpense,
  type ConformingKind,
  type ConformingResult,
  type ConformingWaste,
} from '../conformingContract.js';

export const CONFORMING_KEY = ['owner-controls-conforming'] as const;

export function useConforming() {
  return useQuery<ConformingResult>({
    queryKey: CONFORMING_KEY,
    // Calcul en direct, relu à chaque ouverture.
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('controls_conforming_v1');
      if (error !== null) throw error;
      return parseConformingPayload(data);
    },
  });
}

/** Les trois validations unitaires, et le rafraîchissement des files touchées. */
export function useConformingApprovers() {
  const qc = useQueryClient();
  const approveExpense = useApproveExpense();
  const { mutateAsync: approveExpenseAsync } = approveExpense;

  const approveBank = useCallback(async (item: ConformingBank, idempotencyKey: string): Promise<void> => {
    const session = captureFinancialSession();
    await sendBankManage(
      { kind: 'match', reconciliationId: item.reconciliationId, bankIds: item.bankLineIds, glIds: item.glLineIds },
      idempotencyKey,
      session.current,
    );
  }, []);

  const approveWaste = useCallback(async (item: ConformingWaste): Promise<void> => {
    const { error } = await supabase.rpc('approve_stock_declaration_v5', { p_declaration_id: item.declarationId });
    if (error !== null) throw error;
  }, []);

  const approveExpenseItem = useCallback(async (item: ConformingExpense, pin: string): Promise<void> => {
    await approveExpenseAsync({ id: item.expenseId, manager_pin: pin });
  }, [approveExpenseAsync]);

  /** Après un lot : la liste conforme, puis la file d'origine du groupe. */
  const refresh = useCallback(async (kind: ConformingKind): Promise<void> => {
    const work: Promise<unknown>[] = [qc.invalidateQueries({ queryKey: CONFORMING_KEY })];
    if (kind === 'bank') work.push(qc.invalidateQueries({ queryKey: ['bank-reconciliation'] }));
    if (kind === 'waste') {
      work.push(qc.invalidateQueries({ queryKey: ['display-day-review'] }), invalidateStockQueries(qc));
    }
    // Les dépenses : `useApproveExpense` invalide déjà sa liste et chaque fiche.
    await Promise.all(work);
  }, [qc]);

  return { approveBank, approveWaste, approveExpense: approveExpenseItem, refresh };
}
