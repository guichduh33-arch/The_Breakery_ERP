// apps/backoffice/src/features/inventory/hooks/useRecordDirectPurchase.ts
//
// "Direct purchase" — an accounted stock purchase entered without first
// drafting a Purchase Order. Unlike record_incoming_stock_v2 (movement_type
// 'incoming', which does NOT feed WAC and posts NO journal entry), this routes
// through the battle-tested Purchasing money-path so the purchase is fully
// integrated:
//   1. create_purchase_order_v4  → a 1-line PO (payment_terms='credit')
//   2. receive_purchase_order → GRN ⇒ DR Inventory / CR Purchase Payable JE
//                                  + movement_type='purchase' (WAC + price trend)
//   3. record_po_payment (v3)    → DR Payable / CR Cash|Bank JE (only when paid),
//                                  dated on the payment date (ADR-048)
//
// Each step is idempotent (deterministic sub-keys derived from one base key) so
// a retry after a partial failure re-uses the same PO/GRN/payment.
//
// Accounting note: receive_purchase_order hardcodes received_date=current_date,
// so the reception JE lands on TODAY. The user's chosen purchase date is stored
// on the PO (order_date). The payment, since ADR-048, carries the chosen
// payment date (paid_at and its JE).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { supabase } from '@/lib/supabase.js';
import { invalidateStockQueries } from '../invalidateStockQueries.js';
import { PURCHASE_ORDERS_QUERY_KEY } from '@/features/purchasing/hooks/usePurchaseOrdersList.js';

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
  notes?:            string;
  /** Base idempotency key — rotate per submit, reused on retry. */
  idempotencyKey:    string;
}

export interface DirectPurchaseResult {
  poId:        string;
  poNumber:    string;
  grnId:       string;
  grnNumber:   string;
  total:       number;
  paymentId:   string | null;
}

export class DirectPurchaseError extends Error {
  constructor(public step: 'create' | 'lookup' | 'receive' | 'payment', message: string) {
    super(message);
    this.name = 'DirectPurchaseError';
  }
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

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;

export function useRecordDirectPurchase() {
  const qc = useQueryClient();
  const frozen = useRef<Readonly<DirectPurchaseArgs> | null>(null);
  const [progress, setProgress] = useState<Partial<DirectPurchaseResult>>({});
  const mutation = useMutation<DirectPurchaseResult, DirectPurchaseError, DirectPurchaseArgs>({
    mutationFn: async (input) => {
      if (frozen.current && frozen.current.idempotencyKey !== input.idempotencyKey) {
        throw new DirectPurchaseError('create', 'Resume the pending purchase before starting another.');
      }
      // Le même identifiant rejoue toujours les paramètres du premier essai.
      if (!frozen.current) {
        frozen.current = Object.freeze({ ...input });
        setProgress({});
      }
      const args = frozen.current;
      const rpc = (supabase as unknown as { rpc: Rpc }).rpc.bind(supabase);

      // ── 1. Create the 1-line PO (credit terms → we control the payment) ──────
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

      // ── 2. Look up the PO line id (needed by receive) ────────────────────────
      const { data: lineRows, error: lineErr } = await supabase
        .from('purchase_order_items')
        .select('id')
        .eq('po_id', po.po_id)
        .limit(1);
      if (lineErr !== null) throw new DirectPurchaseError('lookup', lineErr.message);
      const poItemId = lineRows?.[0]?.id;
      if (poItemId === undefined) throw new DirectPurchaseError('lookup', 'PO line not found after create');

      // ── 3. Receive → GRN (DR Inventory / CR Payable JE) + purchase movement ──
      const recvRes = await rpc('receive_purchase_order_v9', {
        p_po_id:       po.po_id,
        p_received_items: [{ po_item_id: poItemId, received_quantity: args.quantity }],
        p_idempotency_key: subKey(args.idempotencyKey, 'receive'),
      });
      if (recvRes.error !== null) throw new DirectPurchaseError('receive', recvRes.error.message);
      const grn = recvRes.data as { grn_id: string; grn_number: string };
      setProgress((current) => ({ ...current, grnId: grn.grn_id, grnNumber: grn.grn_number }));

      // ── 4. Record the payment (only when paid now) ───────────────────────────
      let paymentId: string | null = null;
      if (args.paymentMethod !== null && args.paymentAmount > 0) {
        const payRes = await rpc('record_po_payment_v3', {
          p_po_id:           po.po_id,
          p_amount:          args.paymentAmount,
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
        poId:      po.po_id,
        poNumber:  po.po_number,
        grnId:     grn.grn_id,
        grnNumber: grn.grn_number,
        total:     Number(po.total_amount),
        paymentId,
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
      ]);
    },
  });
  return { ...mutation, progress };
}
