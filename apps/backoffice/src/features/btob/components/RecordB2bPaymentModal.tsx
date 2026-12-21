// apps/backoffice/src/features/btob/components/RecordB2bPaymentModal.tsx
//
// Session 24 / Phase 2.A.4 — record a B2B payment received.
//
// Single-screen Dialog form ; mirrors the ReceiveModal pattern.
//
// 2026-12-16 (lot A) : aucun moyen de paiement présélectionné (l'envoi attend
// un choix explicite), justificatif optionnel (B2bPaymentProofField), case de
// confirmation d'un rétrodatage de plus de 30 jours, factures nommées par leur
// numéro de facture, et un montant saisi à la main n'est plus écrasé quand on
// coche une facture.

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
import { b2bInvoiceLabel } from '../hooks/useB2bInvoiceLabels.js';
import { recordB2bPaymentErrorMessage } from '../recordB2bPaymentErrors.js';
import {
  B2B_PAYMENT_BACKDATE_CONFIRM_LABEL, B2B_PAYMENT_FUTURE_DATE_MESSAGE,
  b2bPaymentMaxPaidAt, isB2bPaymentBackdated, isB2bPaymentInFuture,
} from '../b2bPaymentBackdate.js';
import { B2bPaymentProofField, type SelectedB2bPaymentProof } from './B2bPaymentProofField.js';
import { RecordB2bPaymentSuccess } from './RecordB2bPaymentSuccess.js';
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
  // Aucun moyen par défaut : un « Cash » présélectionné passait sans être lu.
  const [method,     setMethod]           = useState<B2bPaymentMethod | ''>('');
  const [amountTouched, setAmountTouched] = useState<boolean>(false);
  const [proof,      setProof]            = useState<SelectedB2bPaymentProof | null>(null);
  const [proofBusy,  setProofBusy]        = useState<boolean>(false);
  const [backdateRequired, setBackdateRequired]   = useState<boolean>(false);
  const [backdateConfirmed, setBackdateConfirmed] = useState<boolean>(false);
  const [resultLabels, setResultLabels]   = useState<ReadonlyMap<string, string>>(new Map());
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
      setAmountTouched(false);
      setMethod('');
      setProof(null);
      setProofBusy(false);
      setBackdateRequired(false);
      setBackdateConfirmed(false);
      setResultLabels(new Map());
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
    if (!open || snapshot || selectedIds.length === 0 || amount !== '' || amountTouched || !invoices.data) return;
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
  // Jour métier Asia/Makassar, comme le serveur : jamais l'horloge du navigateur.
  const paidAtFuture  = !snapshot && paidAt.trim() !== '' && isB2bPaymentInFuture(paidAt);
  const paidAtValid   = Boolean(snapshot) || (paidAt.trim() !== '' && !paidAtFuture);
  // record_b2b_payment_v8 : un règlement non espèces se prouve par sa référence.
  const methodValid = Boolean(snapshot) || method !== '';
  const referenceRequired = method !== '' && b2bPaymentMethodNeedsReference(method);
  const referenceValid = Boolean(snapshot) || !referenceRequired || reference.trim() !== '';
  // Rétrodatage > 30 jours : confirmation explicite, anticipée localement ou
  // exigée par le refus du serveur (paid_at_backdate_confirmation_required).
  const showBackdate = !snapshot && paidAt.trim() !== '' && (backdateRequired || isB2bPaymentBackdated(paidAt));
  const backdateValid = !showBackdate || backdateConfirmed;
  const canSubmit = attempt.allowed && customerId !== '' && amountValid && paidAtValid && methodValid
    && referenceValid && backdateValid && !proofBusy && !overpaying && !attempt.busy && !attempt.storageError;

  /** invoice_id → numéro affiché (facture, sinon commande). */
  const invoiceLabels = useMemo(() => {
    const labels = new Map<string, string>();
    for (const inv of invoices.data ?? []) {
      const label = b2bInvoiceLabel(inv);
      if (label !== null) labels.set(inv.invoice_id, label);
    }
    return labels;
  }, [invoices.data]);

  function handleClose(): void {
    setFormError(null);
    onClose();
  }

  function toggleInvoice(inv: B2bInvoiceRow): void {
    setSelectedIds((prev) => {
      const next = prev.includes(inv.invoice_id)
        ? prev.filter((id) => id !== inv.invoice_id)
        : [...prev, inv.invoice_id];
      // Un montant tapé par l'opérateur prime : cocher une facture ne l'écrase plus.
      if (!amountTouched) {
        const sum = (invoices.data ?? [])
          .filter((r) => next.includes(r.invoice_id))
          .reduce((acc, r) => acc + Number(r.outstanding), 0);
        setAmount(next.length > 0 ? String(sum) : '');
      }
      return next;
    });
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!canSubmit || (!snapshot && method === '')) return;
    setFormError(null);
    // Libellés figés à l'envoi : les factures soldées quittent la liste ouverte.
    const labelsAtSubmit = new Map(invoiceLabels);
    const file = proof?.file;

    const outcome = await attempt.submit(snapshot ?? {
        customerId,
        amount: numericAmount,
        method: method as B2bPaymentMethod,
        ...(reference.trim() !== '' ? { reference: reference.trim() } : {}),
        ...(paidAt.trim()    !== '' ? { paidAt }                       : {}),
        ...(notes.trim()     !== '' ? { notes: notes.trim() }          : {}),
        ...(selectedIds.length > 0 ? { invoiceIds: selectedIds } : {}),
        ...(proof !== null ? { proof: proof.meta } : {}),
        ...(showBackdate && backdateConfirmed ? { confirmBackdate: true } : {}),
      }, (payload, key, current) => recordMut.mutateAsync({
        ...payload, idempotencyKey: key, sessionGuard: current,
        ...(file !== undefined ? { proofFile: file } : {}),
      }));
    if (!outcome.current) return;
    if ('result' in outcome) {
      setResultLabels(labelsAtSubmit);
      setResult(outcome.result);
    } else {
      const err = outcome.error;
      if (snapshot) {
        setFormError(`${err instanceof Error ? err.message : 'Request failed.'} The original result remains unconfirmed. Keep the saved details and check this pending attempt.`);
        return;
      }
      if (err instanceof RecordB2bPaymentError) {
        if (err.code === 'backdate_confirmation_required') {
          setBackdateRequired(true);
          setBackdateConfirmed(false);
        }
        setFormError(recordB2bPaymentErrorMessage(err.code, err.message));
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
          <RecordB2bPaymentSuccess result={result} knownLabels={resultLabels} onDone={handleClose} />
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
                onClick={() => { setCustomerId(target); setSelectedIds([]); setAmount(''); setAmountTouched(false); }}>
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
              {snapshot && <p className="text-xs text-text-secondary">Saved invoice selection: {snapshot.invoiceIds?.length ? snapshot.invoiceIds.map((id) => invoiceLabels.get(id) ?? id).join(', ') : 'FIFO'}</p>}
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
                          <span className="font-mono text-text-primary" title={`Order ${inv.order_number}`}>
                            {inv.invoice_number ?? inv.order_number}
                          </span>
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
                onChange={(e) => { setAmount(e.target.value); setAmountTouched(e.target.value !== ''); }}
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
                aria-required="true"
                onChange={(e) => {
                  const next = B2B_PAYMENT_METHODS.find((m) => m === e.target.value);
                  setMethod(next ?? '');
                }}
              >
                <option value="">— Select a method —</option>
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
                max={b2bPaymentMaxPaidAt()}
                aria-invalid={paidAtFuture}
                disabled={frozen}
                onChange={(e) => { setPaidAt(e.target.value); setBackdateRequired(false); setBackdateConfirmed(false); }}
              />
              {!snapshot && paidAt.trim() === '' && (
                <p className="text-xs text-text-secondary">Required: the date the customer paid.</p>
              )}
              {paidAtFuture && (
                <p className="text-xs text-red-as-text" data-testid="rp-paid-at-future">{B2B_PAYMENT_FUTURE_DATE_MESSAGE}</p>
              )}
            </div>
          </div>

          {showBackdate && (
            <label className="flex items-start gap-2 rounded-md border border-border-subtle bg-bg-overlay p-2 text-xs text-text-primary">
              <input
                type="checkbox"
                className={`mt-0.5 ${FOCUS_RING}`}
                checked={backdateConfirmed}
                onChange={(e) => setBackdateConfirmed(e.target.checked)}
                data-testid="rp-backdate-confirm"
              />
              <span>{B2B_PAYMENT_BACKDATE_CONFIRM_LABEL}</span>
            </label>
          )}

          <B2bPaymentProofField
            value={proof}
            onChange={setProof}
            onBusyChange={setProofBusy}
            disabled={attempt.busy || (Boolean(snapshot) && snapshot?.proof === undefined)}
            pendingProof={snapshot?.proof}
          />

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
