// apps/backoffice/src/pages/customers/customer-detail/PayrollDeductionTab.tsx
//
// ADR-066 — onglet « Payroll deduction » de la fiche client. Les ventes
// différées d'un membre du personnel se règlent le jour de la paie par une
// retenue : le serveur passe DR charge de salaire / CR créance clients et
// marque les commandes payées, sans encaissement. Le serveur décide de tout
// (permission, PIN, second profil, période, date) ; l'écran choisit les
// commandes, la date, le salarié, et traduit les refus.

import { useEffect, useId, useMemo, useState, type JSX } from 'react';
import { Input } from '@breakery/ui';
import { formatDate, todayIsoDate } from '@breakery/utils';
import { Button, Card } from '@/components/BackofficeUi.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { PinField, PIN_LENGTH } from '@/components/PinField.js';
import { SecondApproverField } from '@/components/SecondApproverField.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { JournalEntryLink } from '@/features/accounting/components/JournalEntryLink.js';
import { SECOND_APPROVER_ERRORS, needsSecondApprover } from '@/lib/secondApprover.js';
import {
  usePayrollDeductionContext, useSettleByPayroll, type SettleByPayrollResult,
} from '@/features/customers/hooks/usePayrollDeduction.js';
import { rp, StatusPill } from './shared.js';

export const PAYROLL_ERRORS: Readonly<Record<string, string>> = {
  permission_denied:          'You are not allowed to record payroll deductions.',
  pin_required:               'Enter your 6-digit PIN.',
  invalid_pin:                'Invalid PIN.',
  employee_not_found:         'Pick an active employee.',
  customer_not_found:         'This customer no longer exists.',
  invalid_payroll_deduction:  'Check the selected orders, the payroll date (not in the future) and the note.',
  entry_date_before_sale:     'The payroll date cannot be earlier than the selected orders.',
  outstanding_order_changed:  'One of the selected orders changed or was already settled. Refresh and try again.',
  idempotency_conflict:       'This deduction was already sent with other details. Reload the page and try again.',
  ...SECOND_APPROVER_ERRORS,
};

export function payrollErrorMessage(message: string): string {
  const known = PAYROLL_ERRORS[message];
  if (known !== undefined) return known;
  if (message.includes('period')) return 'The accounting period of the payroll date is closed. Pick another date.';
  return message;
}

const LABEL = 'font-data text-xs font-semibold uppercase tracking-widest text-text-secondary';
const SELECT = `h-touch-min w-full rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary ${FOCUS_RING}`;

export function PayrollDeductionTab({ customerId }: { customerId: string }): JSX.Element {
  const reactId = useId();
  const ctx = usePayrollDeductionContext(customerId, true);
  const settle = useSettleByPayroll(customerId);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [employeeId, setEmployeeId] = useState('');
  const [entryDate, setEntryDate] = useState(todayIsoDate());
  const [note, setNote] = useState('Payroll deduction');
  const [pin, setPin] = useState('');
  const [approverId, setApproverId] = useState('');
  const [approverPin, setApproverPin] = useState('');
  const [done, setDone] = useState<SettleByPayrollResult | null>(null);

  const orders = useMemo(() => ctx.data?.open_orders ?? [], [ctx.data]);
  // Une commande disparue de la liste (réglée ailleurs) sort de la sélection.
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(orders.map((o) => o.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [orders]);

  const total = orders.filter((o) => selected.has(o.id)).reduce((s, o) => s + o.due, 0);
  const needsApprover = needsSecondApprover(total);
  const valid = selected.size > 0 && employeeId !== '' && entryDate !== '' && note.trim().length >= 3
    && pin.length === PIN_LENGTH && (!needsApprover || (approverId !== '' && approverPin.length === PIN_LENGTH));

  if (ctx.isLoading) return <Card variant="default" padding="lg"><p className="text-sm text-text-muted">Loading…</p></Card>;
  if (ctx.isError) {
    return (
      <QueryErrorBanner detail={ctx.error.message} onRetry={() => { void ctx.refetch(); }} data-testid="payroll-context-error">
        Unpaid orders could not be loaded — this does not mean the customer owes nothing.
      </QueryErrorBanner>
    );
  }

  const toggle = (id: string): void => {
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const allSelected = orders.length > 0 && selected.size === orders.length;

  function submit(): void {
    if (!valid || settle.isPending) return;
    setDone(null);
    settle.mutate(
      { employeeId, orderIds: [...selected], entryDate, note: note.trim(), managerPin: pin,
        ...(needsApprover ? { approverId, approverPin } : {}) },
      {
        onSuccess: (r) => { setDone(r); setSelected(new Set()); setPin(''); setApproverId(''); setApproverPin(''); },
        onError: () => { setPin(''); setApproverPin(''); },
      },
    );
  }

  return (
    <div className="space-y-3">
      {done && (
        <div role="status" className="rounded-md border border-success bg-success-soft p-3 text-sm text-text-primary" data-testid="payroll-done">
          {rp(done.total)} deducted from pay for {done.orders_count} orders. Journal entry{' '}
          <JournalEntryLink entryNumber={done.entry_number} entryId={done.journal_entry_id} />.
        </div>
      )}

      <Card variant="default" padding="none" className="overflow-x-auto">
        {orders.length === 0 ? (
          <p className="p-4 text-sm text-text-muted">No unpaid order for this customer.</p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Unpaid orders that can be deducted from pay</caption>
            <thead className="border-b border-border-subtle bg-surface-inert font-data text-xs font-semibold uppercase tracking-widest text-text-muted">
              <tr>
                <th scope="col" className="px-4 py-2.5 text-left">
                  <input type="checkbox" className={`h-4 w-4 ${FOCUS_RING}`} aria-label="Select all unpaid orders" checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(orders.map((o) => o.id)))} />
                </th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">Order</th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">Date</th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">Status</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Due</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-t border-border-subtle">
                  <td className="px-4 py-2.5">
                    <input type="checkbox" className={`h-4 w-4 ${FOCUS_RING}`} aria-label={`Deduct ${o.order_number}`} checked={selected.has(o.id)} onChange={() => toggle(o.id)} />
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">{o.order_number}</td>
                  <td className="px-4 py-2.5 text-text-secondary">{formatDate(o.outstanding_at)}</td>
                  <td className="px-4 py-2.5"><StatusPill status={o.status} /></td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{rp(o.due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {orders.length > 0 && (
        <Card variant="default" padding="lg">
          <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="grid gap-4 md:grid-cols-2">
            {settle.error && (
              <div role="alert" className="rounded-md border border-red bg-red-soft p-2 text-xs text-red-as-text md:col-span-2">
                {payrollErrorMessage(settle.error.message)}
              </div>
            )}
            <div className="space-y-1">
              <label htmlFor={`${reactId}-employee`} className={LABEL}>Employee</label>
              <select id={`${reactId}-employee`} className={SELECT} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                <option value="">Choose the employee</option>
                {(ctx.data?.employees ?? []).map((e) => (
                  <option key={e.id} value={e.id}>{e.full_name}{e.employee_code ? ` (${e.employee_code})` : ''}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${reactId}-date`} className={LABEL}>Payroll date</label>
              <Input id={`${reactId}-date`} type="date" max={todayIsoDate()} value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${reactId}-note`} className={LABEL}>Note</label>
              <Input id={`${reactId}-note`} type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${reactId}-pin`} className={LABEL}>Your PIN</label>
              <PinField id={`${reactId}-pin`} value={pin} onValueChange={setPin} />
            </div>
            {needsApprover && (
              <div className="md:col-span-2">
                <SecondApproverField permission="accounting.je.create_manual" approverId={approverId}
                  onApproverIdChange={setApproverId} pin={approverPin} onPinChange={setApproverPin} />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
              <p className="text-sm text-text-secondary">
                {selected.size} selected · <span className="font-data tabular-nums text-text-primary">{rp(total)}</span> will be
                deducted from pay and booked to salary expense. No cash is received.
              </p>
              <Button type="submit" variant="ink" disabled={!valid || settle.isPending}>
                {settle.isPending ? 'Recording…' : 'Deduct from pay'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {(ctx.data?.deductions.length ?? 0) > 0 && (
        <Card variant="default" padding="none" className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="px-4 pt-3 text-left font-data text-xs font-semibold uppercase tracking-widest text-text-muted">Payroll deductions</caption>
            <thead className="border-b border-border-subtle font-data text-xs font-semibold uppercase tracking-widest text-text-muted">
              <tr>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">Payroll date</th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">Employee</th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">Orders</th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">Journal entry</th>
                <th scope="col" className="px-4 py-2.5 text-left font-medium">By</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {ctx.data!.deductions.map((d) => (
                <tr key={d.id} className="border-t border-border-subtle">
                  <td className="px-4 py-2.5 text-text-secondary">{formatDate(d.entry_date)}</td>
                  <td className="px-4 py-2.5">{d.employee_name}</td>
                  <td className="px-4 py-2.5 text-text-secondary" title={d.order_numbers.join(', ')}>{d.order_numbers.length}</td>
                  <td className="px-4 py-2.5"><JournalEntryLink entryNumber={d.entry_number} entryId={d.journal_entry_id} /></td>
                  <td className="px-4 py-2.5 text-text-secondary">{d.created_by_name}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{rp(d.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
