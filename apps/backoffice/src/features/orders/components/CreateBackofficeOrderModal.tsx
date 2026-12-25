// apps/backoffice/src/features/orders/components/CreateBackofficeOrderModal.tsx
//
// ADR-077 — le super admin saisit une commande au back-office, hors caisse.
// Aucun shift n'est touché : ni tiroir, ni rapport Z, ni clôture. La vente
// entre dans les rapports, la comptabilité (4100 + PB1) et le stock comme une
// vente de caisse. Deux issues :
//   · payée : un moyen hors caisse (virement, QRIS, carte, EDC avec
//     référence ; espèces = coffre non déposé) ;
//   · ardoise : au nom d'un client, sans paiement (créance clients), réglée
//     ensuite comme les autres ardoises (paiement ou retenue sur salaire).
// Les prix sont lus au serveur et ne se saisissent pas.

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogDescription, Input, Select } from '@breakery/ui';
import { formatCurrency } from '@breakery/utils';
import { Button, DialogContent, DialogTitle } from '@/components/BackofficeUi.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import {
  BACKOFFICE_ORDER_TYPES,
  CreateBackofficeOrderError,
  OFF_TILL_PAYMENT_METHODS,
  useCreateBackofficeOrder,
  type CreateBackofficeOrderArgs,
} from '../hooks/useCreateBackofficeOrder.js';
import {
  useBackofficeLinePrices,
  useBackofficeOrderCustomers,
  useBackofficeOrderProducts,
} from '../hooks/useBackofficeOrderOptions.js';
import { ORDER_TYPE_LABEL, PAYMENT_METHOD_LABEL, type OrderType, type PaymentMethod } from '../statusMeta.js';

interface ItemRow {
  rowKey:    string;
  productId: string;
  quantity:  string;
}

type Settlement = 'paid' | 'outstanding';

function newRow(): ItemRow {
  return { rowKey: crypto.randomUUID(), productId: '', quantity: '1' };
}

const LABEL = 'font-data font-semibold text-xs uppercase tracking-widest text-text-secondary';

const ERROR_COPY: Record<string, string> = {
  permission_denied: 'Only the owner (super admin) can add orders from the back-office.',
  reference_required: 'Enter the payment reference (transfer, QRIS or card slip).',
  payments_total_mismatch: 'The server total differs from the amount shown. Reload the prices and try again.',
  outstanding_requires_customer: 'Choose the customer who owes this order.',
  customer_is_b2b: 'This is a B2B customer. Use B2B orders instead.',
  combo_not_supported: 'Combos cannot be added from the back-office yet.',
  product_not_sellable: 'One of the products cannot be sold right now.',
  invalid_quantity: 'Check the quantities.',
  price_unresolved: 'A product has no price. Set its price first.',
  fiscal_period_closed: 'The current fiscal period is closed.',
  idempotency_key_reused: 'An earlier attempt was sent with different details and may already exist. Check the order list and keep this attempt; do not submit a new order.',
};

export interface CreateBackofficeOrderModalProps {
  open:    boolean;
  onClose: () => void;
  ownerId: string;
}

export function CreateBackofficeOrderModal({ open, onClose, ownerId }: CreateBackofficeOrderModalProps): JSX.Element {
  const createMut = useCreateBackofficeOrder();
  const products  = useBackofficeOrderProducts(open);
  const customers = useBackofficeOrderCustomers(open);

  const reactId = useId();
  const ids = {
    customer: `${reactId}-customer`, type: `${reactId}-type`, method: `${reactId}-method`,
    reference: `${reactId}-reference`, notes: `${reactId}-notes`,
  };

  const [items, setItems]           = useState<ItemRow[]>(() => [newRow()]);
  const [customerId, setCustomerId] = useState('');
  const [orderType, setOrderType]   = useState<OrderType>('take_out');
  const [settlement, setSettlement] = useState<Settlement>('paid');
  const [method, setMethod]         = useState<PaymentMethod>('transfer');
  const [reference, setReference]   = useState('');
  const [notes, setNotes]           = useState('');
  const [formError, setFormError]   = useState<string | null>(null);
  const [attempt, setAttempt] = useState<CreateBackofficeOrderArgs | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(true);
  const attemptRef = useRef<CreateBackofficeOrderArgs | null>(null);
  const storageKey = 'breakery.bo.pending-order.v1.' + ownerId;
  const submitting = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    try {
      const raw = sessionStorage.getItem(storageKey);
      const pending = raw === null ? null : JSON.parse(raw) as CreateBackofficeOrderArgs;
      if (pending !== null && (
        typeof pending.idempotencyKey !== 'string' || !Array.isArray(pending.items)
        || !Array.isArray(pending.payments) || typeof pending.outstanding !== 'boolean'
        || pending.items.some((item) => typeof item.product_id !== 'string' || !Number.isFinite(item.quantity))
        || pending.payments.some((payment) => !Number.isFinite(payment.amount))
      )) throw new Error('Invalid saved attempt');
      attemptRef.current = pending; setAttempt(pending); setStorageBlocked(false);
      if (pending !== null) return;
    } catch {
      setStorageBlocked(true);
      return;
    }
    setItems([newRow()]); setCustomerId(''); setOrderType('take_out'); setSettlement('paid');
    setMethod('transfer'); setReference(''); setNotes('');
  }, [open, storageKey]);

  const prices = useBackofficeLinePrices(customerId === '' ? null : customerId, items.map((r) => r.productId));
  const priceOf = (productId: string): number | undefined => prices.data?.get(productId);

  const itemsValid = items.length > 0 && items.every((r) => {
    const q = Number(r.quantity);
    return r.productId !== '' && Number.isInteger(q) && q > 0;
  });
  const pricesReady = items.every((r) => r.productId === '' || priceOf(r.productId) !== undefined);
  const total = useMemo(() => items.reduce((sum, r) => {
    const p = prices.data?.get(r.productId);
    const q = Number(r.quantity);
    return p !== undefined && Number.isFinite(q) && q > 0 ? sum + p * q : sum;
  }, 0), [items, prices.data]);

  const needsReference = settlement === 'paid' && method !== 'cash';
  const canSubmit = !storageBlocked && !createMut.isPending && (attempt !== null || (
    itemsValid && pricesReady && total > 0
    && (settlement === 'paid' ? (!needsReference || reference.trim() !== '') : customerId !== '')));

  function updateRow(rowKey: string, patch: Partial<ItemRow>): void {
    setItems((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)));
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setFormError(null);
    const outstanding = settlement === 'outstanding';
    // Save the exact payload before the first request. A lost response is
    // unresolved until the server returns a definitive outcome for this key.
    // Keep it per owner and per browser tab, including navigation/reload.
    const body: CreateBackofficeOrderArgs = attemptRef.current ?? {
      items: items.map((r) => ({ product_id: r.productId, quantity: Number(r.quantity) })),
      payments: outstanding ? [] : [{
        method, amount: total,
        ...(method !== 'cash' ? { reference: reference.trim() } : {}),
      }],
      customerId: customerId === '' ? null : customerId,
      orderType,
      notes: notes.trim() === '' ? null : notes.trim(),
      outstanding,
      idempotencyKey: crypto.randomUUID(),
    };
    const wasUnresolved = attemptRef.current !== null;
    function clearAttempt(): void {
      const raw = sessionStorage.getItem(storageKey);
      const saved = raw === null ? null : JSON.parse(raw) as CreateBackofficeOrderArgs;
      // A late callback must never erase an attempt started after this one.
      if (saved?.idempotencyKey !== body.idempotencyKey) throw new Error('Saved attempt changed');
      sessionStorage.removeItem(storageKey);
      attemptRef.current = null; setAttempt(null);
    }
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(body));
      attemptRef.current = body; setAttempt(body);
    } catch {
      setStorageBlocked(true);
      submitting.current = false;
      return;
    }
    try {
      const created = await createMut.mutateAsync(body);
      if (!mounted.current) return;
      try {
        clearAttempt();
      } catch {
        setFormError('Order ' + created.order_number + ' is recorded, but the saved attempt could not be cleared. Retry this same key to recover it; do not create a duplicate.');
        return;
      }
      toast.success(body.outstanding
        ? `Order ${created.order_number} added as unpaid (${formatCurrency(created.total)}).`
        : `Order ${created.order_number} added and paid off-till (${formatCurrency(created.total)}).`);
      onClose();
    } catch (err) {
      if (!mounted.current) return;
      // The server checks owner access before replay lookup, so permission
      // refusal on a retry cannot prove the earlier attempt was rolled back.
      // Other explicit business refusals occur after the replay lookup.
      if (err instanceof CreateBackofficeOrderError && err.definitiveRejection
        && (!wasUnresolved || err.code !== 'permission_denied')) {
        try { clearAttempt(); } catch { setStorageBlocked(true); }
      }
      setFormError(err instanceof CreateBackofficeOrderError
        ? ERROR_COPY[err.code] ?? err.message
        : 'The result could not be confirmed. Retry the same order; do not submit it again with a new key.');
    } finally {
      submitting.current = false;
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !submitting.current) onClose(); }}>
      <DialogContent className="max-w-2xl" onEscapeKeyDown={(e) => { if (submitting.current) e.preventDefault(); }} onPointerDownOutside={(e) => { if (submitting.current) e.preventDefault(); }}>
        <DialogTitle>New order</DialogTitle>
        <DialogDescription>
          Not linked to any shift: it never counts in a drawer, an X/Z report or a shift close.
          It counts in sales, accounting and stock like a till sale.
        </DialogDescription>

        <form onSubmit={(e) => { void handleSubmit(e); }} noValidate className="space-y-4">
          {formError !== null && (
            <div role="alert" className="rounded-md border border-red bg-red-soft p-2 text-xs text-red-as-text">
              {formError}
            </div>
          )}

          {storageBlocked && (
            <p role="alert">The saved order attempt cannot be accessed. Check Orders before entering another sale in this tab.</p>
          )}
          {attempt !== null && (
            <div role="status">
              An order attempt is unresolved. Retry sends the original items and payment with the same key, without duplicating an already recorded order. If this tab was closed, check Orders for the original before starting a new attempt in another tab or device.
              {attempt.outstanding ? ' Unpaid customer tab.' : ` Original payment: ${formatCurrency(attempt.payments.reduce((sum, p) => sum + p.amount, 0))}.`}
              <ul className="text-sm">
                {attempt.items.map((item, idx) => (
                  <li key={idx}>{item.quantity} × {products.data?.find((p) => p.id === item.product_id)?.name ?? item.product_id}</li>
                ))}
              </ul>
              {attempt.customerId !== null && <p>Customer: {customers.data?.find((c) => c.id === attempt.customerId)?.name ?? attempt.customerId}</p>}
              {attempt.payments.map((payment, idx) => (
                <p key={idx}>{PAYMENT_METHOD_LABEL[payment.method]}: {payment.reference ?? 'No reference'}</p>
              ))}
            </div>
          )}
          <fieldset hidden={attempt !== null} disabled={attempt !== null || storageBlocked || createMut.isPending} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={LABEL}>Items</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setItems((p) => [...p, newRow()])}>
                <Plus className="h-3.5 w-3.5" aria-hidden /> Add line
              </Button>
            </div>
            {prices.isError && (
              <p role="alert" className="text-xs text-red-as-text">
                Prices could not be loaded.{' '}
                <button type="button" className={`rounded-sm underline ${FOCUS_RING}`} onClick={() => { void prices.refetch(); }}>
                  Try again
                </button>
              </p>
            )}
            {items.map((row, idx) => (
              <div key={row.rowKey} className="grid grid-cols-12 items-start gap-2">
                <Select
                  aria-label={`Product for line ${idx + 1}`}
                  value={row.productId}
                  onChange={(e) => updateRow(row.rowKey, { productId: e.target.value })}
                  className="col-span-6"
                  disabled={products.isLoading}
                >
                  <option value="">— Product —</option>
                  {products.data?.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                  ))}
                </Select>
                <Input
                  type="number" inputMode="numeric" min={1} step={1}
                  aria-label={`Quantity for line ${idx + 1}`}
                  value={row.quantity}
                  onChange={(e) => updateRow(row.rowKey, { quantity: e.target.value })}
                  className="col-span-2"
                />
                <output
                  aria-label={`Unit price for line ${idx + 1}`}
                  className="col-span-3 flex h-full items-center justify-end whitespace-nowrap pr-2 font-data text-sm tabular-nums text-text-primary"
                >
                  {row.productId === '' ? '—'
                    : priceOf(row.productId) !== undefined ? formatCurrency(priceOf(row.productId) ?? 0)
                      : prices.isError ? '—' : '…'}
                </output>
                <Button
                  type="button" variant="ghost" size="sm" className="col-span-1"
                  onClick={() => setItems((p) => (p.length <= 1 ? p : p.filter((r) => r.rowKey !== row.rowKey)))}
                  disabled={items.length <= 1}
                  aria-label={`Remove line ${idx + 1}`}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </div>
            ))}
            <p className="text-xs text-text-muted">Prices come from the server (customer price, then category, then retail).</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={ids.customer} className={LABEL}>Customer</label>
              <Select id={ids.customer} value={customerId} onChange={(e) => setCustomerId(e.target.value)} disabled={customers.isLoading}>
                <option value="">{settlement === 'outstanding' ? '— Select a customer —' : 'No customer'}</option>
                {customers.data?.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.phone !== null ? ` (${c.phone})` : ''}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <label htmlFor={ids.type} className={LABEL}>Order type</label>
              <Select id={ids.type} value={orderType} onChange={(e) => setOrderType(e.target.value as OrderType)}>
                {BACKOFFICE_ORDER_TYPES.map((t) => <option key={t} value={t}>{ORDER_TYPE_LABEL[t]}</option>)}
              </Select>
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className={LABEL}>Settlement</legend>
            <div className="flex gap-4 text-sm text-text-primary">
              <label className="inline-flex items-center gap-2">
                <input type="radio" name={`${reactId}-settlement`} checked={settlement === 'paid'} onChange={() => setSettlement('paid')} className={`accent-gold ${FOCUS_RING}`} />
                Paid off-till
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="radio" name={`${reactId}-settlement`} checked={settlement === 'outstanding'} onChange={() => setSettlement('outstanding')} className={`accent-gold ${FOCUS_RING}`} />
                Unpaid (customer tab)
              </label>
            </div>
            {settlement === 'paid' ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor={ids.method} className={LABEL}>Payment method</label>
                  <Select id={ids.method} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                    {OFF_TILL_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>)}
                  </Select>
                </div>
                <div className="space-y-1">
                  <label htmlFor={ids.reference} className={LABEL}>Reference</label>
                  <Input
                    id={ids.reference}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    maxLength={200}
                    disabled={method === 'cash'}
                    placeholder={method === 'cash' ? 'Not needed for cash' : 'Transfer, QRIS or card reference'}
                  />
                </div>
                {method === 'cash' && (
                  <p className="col-span-2 text-xs text-text-muted">Cash is booked to the safe (undeposited cash), never to a till drawer.</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-text-muted">
                The customer owes the total. Settle it later from the customer's tabs, by payment or payroll deduction.
              </p>
            )}
          </fieldset>

          <div className="space-y-1">
            <label htmlFor={ids.notes} className={LABEL}>Notes</label>
            <textarea
              id={ids.notes}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              maxLength={500}
              className={`w-full rounded-md border border-border-strong bg-bg-input p-2 text-sm text-text-primary placeholder:text-text-muted ${FOCUS_RING}`}
              placeholder="Optional — why this order is entered here"
            />
          </div>

          </fieldset>
          <div className="flex items-center justify-between pt-2">
            <span className="font-mono text-base text-text-primary">
              Total (PB1 incl.): {attempt !== null ? (attempt.outstanding ? '—' : formatCurrency(attempt.payments.reduce((sum, p) => sum + p.amount, 0))) : pricesReady && itemsValid ? formatCurrency(total) : '—'}
            </span>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => { if (!submitting.current) onClose(); }} disabled={createMut.isPending}>{attempt !== null ? 'Close (attempt retained)' : 'Cancel'}</Button>
              <Button type="submit" variant="ink" disabled={!canSubmit}>
                {createMut.isPending ? 'Adding…' : attempt !== null ? 'Retry same order' : settlement === 'paid' ? 'Add paid order' : 'Add unpaid order'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
