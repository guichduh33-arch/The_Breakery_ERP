// apps/backoffice/src/features/inventory/components/DirectPurchaseForm.tsx
//
// Accounted "direct purchase" form on the Incoming Stock page. Replaces the old
// free-form receipt: a purchase entered here is routed through the Purchasing
// money-path (useRecordDirectPurchase) so it integrates with stock, WAC, the
// stock analytics AND the accounting ledger (Inventory / Payable / Cash|Bank).
//
// Fields: product (searchable, raw materials only) · purchase unit · quantity ·
// price/unit · computed total · supplier (required) · purchase date · supplier
// invoice (required) · payment method (cash/transfer/unpaid) · amount · payment date.
//
// ADR-027 — le sélecteur « Receive into » a disparu : le stock est global, une
// réception ne demande plus aucun choix d'emplacement.
//
// ADR-070 — la facture est obligatoire : elle est lue et comparée avant la
// réception. Un contrôle non concluant arrête l'achat ; le bon reste à
// recevoir avec sa facture et se règle depuis sa fiche (lien affiché).

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Link } from 'react-router-dom';
import { Input, Select } from '@breakery/ui';
import { Button } from '@/components/BackofficeUi.js';
import { formatCurrency, formatQuantity } from '@breakery/utils';
import { toLocalDateStr } from '@breakery/domain';
import { listboxOptionState, useListboxKeyboard } from '@/hooks/useListboxKeyboard.js';
import { useAllProductsForPO, type PoProductRow } from '@/features/purchasing/hooks/useAllProductsForPO.js';
import { useInventoryReferenceData } from '../hooks/useInventoryReferenceData.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { FOCUS_RING } from '@/components/focusRing.js';
import { INVOICE_ACCEPT, validateInvoiceFile } from '@/lib/invoiceFiles.js';
import { INVOICE_VERIFYING_MESSAGE } from '@/features/purchasing/poInvoiceCheck.js';
import {
  useRecordDirectPurchase,
  DirectPurchaseError,
  type DirectPurchasePaymentMethod,
  type DirectPurchaseArgs,
} from '../hooks/useRecordDirectPurchase.js';

/** Achat arrêté au contrôle de la facture : le bon est gardé, à régler sur sa fiche. */
interface StoppedPurchase { poId: string; poNumber: string; message: string }

type PayChoice = 'cash' | 'transfer' | 'unpaid';

export interface DirectPurchaseFormProps {
  onSuccess?: () => void;
}

export default function DirectPurchaseForm({ onSuccess }: DirectPurchaseFormProps): JSX.Element {
  const products = useAllProductsForPO();
  const refData  = useInventoryReferenceData();
  const purchase = useRecordDirectPurchase();

  const rid = useId();

  const [query,        setQuery       ] = useState<string>('');
  const [pickerOpen,   setPickerOpen  ] = useState<boolean>(false);
  const [product,      setProduct     ] = useState<PoProductRow | null>(null);
  const [unit,         setUnit        ] = useState<string>('');
  const [qty,          setQty         ] = useState<string>('');
  const [price,        setPrice       ] = useState<string>('');
  const [supplierId,   setSupplierId  ] = useState<string>('');
  const [purchaseDate, setPurchaseDate] = useState<string>(() => toLocalDateStr(new Date()));
  const [pay,          setPay         ] = useState<PayChoice>('cash');
  const [payAmount,    setPayAmount   ] = useState<string>('');
  const [payDate,      setPayDate     ] = useState<string>(() => toLocalDateStr(new Date()));
  const [invoice,      setInvoice     ] = useState<File | null>(null);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  // Remonte le champ fichier pour le vider à la remise à zéro.
  const [invoiceField, setInvoiceField] = useState(0);
  const [stopped,      setStopped     ] = useState<StoppedPurchase | null>(null);
  const [formError,    setFormError   ] = useState<string | null>(null);
  const [successMsg,   setSuccessMsg  ] = useState<string | null>(null);
  const [idemKey,      setIdemKey     ] = useState<string>(() => crypto.randomUUID());
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submitted = useRef<DirectPurchaseArgs | null>(null);
  const [formLocked, setFormLocked] = useState(false);

  useEffect(() => () => { if (successTimer.current !== null) clearTimeout(successTimer.current); }, []);

  const numQty   = Number.parseFloat(qty);
  const numPrice = Number.parseFloat(price);
  const isQtyValid   = Number.isFinite(numQty) && numQty > 0;
  const isPriceValid = Number.isFinite(numPrice) && numPrice >= 0;
  const factor = useMemo(
    () => product?.unitOptions.find((u) => u.code === unit)?.factor ?? 1,
    [product, unit],
  );
  const total = isQtyValid && isPriceValid ? numQty * numPrice : 0;
  const baseQty = isQtyValid ? numQty * factor : 0;

  const numPayAmount = pay === 'unpaid' ? 0 : Number.parseFloat(payAmount);
  const isPayValid =
    pay === 'unpaid' ||
    (Number.isFinite(numPayAmount) && numPayAmount > 0 && numPayAmount <= total + 0.001);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const list = products.data ?? [];
    if (term === '') return list.slice(0, 30);
    return list.filter((p) => p.name.toLowerCase().includes(term) || p.sku.toLowerCase().includes(term)).slice(0, 30);
  }, [products.data, query]);

  const canSubmit =
    product !== null &&
    unit !== '' &&
    isQtyValid &&
    isPriceValid &&
    supplierId !== '' &&
    purchaseDate !== '' &&
    invoice !== null &&
    isPayValid &&
    stopped === null &&
    !purchase.isPending;

  function selectProduct(p: PoProductRow): void {
    setProduct(p);
    setQuery(p.name);
    setPickerOpen(false);
    const selectedUnit = p.defaultPurchaseUnit !== '' ? p.defaultPurchaseUnit : p.unit;
    setUnit(selectedUnit);
    const selectedFactor = p.unitOptions.find((option) => option.code === selectedUnit)?.factor ?? 1;
    setPrice(p.cost_price !== null && p.cost_price > 0 ? String(p.cost_price * selectedFactor) : '');
  }

  function changeUnit(nextUnit: string): void {
    const nextFactor = product?.unitOptions.find((option) => option.code === nextUnit)?.factor ?? 1;
    if (isPriceValid) setPrice(String(numPrice * nextFactor / factor));
    setUnit(nextUnit);
  }

  function resetForm(): void {
    setProduct(null);
    setQuery('');
    setUnit('');
    setQty('');
    setPrice('');
    setPayAmount('');
    setInvoice(null);
    setInvoiceError(null);
    setInvoiceField((n) => n + 1);
    setStopped(null);
    setFormError(null);
    setIdemKey(crypto.randomUUID());
    submitted.current = null;
    setFormLocked(false);
  }

  function selectInvoice(file: File | undefined): void {
    if (file === undefined) { setInvoice(null); setInvoiceError(null); return; }
    try {
      validateInvoiceFile(file);
      setInvoice(file);
      setInvoiceError(null);
    } catch (err) {
      setInvoice(null);
      setInvoiceError((err as Error).message);
    }
  }

  /** Le bon arrêté reste sur sa fiche ; le formulaire repart à zéro. */
  function startNewPurchase(): void {
    purchase.discard();
    resetForm();
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!canSubmit || product === null || invoice === null) return;
    setFormError(null);
    const method: DirectPurchasePaymentMethod | null = pay === 'unpaid' ? null : pay;
    try {
      submitted.current ??= {
        supplierId,
        productId:        product.id,
        quantity:         numQty,
        unit,
        unitFactorToBase: factor,
        pricePerUnit:     numPrice,
        purchaseDate,
        paymentMethod:    method,
        paymentAmount:    pay === 'unpaid' ? 0 : numPayAmount,
        paymentDate:      payDate,
        invoice,
        idempotencyKey:   idemKey,
      };
      setFormLocked(true);
      setPickerOpen(false);
      const res = await purchase.mutateAsync(submitted.current);
      resetForm();
      const invoiceNote = res.checkStatus === 'corrected'
        ? 'Invoice verified; the order was corrected from the invoice.'
        : res.checkStatus === 'overridden' ? 'Receipt unlocked by the super admin.' : 'Invoice verified.';
      setSuccessMsg(`Purchase ${res.poNumber} recorded (${res.grnNumber}). ${invoiceNote} Stock + accounting updated.`);
      if (successTimer.current !== null) clearTimeout(successTimer.current);
      successTimer.current = setTimeout(() => setSuccessMsg(null), 5000);
      onSuccess?.();
    } catch (err) {
      if (err instanceof DirectPurchaseError && err.stoppedOrder !== null) {
        // Contrôle non concluant : rejouer l'achat rejouerait le même contrôle.
        setStopped({ ...err.stoppedOrder, message: err.message });
        return;
      }
      if (err instanceof DirectPurchaseError) {
        // Messages déjà rédigés pour l'utilisateur (dépôt et lecture de la facture).
        const hint =
          err.step === 'verify' || err.step === 'invoice' ? err.message
          : err.message.includes('payer_is_po_creator') ? 'The purchase is recorded but unpaid: only the business owner can pay a purchase they created. Ask a colleague to pay it from the purchase order.'
          : err.message.includes('product_not_raw_material') ? 'This product is not a purchasable raw material.'
          : err.message.includes('permission') || err.message.includes('forbidden') ? 'You lack the purchasing permission for this action.'
          : err.message.includes('supplier') ? 'Supplier is invalid or inactive.'
          : err.message;
        setFormError(`Failed at ${err.step}: ${hint}`);
      } else {
        setFormError('Something went wrong. Please retry.');
      }
    }
  }

  const suppliers = refData.data?.suppliers ?? [];
  // `border-border-strong` : bordure de CHAMP = objet graphique, seuil 3:1
  // (WCAG 1.4.11). Les cadres de bloc du formulaire restent en `subtle`.
  const fieldCls = `h-9 w-full rounded-md border border-border-strong bg-bg-input px-3 text-sm text-text-primary placeholder:text-text-muted ${FOCUS_RING}`;

  const listOpen = pickerOpen && filtered.length > 0;
  const keyboard = useListboxKeyboard<PoProductRow>({
    items:      filtered,
    open:       listOpen,
    getItemKey: (p) => p.id,
    onSelect:   selectProduct,
    onClose:    () => { setPickerOpen(false); },
  });

  // La fermeture différée survivait au démontage.
  const pickerBlurTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (pickerBlurTimer.current !== null) window.clearTimeout(pickerBlurTimer.current);
  }, []);

  return (
    <form
      onSubmit={(e) => { void handleSubmit(e); }}
      noValidate
      className="max-w-2xl space-y-4 rounded-lg border border-border-subtle bg-bg-elevated p-6"
    >
      {products.isError && <QueryErrorBanner onRetry={() => { void products.refetch(); }}>Products could not be loaded.</QueryErrorBanner>}
      {refData.isError && <QueryErrorBanner onRetry={() => { void refData.refetch(); }}>Suppliers could not be loaded.</QueryErrorBanner>}
      {(products.isLoading || refData.isLoading) && <p role="status" className="text-sm text-text-secondary">Loading products and suppliers…</p>}
      {!refData.isLoading && !refData.isError && suppliers.length === 0 && <p role="status" className="text-sm text-text-secondary">No suppliers available. Add a supplier before recording a purchase.</p>}
      {formError !== null && (
        <div role="alert" className="rounded-md border border-red bg-red-soft p-2 text-xs text-red">{formError}</div>
      )}
      {successMsg !== null && (
        <div role="status" className="rounded-md border border-success bg-success-soft p-2 text-xs text-success">{successMsg}</div>
      )}
      {stopped !== null && (
        <div role="alert" className="space-y-1 rounded-md border border-warning bg-warning-soft p-3 text-sm text-text-primary" data-testid="direct-purchase-stopped">
          <p className="font-medium">The invoice was not verified, so the goods were not received.</p>
          <p>{stopped.message}</p>
          <p>
            Purchase order {stopped.poNumber} is kept with its invoice.{' '}
            <Link to={`/backoffice/purchasing/purchase-orders/${stopped.poId}`} className={`font-medium underline ${FOCUS_RING}`}>
              Open {stopped.poNumber}
            </Link>{' '}
            to check the invoice and receive the goods there.
          </p>
        </div>
      )}
      {purchase.isPending && purchase.progress.stage === 'verify' && (
        <p role="status" className="text-sm text-text-secondary">{INVOICE_VERIFYING_MESSAGE}</p>
      )}
      {formLocked && stopped === null && (
        <div role="status" className="text-sm text-text-secondary">
          <p>Purchase details are locked. Retry resumes this same purchase.</p>
          {purchase.progress?.poId && <p>Order confirmed: {purchase.progress.poNumber} ({purchase.progress.poId})</p>}
          {purchase.progress?.grnId && <p>Receipt confirmed: {purchase.progress.grnNumber} ({purchase.progress.grnId})</p>}
          {purchase.progress?.paymentId && <p>Payment confirmed: {purchase.progress.paymentId}</p>}
        </div>
      )}
      <fieldset disabled={formLocked} className="space-y-4">

      {/* Product (searchable, raw materials only) */}
      <div className="relative space-y-1">
        <label htmlFor={`${rid}-product`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Product</label>
        <input
          id={`${rid}-product`}
          type="text"
          role="combobox"
          aria-expanded={listOpen}
          aria-controls={keyboard.listboxId}
          aria-autocomplete="list"
          aria-activedescendant={keyboard.activeDescendantId}
          autoComplete="off"
          placeholder="Search a raw material…"
          value={query}
          onKeyDown={keyboard.handleKeyDown}
          onChange={(e) => { setQuery(e.target.value); setPickerOpen(true); if (product !== null) setProduct(null); }}
          onFocus={() => setPickerOpen(true)}
          onBlur={() => { pickerBlurTimer.current = window.setTimeout(() => { setPickerOpen(false); }, 150); }}
          className={fieldCls}
          disabled={purchase.isPending || products.isLoading}
        />
        {/* Le descendant actif ne déplace pas le focus : sans annonce, l'apparition
            des résultats est muette pour un lecteur d'écran. */}
        <span className="sr-only" role="status" aria-live="polite">{keyboard.statusText}</span>
        {pickerOpen && !products.isLoading && !products.isError && filtered.length === 0 && (
          <p role="status" className="text-sm text-text-secondary">No raw materials match this search.</p>
        )}
        {listOpen && (
          <ul id={keyboard.listboxId} role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded border border-border-subtle bg-bg-elevated shadow-lg">
            {filtered.map((p, i) => (
              // Non focalisable : surbrillance portée par le champ via
              // `aria-activedescendant` (voir useListboxKeyboard).
              <li
                key={p.id}
                role="option"
                id={keyboard.optionId(i)}
                aria-selected={keyboard.activeIndex === i}
                onMouseEnter={() => { keyboard.onOptionHover(i); }}
                onMouseDown={(e) => { e.preventDefault(); selectProduct(p); }}
                className={`flex w-full items-baseline justify-between gap-2 px-3 py-1.5 text-left text-sm ${listboxOptionState(keyboard.activeIndex === i)}`}
              >
                <span className="min-w-0 truncate text-text-primary">{p.name}</span>
                <span className="shrink-0 font-mono text-xs text-text-muted">{p.sku}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Quantity · unit · price/unit */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor={`${rid}-qty`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Quantity</label>
          <Input id={`${rid}-qty`} type="number" inputMode="decimal" min={0.001} step="0.001"
            value={qty} onChange={(e) => setQty(e.target.value)} disabled={purchase.isPending} />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${rid}-unit`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Purchase unit</label>
          <Select id={`${rid}-unit`} value={unit} onChange={(e) => changeUnit(e.target.value)}
            className="w-full" disabled={purchase.isPending || product === null}>
            {product === null ? <option value="">—</option> : product.unitOptions.map((u) => (
              <option key={u.code} value={u.code}>{u.code}{u.factor !== 1 ? ` (×${u.factor} ${product.unit})` : ''}</option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <label htmlFor={`${rid}-price`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Price / unit</label>
          <Input id={`${rid}-price`} type="number" inputMode="decimal" min={0} step="0.01"
            value={price} onChange={(e) => setPrice(e.target.value)} disabled={purchase.isPending} />
        </div>
      </div>

      {/* Computed total + base-unit conversion */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-inert px-3 py-2 text-sm">
        <span className="text-text-secondary">
          {isQtyValid && product !== null ? <>= <span className="font-mono text-text-primary">{formatQuantity(baseQty, product.unit)}</span> in base unit</> : 'Enter quantity & price'}
        </span>
        <span className="font-semibold text-text-primary">Total: <span className="font-mono">{formatCurrency(total)}</span></span>
      </div>

      {/* Supplier (required) */}
      <div className="space-y-1 sm:max-w-sm">
        <label htmlFor={`${rid}-supplier`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Supplier</label>
        <Select id={`${rid}-supplier`} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}
          className="w-full" disabled={refData.isLoading || purchase.isPending}>
          <option value="">Select a supplier…</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
        </Select>
      </div>

      {/* Purchase date */}
      <div className="space-y-1 sm:max-w-[12rem]">
        <label htmlFor={`${rid}-date`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Purchase date</label>
        <Input id={`${rid}-date`} type="date" lang="id-ID" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} disabled={purchase.isPending} />
      </div>

      {/* Supplier invoice (required, ADR-070) */}
      <div className="space-y-1">
        <label htmlFor={`${rid}-invoice`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Supplier invoice</label>
        <input key={invoiceField} id={`${rid}-invoice`} type="file" accept={INVOICE_ACCEPT} required
          onChange={(e) => { selectInvoice(e.target.files?.[0]); }} disabled={purchase.isPending}
          aria-invalid={invoiceError !== null} aria-describedby={`${rid}-invoice-hint`}
          className={`block w-full text-sm text-text-secondary ${FOCUS_RING}`} />
        <p id={`${rid}-invoice-hint`} className={`text-xs ${invoiceError !== null ? 'text-danger-as-text' : 'text-text-secondary'}`}>
          {invoiceError ?? 'Required. JPEG or PDF, max 5 MB. It is checked against this purchase before the goods are received.'}
        </p>
      </div>

      {/* Payment block */}
      <fieldset className="space-y-3 rounded-md border border-border-subtle p-3">
        <legend className="font-data font-semibold px-1 text-xs uppercase tracking-widest text-text-secondary">Payment</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {(['cash', 'transfer', 'unpaid'] as PayChoice[]).map((m) => (
            <label key={m} className="flex items-center gap-2">
              <input type="radio" name={`${rid}-pay`} value={m} checked={pay === m}
                onChange={() => { setPay(m); if (m !== 'unpaid' && payAmount === '' && total > 0) setPayAmount(String(total)); }}
                disabled={purchase.isPending} className={`accent-gold ${FOCUS_RING}`} />
              <span className="capitalize text-text-primary">{m === 'unpaid' ? 'Unpaid (credit)' : m}</span>
            </label>
          ))}
        </div>
        {pay !== 'unpaid' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor={`${rid}-pay-amount`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Amount paid</label>
              <Input id={`${rid}-pay-amount`} type="number" inputMode="decimal" min={0} step="0.01"
                value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={String(total || '')}
                disabled={purchase.isPending} aria-invalid={payAmount !== '' && !isPayValid} />
              {payAmount !== '' && !isPayValid && (
                <p className="text-xs text-red">Amount must be &gt; 0 and ≤ total.</p>
              )}
            </div>
            <div className="space-y-1">
              <label htmlFor={`${rid}-pay-date`} className="font-data font-semibold text-xs uppercase tracking-widest text-text-secondary">Payment date</label>
              <Input id={`${rid}-pay-date`} type="date" lang="id-ID" value={payDate} onChange={(e) => setPayDate(e.target.value)} disabled={purchase.isPending} />
            </div>
          </div>
        )}
      </fieldset>

      </fieldset>
      <div className="flex justify-end pt-2">
        {stopped !== null ? (
          <Button type="button" variant="ink" onClick={startNewPurchase}>Start a new purchase</Button>
        ) : (
          <Button type="submit" variant="ink" disabled={!canSubmit}>
            {purchase.isPending ? 'Recording…' : formLocked ? 'Retry purchase' : 'Record purchase'}
          </Button>
        )}
      </div>
    </form>
  );
}
