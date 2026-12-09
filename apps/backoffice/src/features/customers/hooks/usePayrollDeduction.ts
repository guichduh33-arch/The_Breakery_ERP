// apps/backoffice/src/features/customers/hooks/usePayrollDeduction.ts
//
// ADR-066 — règlement des ventes différées d'un client par retenue sur salaire.
// Lecture : famille `get_payroll_deduction_context` (impayés du client, salariés
// actifs, retenues déjà passées). Écriture : famille
// `settle_outstanding_by_payroll` (PIN, second profil au-dessus du seuil de
// l'ADR-055 règle 6, idempotence par clé stable jusqu'au succès).

import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase.js';

export interface PayrollOpenOrder {
  id:             string;
  order_number:   string;
  outstanding_at: string;
  status:         string;
  total:          number;
  paid:           number;
  due:            number;
}

export interface PayrollEmployee {
  id:            string;
  full_name:     string;
  employee_code: string;
}

export interface PayrollDeductionRow {
  id:               string;
  entry_date:       string;
  total:            number;
  note:             string;
  created_at:       string;
  employee_name:    string;
  created_by_name:  string;
  journal_entry_id: string;
  entry_number:     string;
  order_numbers:    string[];
}

export interface PayrollDeductionContext {
  open_orders: PayrollOpenOrder[];
  employees:   PayrollEmployee[];
  deductions:  PayrollDeductionRow[];
}

export interface SettleByPayrollInput {
  employeeId:   string;
  orderIds:     string[];
  entryDate:    string;
  note:         string;
  managerPin:   string;
  approverId?:  string | undefined;
  approverPin?: string | undefined;
}

export interface SettleByPayrollResult {
  deduction_id:     string;
  journal_entry_id: string;
  entry_number:     string;
  total:            number;
  orders_count:     number;
}

export const PAYROLL_DEDUCTION_KEY = (customerId: string) => ['payroll-deduction', customerId] as const;

function toNumber(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Texte d'un champ : une chaîne, un nombre ou rien — jamais un objet stringifié. */
function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function asArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
}

/** Valide la réponse du serveur à la frontière : un champ absent ne devient pas un montant. */
export function parsePayrollContext(data: unknown): PayrollDeductionContext {
  const root = (data !== null && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return {
    open_orders: asArray(root.open_orders).map((o) => ({
      id: str(o.id), order_number: str(o.order_number), outstanding_at: str(o.outstanding_at),
      status: str(o.status), total: toNumber(o.total), paid: toNumber(o.paid), due: toNumber(o.due),
    })),
    employees: asArray(root.employees).map((e) => ({
      id: str(e.id), full_name: str(e.full_name), employee_code: str(e.employee_code),
    })),
    deductions: asArray(root.deductions).map((d) => ({
      id: str(d.id), entry_date: str(d.entry_date), total: toNumber(d.total), note: str(d.note),
      created_at: str(d.created_at), employee_name: str(d.employee_name),
      created_by_name: str(d.created_by_name), journal_entry_id: str(d.journal_entry_id),
      entry_number: str(d.entry_number),
      order_numbers: Array.isArray(d.order_numbers) ? d.order_numbers.map(str) : [],
    })),
  };
}

export function usePayrollDeductionContext(customerId: string | null, enabled: boolean) {
  return useQuery<PayrollDeductionContext, Error>({
    queryKey: PAYROLL_DEDUCTION_KEY(customerId ?? ''),
    enabled: enabled && customerId !== null && customerId !== '',
    staleTime: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_payroll_deduction_context_v1', {
        p_customer_id: customerId ?? '',
      });
      if (error !== null) throw new Error(error.message);
      return parsePayrollContext(data);
    },
  });
}

export function useSettleByPayroll(customerId: string) {
  const qc = useQueryClient();
  // Une clé par intention : stable tant que le règlement n'a pas réussi, pour
  // qu'une réponse perdue se rejoue sans seconde écriture.
  const keyRef = useRef<string>(crypto.randomUUID());

  return useMutation<SettleByPayrollResult, Error, SettleByPayrollInput>({
    mutationFn: async ({ employeeId, orderIds, entryDate, note, managerPin, approverId, approverPin }) => {
      const { data, error } = await supabase.rpc('settle_outstanding_by_payroll_v1', {
        p_customer_id:     customerId,
        p_employee_id:     employeeId,
        p_order_ids:       orderIds,
        p_entry_date:      entryDate,
        p_note:            note,
        p_manager_pin:     managerPin,
        p_idempotency_key: keyRef.current,
        ...(approverId !== undefined && approverPin !== undefined
          ? { p_approver_id: approverId, p_approver_pin: approverPin }
          : {}),
      });
      // Un refus de PIN est rendu (pas levé) pour que le serveur commite le compteur.
      if (data && typeof data === 'object' && !Array.isArray(data) && data.ok === false) {
        throw new Error(typeof data.error === 'string' ? data.error : 'invalid_pin');
      }
      if (error) throw new Error(error.message);
      return data as unknown as SettleByPayrollResult;
    },
    onSuccess: () => {
      keyRef.current = crypto.randomUUID();
      void qc.invalidateQueries({ queryKey: PAYROLL_DEDUCTION_KEY(customerId) });
      void qc.invalidateQueries({ queryKey: ['customer-detail', customerId] });
    },
  });
}
