// apps/pos/src/features/shift/hooks/useCloseShift.ts
// Session 13 / Phase 3.C — React Query mutation wrapper around close_shift_v1.
// Session 29 / Wave 1.B — bumped to close_shift_v2 (adds z_report draft creation).
// Session 29 / Wave 6.D — after successful close_shift_v2, chain EF generate-zreport-pdf
// (non-blocking: PDF generation failure does NOT roll back the shift close; user can
// retry from the Z-Reports page in BO).
// S60 (12 D1.4) — bumped to close_shift_v3: the variance note is now enforced
// server-side (ERRCODE P0001 variance_note_required) when |variance| exceeds
// business_config.shift_variance_threshold_abs/pct and no note was provided;
// mapped to a friendly toast here instead of the raw RPC error message.
// S66 (12 D2.1) — bumped to close_shift_v4: above the (higher) PIN thresholds
// (business_config.shift_variance_pin_threshold_abs/pct), the close requires a
// designated approver (approver_id) + their 6-digit PIN, validated server-side
// via _verify_pin_with_lockout. New error codes mapped below.
// S67 (12 D2.2/D2.3) — bumped to close_shift_v5: three-way count (qris/card) + opt-in denomination grid; new error codes mapped below.
// ADR-009 déc. 4 — bumped to close_shift_v9: sales aggregates read status IN (paid, completed).
// ADR-058 (spécification 058x, section 8) — close_shift_v16 : le dernier shift
// ouvert ne se ferme pas sans comptage de vitrine complet du jour métier
// (interrupteur allumé) ; refus `display_count_required`, traduit ici.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useShiftStore } from '@/stores/shiftStore';
import { useAuthStore } from '@/stores/authStore';
import { rememberClosedShift, printClosedShift } from '../shiftClosePrinting';
import { toast } from 'sonner';

/** ADR-058 — refus de clôture faute de comptage de vitrine complet. */
export class DisplayCountRequiredError extends Error {
  constructor() {
    super('The end-of-day display count is missing or still needs its missing-piece remarks. Complete it before closing the last shift.');
    this.name = 'DisplayCountRequiredError';
  }
}

export interface CloseShiftInput {
  session_id:    string;
  counted_cash:  number;
  notes?:        string;
  idempotency_key?: string;
  /** S66 — required by the server when |variance| exceeds the PIN threshold. */
  approver_id?:  string;
  manager_pin?:  string;
  /** S67 — three-way count. Omit a volet when its method is disabled. */
  counted_qris?:  number;
  counted_card?:  number;
  /** S67 — closing-cash denomination grid {"100000": 3, ...}; required by the
   *  server when business_config.shift_denomination_count_enabled. */
  denominations?: Record<string, number>;
}

export interface CloseShiftResult {
  session_id:       string;
  status:           'closed';
  opening_cash:     number;
  cash_sales:       number;
  cash_in_total:    number;
  cash_out_total:   number;
  counted_cash:     number;
  expected_cash:    number;
  variance:         number;
  journal_entry_id: string | null;
  zreport_id:       string | null;
  variance_approved_by: string | null;
  idempotent_replay: boolean;
  counted_qris:  number | null;
  expected_qris: number | null;
  variance_qris: number | null;
  counted_card:  number | null;
  expected_card: number | null;
  variance_card: number | null;
}

export function useCloseShift() {
  const qc = useQueryClient();
  const clearShift = useShiftStore((s) => s.clear);

  return useMutation({
    mutationFn: async (input: CloseShiftInput): Promise<CloseShiftResult> => {
      const owner = useAuthStore.getState().user?.id;
      const token = useAuthStore.getState().sessionToken;
      const sameOperator = () => useAuthStore.getState().user?.id === owner
        && useAuthStore.getState().sessionToken === token;
      const args: {
        p_session_id:      string;
        p_counted_cash:    number;
        p_notes?:          string;
        p_idempotency_key?: string;
        p_approver_id?:    string;
        p_manager_pin?:    string;
        p_counted_qris?:   number;
        p_counted_card?:   number;
        p_denominations?:  Record<string, number>;
      } = {
        p_session_id:   input.session_id,
        p_counted_cash: input.counted_cash,
      };
      if (input.notes !== undefined)            args.p_notes = input.notes;
      if (input.idempotency_key !== undefined)  args.p_idempotency_key = input.idempotency_key;
      if (input.approver_id !== undefined)      args.p_approver_id = input.approver_id;
      if (input.manager_pin !== undefined)      args.p_manager_pin = input.manager_pin;
      if (input.counted_qris !== undefined)     args.p_counted_qris = input.counted_qris;
      if (input.counted_card !== undefined)     args.p_counted_card = input.counted_card;
      if (input.denominations !== undefined)    args.p_denominations = input.denominations;
      const { data, error } = await supabase.rpc('close_shift_v16', args);
      // Un refus retourné permet au serveur de commiter le compteur PIN.
      if (data && typeof data === 'object' && !Array.isArray(data) && data.ok === false) {
        throw new Error('Invalid manager PIN');
      }
      if (error) {
        // ADR-058 — dernier shift sans comptage de vitrine complet (P0001, hint).
        if (error.message.includes('display_count_required')) throw new DisplayCountRequiredError();
        // close_shift_v15 : une commande ouverte et impayée bloque la clôture.
        // Le DETAIL porte les numéros : le caissier sait lesquelles traiter.
        if (error.message.includes('unpaid_orders_open')) {
          const orders = typeof error.details === 'string' && error.details !== '' ? `: ${error.details}` : '';
          throw new Error(`Unpaid orders are still open${orders}. Pay them, put them on a tab, hold or void them before closing the shift.`);
        }
        // S60 (12 D1.4): the above-threshold variance note is enforced
        // server-side (ERRCODE P0001 variance_note_required). The UI
        // already blocks this locally (CloseShiftModal.noteRequired), but a
        // direct RPC call (or a client/server threshold drift) still hits it —
        // map it to the same friendly copy the caller's catch block toasts.
        if (error.message.includes('variance_note_required')) {
          throw new Error('A note is required: the variance is above the configured threshold');
        }
        // S66 (12 D2.1): manager-PIN gate on large variances (close_shift_v4).
        if (error.message.includes('pin_approval_required')) {
          throw new Error('Manager approval is required: the variance is above the manager-approval threshold');
        }
        if (error.message.includes('approver_not_authorized')) {
          throw new Error('The selected approver is not allowed to approve shift variances');
        }
        if (error.message.includes('invalid_pin')) {
          throw new Error('Invalid manager PIN');
        }
        if (error.message.includes('account_locked')) {
          throw new Error('Manager account locked after repeated failed PINs — try again in 15 minutes');
        }
        // S67 (12 D2.2/D2.3): three-way count + denomination grid (close_shift_v5).
        if (error.message.includes('denominations_required')) {
          throw new Error('Denomination count is required: count the drawer by denomination');
        }
        if (error.message.includes('denomination_total_mismatch')) {
          throw new Error('The denomination grid total does not match the counted cash');
        }
        if (error.message.includes('invalid_denomination')) {
          throw new Error('Invalid denomination grid — unknown note/coin or bad quantity');
        }
        if (error.message.includes('counted_method_invalid')) {
          throw new Error('Counted amounts must be zero or positive');
        }
        // S3-01 : la session d'un autre caissier exige pos.session.close_other.
        if (error.message === 'forbidden') {
          throw new Error('You are not allowed to close this shift');
        }
        throw new Error(error.message);
      }
      const result = data as unknown as CloseShiftResult;
      try {
        if (owner) rememberClosedShift(input.session_id, owner);
        if (sameOperator()) {
          const printed = await printClosedShift(input.session_id, qc);
          if (!printed.success) toast.warning('Shift closed. Report print unconfirmed — check Printing before reprinting.');
        }
      } catch {
        if (sameOperator()) toast.warning('Shift closed. Report printing failed — use Print last closing report to retry.');
      }

      // S29 Wave 6.D — fire-and-forget PDF generation. We await it but DO NOT throw
      // on failure; the draft z_reports row already exists in DB, the manager can
      // retry generation from BO Z-Reports page.
      if (result.zreport_id && sameOperator()) {
        try {
          await supabase.functions.invoke('generate-zreport-pdf', {
            body:    { zreport_id: result.zreport_id },
            headers: { 'x-idempotency-key': crypto.randomUUID() },
          });
        } catch (pdfErr) {
          console.warn('[close-shift] z-report PDF generation failed; retry from BO', pdfErr);
        }
      }

      return result;
    },
    onSuccess: (_result, input) => {
      if (useShiftStore.getState().current?.id === input.session_id) clearShift();
      void qc.invalidateQueries({ queryKey: ['pos_sessions'] });
    },
  });
}
