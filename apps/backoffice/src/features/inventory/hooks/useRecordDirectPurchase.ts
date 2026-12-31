// apps/backoffice/src/features/inventory/hooks/useRecordDirectPurchase.ts
//
// "Direct purchase" — an accounted stock purchase entered without first
// drafting a Purchase Order. Unlike record_incoming_stock_v2 (movement_type
// 'incoming', which does NOT feed WAC and posts NO journal entry), this routes
// through the battle-tested Purchasing money-path so the purchase is fully
// integrated:
//   1. create_purchase_order_v4  → a 1-line PO (payment_terms='credit')
//   2. set_po_invoice             → the supplier invoice is attached (required)
//   3. verify-po-invoice (EF)     → the invoice is read and compared (ADR-070) ;
//                                   a `corrected` check has changed the PO
//   4. re-read the PO line and total (the correction replaces the line)
//   5. receive_purchase_order → GRN ⇒ DR Inventory / CR Purchase Payable JE
//                                  + movement_type='purchase' (WAC + price trend)
//   6. record_po_payment          → DR Payable / CR Cash|Bank JE (only when paid),
//                                  dated on the payment date (ADR-048)
//
// ADR-070 : sans facture vérifiée, le serveur refuse la réception. Un contrôle
// non concluant arrête l'achat à l'étape 3 : le bon reste « à recevoir » avec
// sa facture, et se règle depuis sa fiche (nouvelle lecture, correction ou
// déblocage du super admin). Rejouer l'achat rejouerait le même contrôle.
//
// Each step is idempotent (deterministic sub-keys derived from one base key) so
// a retry after a partial failure re-uses the same PO/invoice/check/GRN/payment.
//
// Accounting note: receive_purchase_order hardcodes received_date=current_date,
// so the reception JE lands on TODAY. The user's chosen purchase date is stored
// on the PO (order_date). The payment, since ADR-048, carries the chosen
// payment date (paid_at and its JE).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { supabase } from '@/lib/supabase.js';
import { invoiceFileDigest } from '@/lib/invoiceFiles.js';
import { invalidateStockQueries } from '../invalidateStockQueries.js';
import { PURCHASE_ORDERS_QUERY_KEY } from '@/features/purchasing/hooks/usePurchaseOrdersList.js';
import { PoInvoiceCheckError, requestPoInvoiceVerification } from '@/features/purchasing/hooks/usePoInvoiceCheck.js';
import {
  PO_INVOICE_VERIFICATION_KEY,
  parseVerification,
  type InvoiceCheckStatus,
  type PoInvoiceVerification,
} from '@/features/purchasing/poInvoiceCheck.js';

export type DirectPurchasePaymentMethod = 'cash' | 'transfer';

export interface DirectPurchaseArgs {
  supplierId:        string;
  productId:         string;
  /** Quantity expressed in the chosen purchase unit. */
  quantity:          number;
  /** Purchase unit code (base unit or an alternative). */
  unit:              string;
  /** Conversion factor of the purchase unit to the product base unit. */
  unitFactorToBase:  number;
  /** Price per purchase unit (supplier price). */
  pricePerUnit:      number;
  /** Purchase date (YYYY-MM-DD) — stored as PO order_date. */
  purchaseDate:      string;
  /** Omit / null when the purchase is left unpaid (on credit). */
  paymentMethod:     DirectPurchasePaymentMethod | null;
  /** Amount paid now (0 when unpaid). */
  paymentAmount:     number;
  /** Payment date (YYYY-MM-DD) — echoed in the payment reference. */
  paymentDate:       string;
  /** ADR-070 — supplier invoice (JPEG or PDF), required to receive. */
  invoice:           File;
  notes?:            string;
  /** Base idempotency key — rotate per submit, reused on retry. */
  idempotencyKey:    string;
}

export interface DirectPurchaseResult {
  poId:        string;
  poNumber:    string;
  grnId:       string;
  grnNumber:   string;
  /** Total of the PO when received — after an invoice correction, if any. */
  total:       number;
  paymentId:   string | null;
  checkStatus: InvoiceCheckStatus;
}

export type DirectPurchaseStep = 'create' | 'invoice' | 'verify' | 'lookup' | 'receive' | 'payment';

export interface DirectPurchaseProgress extends Partial<DirectPurchaseResult> {
  /** Étape en cours ou dernière tentée. */
  stage?: DirectPurchaseStep;
}

export class DirectPurchaseError extends Error {
  constructor(
    public step: DirectPurchaseStep,
    message: string,
    /** L'achat s'arrête ici : ce bon est gardé et se règle depuis sa fiche. */
    public readonly stoppedOrder: { poId: string; poNumber: string } | null = null,
  ) {
    super(message);
    this.name = 'DirectPurchaseError';
  }

  /** Rejouer l'achat rejouerait le même résultat : il ne se reprend pas. */
  get final(): boolean { return this.stoppedOrder !== null; }
}

/** FNV-1a 32-bit — deterministic, dependency-free, well-spread over short tags. */
function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// Derive a stable UUID-shaped sub-key from the base key + a step tag. We avoid a
// crypto dependency: the base key is already a v4 UUID, and XOR-ing a 32-bit
// hash of the tag into its last 32 bits keeps it UUID-shaped, deterministic per
// (submit, step), and injective — two distinct bases never collide, and two
// distinct tags only could if FNV-1a itself collided (~2^-32).
//
// The previous derivation folded the tag into a single hex nibble (tagSum % 16),
// leaving just 16 possible offsets: any two step tags whose char-sums were
// congruent mod 16 produced the SAME idempotency key. It happened to hold for
// create/receive/payment, but a fourth step could have silently re-used a key.
function subKey(base: string, tag: string): string {
  const hex = base.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) {
    throw new DirectPurchaseError('create', `idempotencyKey is not a UUID: ${base}`);
  }
  const tail = (parseInt(hex.slice(24), 16) ^ fnv1a32(tag)) >>> 0;
  const mutated = hex.slice(0, 24) + tail.toString(16).padStart(8, '0');
  return [
    mutated.slice(0, 8), mutated.slice(8, 12), mutated.slice(12, 16),
    mutated.slice(16, 20), mutated.slice(20, 32),
  ].join('-');
}

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;

const INVOICE_UNCONFIRMED = 'The invoice could not be attached. Retry the purchase.';

/**
 * Même logique que `usePoInvoice` : la RPC d'abord ; si l'objet manque, dépôt
 * sans écrasement au chemin dérivé de la clé, puis la RPC à nouveau. Une
 * reprise ne redépose rien quand la RPC rejoue la pièce déjà jointe.
 */
async function attachInvoice(rpc: Rpc, poId: string, file: File, key: string, sha256: string): Promise<void> {
  const digest = await invoiceFileDigest(file);
  if (digest !== sha256) throw new DirectPurchaseError('invoice', 'The invoice file changed. Start a new purchase.');
  const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'application/pdf';
  const path = `purchase-orders/${poId}/${key}${mime === 'image/jpeg' ? '.jpg' : '.pdf'}`;
  const apply = () => rpc('set_po_invoice_v3', { p_po_id: poId, p_idempotency_key: key, p_storage_path: path });
  let response = await apply();
  if (response.error?.code === 'P0002' && response.error.message === 'invoice_object_not_found') {
    const uploaded = await supabase.storage.from('purchase-invoices').upload(path, file, { upsert: false, contentType: mime });
    response = await apply();
    if (uploaded.error && response.error) throw new DirectPurchaseError('invoice', uploaded.error.message);
  }
  if (response.error !== null) throw new DirectPurchaseError('invoice', response.error.message);
  const r = response.data as Record<string, unknown> | null;
  if (r === null || typeof r !== 'object' || r.po_id !== poId || r.applied !== true || r.invoice_path !== path) {
    throw new DirectPurchaseError('invoice', INVOICE_UNCONFIRMED);
  }
}

/**
 * Lecture de la facture par l'EF. Un 409 `invoice_already_verified` (contrôle
 * concurrent déjà concluant) n'est pas un échec : l'état courant du bon décide,
 * relu par la RPC d'état. La réception reste gardée par le serveur.
 */
async function verifyInvoice(poId: string, key: string): Promise<{ status: InvoiceCheckStatus; verified: boolean; message: string | null }> {
  try {
    const result = await requestPoInvoiceVerification(poId, key);
    return { status: result.status, verified: result.verification.verified, message: result.message };
  } catch (e) {
    if (!(e instanceof PoInvoiceCheckError && e.code === 'invoice_already_verified')) {
      throw new DirectPurchaseError('verify', e instanceof Error ? e.message : 'The invoice could not be verified.');
    }
  }
  const { data, error } = await supabase.rpc('get_po_invoice_verification_v1', { p_po_id: poId });
  let state: PoInvoiceVerification;
  try {
    if (error !== null) throw new Error(error.message);
    state = parseVerification(data, poId);
  } catch {
    throw new DirectPurchaseError('verify', 'The invoice verification status could not be read. Retry the purchase.');
  }
  return { status: state.decisive?.status ?? 'verified', verified: state.verified, message: state.decisive?.message ?? null };
}

/** Ligne et total COURANTS du bon : une correction remplace la ligne (nouvel id). */
async function readOrder(poId: string): Promise<{ lineId: string; quantity: number; total: number }> {
  const { data, error } = await supabase
    .from('purchase_orders')
    .select('total_amount, purchase_order_items(id, quantity)')
    .eq('id', poId)
    .maybeSingle();
  if (error !== null) throw new DirectPurchaseError('lookup', error.message);
  const lines = data?.purchase_order_items ?? [];
  const line = lines.length === 1 ? lines[0] : undefined;
  const quantity = Number(line?.quantity);
  const total = Number(data?.total_amount);
  if (line === undefined || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(total)) {
    throw new DirectPurchaseError('lookup', 'PO line not found after create');
  }
  return { lineId: line.id, quantity, total };
}

export function useRecordDirectPurchase() {
  const qc = useQueryClient();
  const frozen = useRef<Readonly<DirectPurchaseArgs & { invoiceSha256: string }> | null>(null);
  const [progress, setProgress] = useState<DirectPurchaseProgress>({});
  const mutation = useMutation<DirectPurchaseResult, DirectPurchaseError, DirectPurchaseArgs>({
    mutationFn: async (input) => {
      if (frozen.current && frozen.current.idempotencyKey !== input.idempotencyKey) {
        throw new DirectPurchaseError('create', 'Resume the pending purchase before starting another.');
      }
      // Le même identifiant rejoue toujours les paramètres du premier essai,
      // facture comprise (son empreinte est figée avec eux).
      if (!frozen.current) {
        let invoiceSha256: string;
        try { invoiceSha256 = await invoiceFileDigest(input.invoice); }
        catch (e) { throw new DirectPurchaseError('invoice', (e as Error).message); }
        frozen.current = Object.freeze({ ...input, invoiceSha256 });
        setProgress({});
      }
      const args = frozen.current;
      const rpc = (supabase as unknown as { rpc: Rpc }).rpc.bind(supabase);
      const stage = (step: DirectPurchaseStep) => setProgress((current) => ({ ...current, stage: step }));

      // ── 1. Create the 1-line PO (credit terms → we control the payment) ──────
      stage('create');
      const createRes = await rpc('create_purchase_order_v4', {
        p_supplier_id: args.supplierId,
        p_items: [{
          product_id:          args.productId,
          quantity:            args.quantity,
          unit:                args.unit,
          unit_factor_to_base: args.unitFactorToBase,
          unit_cost:           args.pricePerUnit,
        }],
        p_order_date:      args.purchaseDate,
        p_payment_terms:   'credit',
        p_vat_rate:        0,
        p_notes:           args.notes ?? 'Direct purchase',
        p_idempotency_key: subKey(args.idempotencyKey, 'create'),
      });
      if (createRes.error !== null) throw new DirectPurchaseError('create', createRes.error.message);
      const po = createRes.data as { po_id: string; po_number: string; total_amount: number };
      setProgress((current) => ({ ...current, poId: po.po_id, poNumber: po.po_number }));

      // ── 2. Attach the supplier invoice ───────────────────────────────────────
      stage('invoice');
      await attachInvoice(rpc, po.po_id, args.invoice, subKey(args.idempotencyKey, 'invoice'), args.invoiceSha256);

      // ── 3. Verify it (ADR-070) — a lost response replays the same check ──────
      stage('verify');
      const check = await verifyInvoice(po.po_id, subKey(args.idempotencyKey, 'verify'));
      setProgress((current) => ({ ...current, checkStatus: check.status }));
      if (!check.verified) {
        throw new DirectPurchaseError('verify', check.message ?? 'The invoice could not be verified.',
          { poId: po.po_id, poNumber: po.po_number });
      }

      // ── 4. Re-read the PO line and total: a `corrected` check changed them ───
      stage('lookup');
      const order = await readOrder(po.po_id);

      // ── 5. Receive → GRN (DR Inventory / CR Payable JE) + purchase movement ──
      stage('receive');
      const recvRes = await rpc('receive_purchase_order_v10', {
        p_po_id:       po.po_id,
        p_received_items: [{ po_item_id: order.lineId, received_quantity: order.quantity }],
        p_idempotency_key: subKey(args.idempotencyKey, 'receive'),
      });
      if (recvRes.error !== null) throw new DirectPurchaseError('receive', recvRes.error.message);
      const grn = recvRes.data as { grn_id: string; grn_number: string };
      setProgress((current) => ({ ...current, grnId: grn.grn_id, grnNumber: grn.grn_number }));

      // ── 6. Record the payment (only when paid now) ───────────────────────────
      // Payé en entier à la saisie = le total COURANT du bon, corrigé ou non ;
      // un acompte reste l'acompte saisi, borné au total courant.
      const paidInFull = args.paymentAmount + 0.005 >= args.quantity * args.pricePerUnit;
      const amount = paidInFull ? order.total : Math.min(args.paymentAmount, order.total);
      let paymentId: string | null = null;
      if (args.paymentMethod !== null && args.paymentAmount > 0 && amount > 0) {
        stage('payment');
        const payRes = await rpc('record_po_payment_v4', {
          p_po_id:           po.po_id,
          p_amount:          amount,
          p_method:          args.paymentMethod,
          // ADR-048 : le paiement et son écriture portent le jour saisi.
          p_paid_at:         args.paymentDate,
          p_reference:       `Direct purchase ${args.purchaseDate} · paid ${args.paymentDate}`,
          p_idempotency_key: subKey(args.idempotencyKey, 'payment'),
        });
        if (payRes.error !== null) throw new DirectPurchaseError('payment', payRes.error.message);
        paymentId = (payRes.data as { payment_id: string }).payment_id;
        setProgress((current) => ({ ...current, paymentId }));
      }

      frozen.current = null;
      return {
        poId:        po.po_id,
        poNumber:    po.po_number,
        grnId:       grn.grn_id,
        grnNumber:   grn.grn_number,
        total:       order.total,
        paymentId,
        checkStatus: check.status,
      };
    },
    // La réception peut avoir réussi même si le paiement a échoué.
    onSettled: async () => {
      await Promise.all([
        invalidateStockQueries(qc),
        // La clé de la liste des bons est `PURCHASE_ORDERS_QUERY_KEY`
        // (`purchase-orders-bo`) : l'ancienne clé `purchase-orders` n'existait
        // nulle part, et la liste restait périmée après un achat direct.
        qc.invalidateQueries({ queryKey: PURCHASE_ORDERS_QUERY_KEY }),
        qc.invalidateQueries({ queryKey: PO_INVOICE_VERIFICATION_KEY }),
      ]);
    },
  });
  /**
   * Abandonne un achat arrêté au contrôle de sa facture : le bon reste tel
   * quel (« à recevoir », facture jointe) et un nouvel achat peut commencer.
   */
  function discard(): void {
    frozen.current = null;
    setProgress({});
    mutation.reset();
  }
  return { ...mutation, progress, discard };
}
