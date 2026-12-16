// apps/backoffice/src/features/btob/components/RecordB2bPaymentModal.tsx
//
// Session 24 / Phase 2.A.4 — record a B2B payment received.
//
// Single-screen Dialog form ; mirrors the ReceiveModal pattern.

import { useEffect, useId, useMemo, useState, type FormEvent, type JSX } from 'react';
import { Dialog, DialogDescription, Input, Select } from '@breakery/ui';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { formatCurrency } from '@breakery/utils';
import {
  useRecordB2bPayment,
  RecordB2bPaymentError,
  type B2bPaymentMethod,
  type RecordB2bPaymentResult,
} from '../hooks/useRecordB2bPayment.js';
import { useB2bCustomers } from '../hooks/useB2bCustomers.js';
import { useB2bInvoices, type B2bInvoiceRow } from '../hooks/useB2bInvoices.js';
import { B2B_SETTLEMENT_BADGE, B2B_SETTLEMENT_TONE } from '../paymentStatusMeta.js';
import { B2B_PAYMENT_METHODS, B2B_PAYMENT_METHOD_LABEL, b2bPaymentMethodNeedsReference } from '../b2bPaymentMethods.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { useAuthStore } from '@/stores/authStore.js';
import { useFinancialAttempt, usePendingPaymentTargets } from '@/lib/useFinancialAttempt.js';
import { PENDING_MESSAGE } from '@/lib/pendingFinancialAttempts.js';

export interface RecordB2bPaymentModalProps {
  open:    boolean;
  /** Pre-select a customer (e.g. from an Outstanding row). */
  initialCustomerId?: string | undefined;
  /** Pre-select invoices for targeted allocation (array order = allocation order). */
  initialInvoiceIds?: string[] | undefined;
  onClose: () => void;
}


export function RecordB2bPaymentModal({ open, initialCustomerId, initialInvoiceIds, onClose }: RecordB2bPaymentModalProps): JSX.Element {
  const recordMut = useRecordB2bPayment();
  const customers = useB2bCustomers();

  const reactId      = useId();
  const customerId_  = `${reactId}-customer`;
  const amountId     = `${reactId}-amount`;
  const methodId     = `${reactId}-method`;
  const refId        = `${reactId}-ref`;
  const dateId       = `${reactId}-date`;
  const notesId      = `${reactId}-notes`;

  const [customerId, setCustomerId]       = useState<string>(initialCustomerId ?? '');
  const [amount,     setAmount]           = useState<string>('');
  const [method,     setMethod]           = useState<B2bPaymentMethod>('cash');
  const [reference,  setReference]        = useState<string>('');
  const [paidAt,     setPaidAt]           = useState<string>('');
  const [notes,      setNotes]            = useState<string>('');
  const [formError, setFormError]         = useState<string | null>(null);
  const [selectedIds, setSelectedIds]     = useState<string[]>([]);
  const [result, setResult]               = useState<RecordB2bPaymentResult | null>(null);
  const attempt = useFinancialAttempt('payment', customerId, open);
  const pendingTargets = usePendingPaymentTargets();
  const snapshot = attempt.pending?.payload;
  const frozen = Boolean(snapshot) || attempt.busy;
  const effectiveIds = snapshot ? snapshot.invoiceIds ?? [] : selectedIds;
  const sessionToken = useAuthStore((s) => s.sessionToken);

  useEffect(() => {
    if (open) {
      setCustomerId(initialCustomerId ?? '');
      setAmount('');
      setMethod('cash');
      setReference('');
      setPaidAt('');
      setNotes('');
      setFormError(null);
      setSelectedIds(initialInvoiceIds ?? []);
      setResult(null);
    }
  }, [open, initialCustomerId, initialInvoiceIds, sessionToken]);

  const invoices = useB2bInvoices(customerId, true, open && customerId !== '');

  useEffect(() => {
    if (!open || snapshot || selectedIds.length === 0 || amount !== '' || !invoices.data) return;
    const sum = invoices.data
      .filter((r) => selectedIds.includes(r.invoice_id))
      .reduce((acc, r) => acc + Number(r.outstanding), 0);
    if (sum > 0) setAmount(String(sum));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, invoices.data, selectedIds]);

  const selectedCustomer = useMemo(
    () => customers.data?.find((c) => c.id === customerId) ?? null,
    [customers.data, customerId],
  );

  const numericAmount = snapshot?.amount ?? Number.parseFloat(amount);
  const amountValid   = Number.isFinite(numericAmount) && numericAmount > 0;
  const overpaying    = !snapshot && selectedCustomer !== null
                        && amountValid
                        && numericAmount > Number(selectedCustomer.b2b_current_balance ?? 0);

  // La date de paiement est obligatoire : sans elle, la RPC retombait sur now()
  // en silence et la facture prenait le jour de saisie comme jour d'encaissement.
  // Une tentative en attente rejoue sa charge figée telle quelle.
  const paidAtValid   = Boolean(snapshot) || paidAt.trim() !== '';
  // record_b2b_payment_v8 : un règlement non espèces se prouve par sa référence.
  const referenceRequired = b2bPaymentMethodNeedsReference(method);
  const referenceValid = Boolean(snapshot) || !referenceRequired || reference.trim() !== '';
  const canSubmit = attempt.allowed && customerId !== '' && amountValid && paidAtValid && referenceValid && !overpaying && !attempt.busy && !attempt.storageError;

  function handleClose(): void {
    setFormError(null);
    onClose();
  }

  function toggleInvoice(inv: B2bInvoiceRow): void {
    setSelectedIds((prev) => {
      const next = prev.includes(inv.invoice_id)
        ? prev.filter((id) => id !== inv.invoice_id)
        : [...prev, inv.invoice_id];
      const sum = (invoices.data ?? [])
        .filter((r) => next.includes(r.invoice_id))
        .reduce((acc, r) => acc + Number(r.outstanding), 0);
      if (next.length > 0) setAmount(String(sum));
      else setAmount('');
      return next;
    });
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!canSubmit) return;
    setFormError(null);

    const outcome = await attempt.submit(snapshot ?? {
        customerId,
        amount: numericAmount,
        method,
        ...(reference.trim() !== '' ? { reference: reference.trim() } : {}),
        ...(paidAt.trim()    !== '' ? { paidAt }                       : {}),
        ...(notes.trim()     !== '' ? { notes: notes.trim() }          : {}),
        ...(selectedIds.length > 0 ? { invoiceIds: selectedIds } : {}),
      }, (payload, key, current) => recordMut.mutateAsync({ ...payload, idempotencyKey: key, sessionGuard: current }));
    if (!outcome.current) return;
    if ('result' in outcome) {
      setResult(outcome.result);
    } else {
      const err = outcome.error;
      if (snapshot) {
        setFormError(`${err instanceof Error ? err.message : 'Request failed.'} The original result remains unconfirmed. Keep the saved details and check this pending attempt.`);
        return;
      }
      if (err instanceof RecordB2bPaymentError) {
        switch (err.code) {
          case 'overpayment_not_allowed':
            setFormError('Amount exceeds the customer outstanding balance. Adjust and retry.');
            break;
          case 'payment_not_fully_allocated':
            setFormError("The amount exceeds what the customer's open invoices can absorb. Reduce it or select more invoices — unallocated payments are refused.");
            break;
          case 'customer_not_b2b':
            setFormError('Selected customer is not a B2B account.');
            break;
          case 'permission_denied':
            setFormError('You do not have permission to record B2B payments (needs b2b.payment.record).');
            break;
          case 'fiscal_period_closed':
            setFormError('The current fiscal period is closed.');
            break;
          case 'reference_required':
            setFormError('Enter the payment reference (bank or terminal reference) for this payment method.');
            break;
          case 'paid_at_required':
            setFormError('Enter the date the customer paid.');
            break;
          case 'paid_at_in_future':
            setFormError('The payment date cannot be in the future.');
            break;
          case 'backdate_confirmation_required':
            setFormError('The payment date is more than 30 days ago. Backdated payments need an explicit confirmation.');
            break;
          case 'proof_invalid':
          case 'proof_not_found':
          case 'proof_already_used':
            setFormError('The payment proof is invalid or already used. Upload a new proof.');
            break;
          case 'idempotency_key_reused':
            setFormError('This attempt was already used for a different payment. Close this form and start again.');
            break;
          default:
            setFormError(err.message);
        }
      } else {
        setFormError(err instanceof Error ? err.message : 'Something went wrong. Please retry.');
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Record B2B Payment</DialogTitle>
        <DialogDescription className="sr-only">
          Record a payment received from a B2B customer. Decreases the customer's outstanding balance.
        </DialogDescription>

        {result !== null ? (
          <div className="space-y-3" data-testid="rp-success">
            <div className="rounded-md border border-border-subtle bg-bg-overlay p-3 text-sm">
              Payment <span className="font-mono">{result.payment_number}</span> recorded.
            </div>
            <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle text-xs">
              {result.allocations.map((a) => (
                <li key={a.invoice_id} className="flex items-center justify-between px-3 py-2">
                  <span className="font-mono">{a.invoice_id.slice(0, 8)}…</span>
                  <span className="flex items-center gap-2">
                    <span className="font-mono">{formatCurrency(a.amount_applied)}</span>
                    {a.fully_settled && (
                      <span className={`${B2B_SETTLEMENT_BADGE} ${B2B_SETTLEMENT_TONE.paid}`}>settled</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex justify-end">
              <Button type="button" variant="ink" onClick={handleClose}>Done</Button>
            </div>
          </div>
        ) : (
        <form onSubmit={(e) => { void handleSubmit(e); }} noValidate className="space-y-4">
          {formError !== null && (
            <div role="alert" className="rounded-md border border-red bg-red-soft p-2 text-xs text-red-as-text">
              {formError}
            </div>
          )}
          {snapshot && <p role="status" className="text-sm text-warning">{PENDING_MESSAGE}</p>}
          {attempt.storageError && <p role="alert" className="text-sm text-danger">{attempt.storageError}</p>}
          {!snapshot && !initialCustomerId && pendingTargets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {pendingTargets.map((target) => <Button key={target} type="button" variant="secondary" size="sm"
                onClick={() => { setCustomerId(target); setSelectedIds([]); setAmount(''); }}>
                Check pending payment for {customers.data?.find((customer) => customer.id === target)?.b2b_company_name ?? target}
              </Button>)}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor={customerId_} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
              Customer
            </label>
            <Select
              id={customerId_}
              value={customerId}
              onChange={(e) => { setCustomerId(e.target.value); setSelectedIds([]); }}
              disabled={frozen || customers.isLoading}
            >
              <option value="">— Select a B2B customer —</option>
              {snapshot && !selectedCustomer && <option value={customerId}>{customerId} — pending payment</option>}
              {customers.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.b2b_company_name ?? c.name}
                </option>
              ))}
            </Select>
            {selectedCustomer !== null && (
              <p className="text-xs text-text-muted">
                Outstanding: <span className="font-mono">{formatCurrency(selectedCustomer.b2b_current_balance)}</span>
              </p>
            )}
          </div>

          {customerId !== '' && (
            <div className="space-y-1">
              <span className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
                Open invoices {effectiveIds.length > 0 ? `(${effectiveIds.length} selected — allocation order)` : '(none selected → FIFO)'}
              </span>
              {snapshot && <p className="text-xs text-text-secondary">Saved invoice selection: {snapshot.invoiceIds?.length ? snapshot.invoiceIds.join(', ') : 'FIFO'}</p>}
              {invoices.isLoading ? (
                <p className="text-xs text-text-muted">Loading invoices…</p>
              ) : invoices.isError && invoices.data === undefined ? (
                // Sans cette branche, une requête tombée affichait « No open
                // invoices » et poussait l'opérateur vers l'allocation FIFO.
                <QueryErrorBanner
                  detail={invoices.error.message}
                  onRetry={() => { void invoices.refetch(); }}
                  data-testid="pay-invoices-error"
                >
                  Open invoices could not be loaded — this does not mean the customer owes nothing.
                </QueryErrorBanner>
              ) : (invoices.data ?? []).length === 0 ? (
                <p className="text-xs text-text-muted">No open invoices for this customer.</p>
              ) : (
                <ul className="max-h-44 overflow-y-auto divide-y divide-border-subtle rounded-md border border-border-subtle">
                  {(invoices.data ?? []).map((inv) => (
                    <li key={inv.invoice_id}>
                      <label className="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs">
                        <span className="flex items-center gap-2">
                          <input className={FOCUS_RING}
                            type="checkbox"
                            checked={effectiveIds.includes(inv.invoice_id)}
                            disabled={frozen}
                            onChange={() => toggleInvoice(inv)}
                            data-testid={`rp-invoice-${inv.order_number}`}
                          />
                          <span className="font-mono text-text-primary">{inv.order_number}</span>
                          <span className="text-text-muted">{inv.age_days}d</span>
                        </span>
                        <span className="font-mono text-text-primary">{formatCurrency(Number(inv.outstanding))}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {!snapshot && selectedIds.length > 0 && amountValid && (() => {
                const sum = (invoices.data ?? [])
                  .filter((r) => selectedIds.includes(r.invoice_id))
                  .reduce((acc, r) => acc + Number(r.outstanding), 0);
                return numericAmount > sum ? (
                  <p className="text-xs text-warning">
                    Amount exceeds the selected invoices — the excess goes to the customer's other open invoices, oldest first; anything left over is refused.
                  </p>
                ) : null;
              })()}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={amountId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
                Amount
              </label>
              <Input
                id={amountId}
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={snapshot ? String(snapshot.amount) : amount}
                disabled={frozen}
                onChange={(e) => setAmount(e.target.value)}
                aria-invalid={(amount !== '' && !amountValid) || overpaying}
              />
              {overpaying && (
                <p className="text-xs text-red">Cannot exceed outstanding balance.</p>
              )}
            </div>
            <div className="space-y-1">
              <label htmlFor={methodId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
                Method
              </label>
              <Select
                id={methodId}
                value={snapshot?.method ?? method}
                disabled={frozen}
                onChange={(e) => {
                  const next = B2B_PAYMENT_METHODS.find((m) => m === e.target.value);
                  if (next !== undefined) setMethod(next);
                }}
              >
                {B2B_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>{B2B_PAYMENT_METHOD_LABEL[m]}</option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={refId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
                Reference{referenceRequired && <span aria-hidden className="text-danger"> *</span>}
              </label>
              <Input
                id={refId}
                type="text"
                value={snapshot ? snapshot.reference ?? '' : reference}
                disabled={frozen}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Bank ref / check #"
                aria-required={referenceRequired}
              />
              {!snapshot && referenceRequired && reference.trim() === '' && (
                <p className="text-xs text-text-secondary">Required for this payment method.</p>
              )}
            </div>
            <div className="space-y-1">
              <label htmlFor={dateId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
                Paid at <span aria-hidden className="text-danger">*</span>
              </label>
              <Input
                id={dateId}
                type="datetime-local"
                required
                aria-required="true"
                value={snapshot ? snapshot.paidAt ?? '' : paidAt}
                disabled={frozen}
                onChange={(e) => setPaidAt(e.target.value)}
              />
              {!snapshot && paidAt.trim() === '' && (
                <p className="text-xs text-text-secondary">Required: the date the customer paid.</p>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor={notesId} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">
              Notes
            </label>
            <textarea
              id={notesId}
              value={snapshot ? snapshot.notes ?? '' : notes}
              disabled={frozen}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className={`w-full rounded-md border border-border-strong bg-bg-input p-2 text-sm text-text-primary placeholder:text-text-muted ${FOCUS_RING}`}
              placeholder="Optional"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={handleClose}>{snapshot || attempt.busy ? 'Close' : 'Cancel'}</Button>
            <Button type="submit" variant="ink" disabled={!canSubmit}>
              {attempt.busy ? 'Recording…' : snapshot ? 'Check pending payment' : 'Record payment'}
            </Button>
          </div>
        </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
