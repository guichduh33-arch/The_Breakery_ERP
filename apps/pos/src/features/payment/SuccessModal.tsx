// apps/pos/src/features/payment/SuccessModal.tsx
import { useEffect, useRef, useState } from 'react';
import { Check, CloudOff, Printer, RotateCw } from 'lucide-react';
import { Button, Currency, FullScreenModal } from '@breakery/ui';
import { calculateTotals, lineTotalOf } from '@breakery/domain';
import type { AppliedPromotion, Cart, PaymentMethod, PaymentResultLine, Tender } from '@breakery/domain';
import { useTaxConfig } from '@/features/settings/hooks/useTaxConfig';
import { readLoyaltyConfig } from '@/features/settings/loyaltyConfigCache';
import { usePaymentStore } from '@/stores/paymentStore';
import { runReceiptJob, useReceiptJobs } from '@/services/print/receiptJobs';
import { openCashDrawer, type ReceiptPayload } from '@/services/print/printService';
import { useStationPrinters } from '@/features/cart/hooks/useStationPrinters';
import { useOrgDisplaySettings } from '@/features/settings/hooks/useOrgDisplaySettings';
import { useBusinessIdentity, type BusinessIdentity } from '@/features/settings/hooks/useBusinessIdentity';
import { useReceiptTemplate, type ReceiptTemplate } from '@/features/settings/hooks/useReceiptTemplate';
import { broadcastPaymentComplete } from '@/features/display/hooks/useCartBroadcast';
import { emitPosEvent } from '@/features/audit/emitPosEvent';
import { toast } from 'sonner';
import { claimWifiVoucher, type WifiVoucher } from './wifiVoucher';

export interface SuccessModalProps {
  outstandingDue?: number;
  amountReceived?: number;
  amountPaid?: number;
  paymentAttemptId?: string;
  open: boolean;
  orderNumber: string;
  receiptId?: string;
  /**
   * ADR-072 — id serveur de la vente, seul porteur du code Wi-Fi client. Absent
   * (vente hors ligne, tests isolés) → ticket sans ligne Wi-Fi.
   */
  orderId?: string;
  /** Server-authoritative charged total (money-path v15). */
  total: number;
  /**
   * S51 — server-authoritative tax amount (money-path v15). Consumed verbatim on
   * the receipt. Optional only so the isolated smoke tests can omit it; in
   * production PaymentTerminal always threads the server value. Falls back to the
   * client estimate at the SERVER tax rate (never the hardcoded 0.10).
   */
  taxAmount?: number;
  /** S51 — server-authoritative subtotal (money-path v15). */
  subtotal?: number;
  /** S51 — server-authoritative per-line breakdown (money-path v15). */
  lines?: PaymentResultLine[];
  changeGiven: number | null;
  pointsEarned?: number;
  /**
   * Session 37 B3 — real loyalty balance after the sale, as returned by the
   * RPC (loyalty_transactions.points_balance_after). When absent (the v10 RPC
   * envelope does not expose it — deferred to v11), the `balance_after` field
   * is OMITTED from the receipt rather than rendered as 0.
   */
  loyaltyBalanceAfter?: number;
  customerName?: string;
  cart: Cart;
  paymentMethod: PaymentMethod;
  tenders?: Tender[];
  cashReceived: number;
  cashierName: string;
  onNewOrder: () => void;
  /**
   * Session 60 (fiche 13 D1.1) — snapshot of cartStore.appliedPromotions taken
   * at checkout success (PaymentSuccessState), NOT read live from the store
   * here (parity with the other frozen success fields above). Rendered as
   * named lines on the receipt; the server envelope only exposes the
   * aggregate promotion_total.
   */
  appliedPromotions?: AppliedPromotion[];
  /**
   * Critique 2026-08-14 P1 — la vente a été mise en file offline (outbox), pas
   * confirmée par le serveur. Le principe produit n°3 interdit un écran de
   * succès identique : la variante ambre dit « recorded », jamais « successful »,
   * tant que l'écriture serveur n'existe pas.
   */
  offline?: boolean;
}

function buildReceiptPayload(
  props: SuccessModalProps,
  taxRate: number,
  taxInclusive: boolean,
  business: BusinessIdentity,
  template: ReceiptTemplate | null,
  wifi: WifiVoucher | null = null,
): ReceiptPayload {
  // S51 — the CHARGED total, tax and per-line money come from the server (v15);
  // `calculateTotals` is used ONLY for the tax-independent informational lines
  // (subtotal fallback + loyalty redemption) and the tax fallback. It runs at
  // the SERVER tax config so there is no hardcoded 0.10 left on this path.
  // ADR-064 — le bon est valorisé selon les réglages fidélité en cache.
  const derived = calculateTotals(props.cart, taxRate, taxInclusive, readLoyaltyConfig());

  // Align the server line breakdown to the non-cancelled cart lines by index —
  // the money-path processes buildOrderPayload's items (cancelled filtered) in
  // order. Fall back to a client per-line estimate when the breakdown is absent
  // or its length doesn't match (defensive — never throw on the receipt).
  const charged = props.cart.items.filter((i) => !i.is_cancelled);
  const serverLines = props.lines;
  const useServerLines = serverLines?.length === charged.length;

  const itemsTotal = props.subtotal
    ?? (useServerLines
      ? serverLines.reduce((sum, l) => sum + l.line_subtotal, 0)
      : derived.subtotal);

  // Session 60 (fiche 13 D1.1) — named promo lines for the printed receipt.
  // Drop non-positive amounts UNLESS the promo is a free_product gift (amount
  // is legitimately 0 there — labelled explicitly so the bridge never renders
  // a bare "−Rp 0" line).
  const promoLines = (props.appliedPromotions ?? [])
    .filter((ap) => ap.amount > 0 || ap.type === 'free_product')
    .map((ap) => ({
      name: ap.type === 'free_product' ? `${ap.name} (free item)` : ap.name,
      amount: ap.amount,
    }));
  const promotionTotal = promoLines.reduce((sum, p) => sum + p.amount, 0);

  return {
    // Settings §6.A — identity comes from business_config (name/fiscal_address/
    // phone/npwp); the print bridge prints an NPWP line when tax_id is present.
    business: {
      name: business.name,
      address: business.address,
      ...(business.phone ? { phone: business.phone } : {}),
      ...(business.taxId ? { tax_id: business.taxId } : {}),
    },
    order: {
      ...(props.receiptId ? { id: props.receiptId } : {}),
      order_number: props.orderNumber,
      created_at: new Date().toISOString(),
      cashier_name: props.cashierName,
      order_type: props.cart.order_type === 'dine_in' ? 'dine_in' : 'take_out',
    },
    ...(props.customerName ? { customer: { name: props.customerName } } : {}),
    items: charged.map((item, idx) => {
      const sl = item.server_id ? serverLines?.find((line) => line.line_id === item.server_id)
        : useServerLines ? serverLines[idx] : undefined;
      // Critique 2026-08-29 P1 — repli client aligné sur lineTotalOf (combos
      // ADR-017 + arrondi roundIdr), la formule que calculateTotals facture.
      const clientLineTotal = lineTotalOf(item);
      return {
        name: item.name,
        quantity: item.quantity,
        unit_price: sl ? sl.unit_price : item.unit_price,
        ...(item.modifiers.length > 0 ? {
          modifiers: item.modifiers.map((m) => ({ label: m.option_label, price_adjustment: m.price_adjustment })),
        } : {}),
        line_total: sl ? sl.line_total : Math.max(0, clientLineTotal - (item.discount?.amount ?? 0)),
      };
    }),
    ...(promoLines.length > 0 ? { promotions: promoLines } : {}),
    totals: {
      items_total: itemsTotal,
      redemption_amount: derived.redemption_amount,
      // Server-authoritative charged total + tax (v15). Tax falls back to the
      // client estimate at the server rate only when omitted (legacy/tests).
      total: props.total,
      tax_amount: props.taxAmount ?? derived.tax_amount,
      ...(promoLines.length > 0 ? { promotion_total: promotionTotal } : {}),
    },
    payment: {
      method: props.paymentMethod,
      amount: props.amountReceived ?? (props.outstandingDue === undefined ? props.total : 0),
      ...(props.paymentMethod === 'cash' && (props.amountReceived ?? (props.outstandingDue === undefined ? props.total : 0)) > 0
        ? { cash_received: props.cashReceived, change_given: props.changeGiven ?? 0 }
        : {}),
    },
    ...(props.outstandingDue !== undefined ? { outstanding_due: props.outstandingDue } : {}),
    ...(props.tenders && props.tenders.length > 1 ? { payments: props.tenders } : {}),
    ...(props.pointsEarned && props.pointsEarned > 0 ? {
      loyalty: {
        points_earned: props.pointsEarned,
        // Only include balance_after when the caller provides the real value.
        // Omitting it (rather than rendering 0) avoids misleading the customer
        // until the v11 RPC exposes loyalty_transactions.points_balance_after.
        ...(props.loyaltyBalanceAfter !== undefined
          ? { balance_after: props.loyaltyBalanceAfter }
          : {}),
      },
    } : {}),
    // Settings §6.A — footer/header/QR come from the default receipt template
    // (receipt_templates, edited in BO Settings); built-in fallback preserved.
    // (The editor normalizes an emptied footer to null, so ?? covers it.)
    footer: template?.footer ?? 'Thank you!',
    ...(template && (template.header || template.show_qr)
      ? {
          template: {
            ...(template.header ? { header: template.header } : {}),
            ...(template.show_qr ? { show_qr: true } : {}),
          },
        }
      : {}),
    // ADR-072 — code Wi-Fi client réservé pour cette vente (même code à la réimpression).
    ...(wifi ? { wifi } : {}),
  };
}

export function SuccessModal(props: SuccessModalProps) {
  const { open, orderNumber, total, changeGiven, pointsEarned, customerName, onNewOrder, paymentMethod } = props;
  const { taxRate, taxInclusive } = useTaxConfig();
  const [isPrinting, setIsPrinting] = useState(false);
  // Guards the mount-effect side effects (toast) against firing after the modal
  // has unmounted — e.g. the cashier hits "New Order" before the print/drawer
  // bridge responds. Firing a toast on a dead component is wrong in prod and
  // also leaks across test boundaries under load.
  const mountedRef = useRef(true);
  // S72 audit — first receipt print vs. subsequent reprints. The auto-print
  // effect and the manual Print button both call handlePrint; the first pass is
  // `receipt_printed`, every later pass `receipt_reprinted`.
  const receiptKey = props.paymentAttemptId ?? props.receiptId ?? orderNumber;
  const receiptJob = useReceiptJobs((s) => s.jobs.find((job) => job.id === receiptKey));
  const { data: printers } = useStationPrinters();
  const cashierPrinter = printers?.get('cashier');
  const { autoPrint, autoOpenDrawer, isLoading: orgSettingsLoading } = useOrgDisplaySettings();
  // Identity for the receipt header — degrades to the built-in default while
  // loading / on error, mirroring the org toggles above (never blocks printing).
  const { isLoading: identityLoading, ...businessIdentity } = useBusinessIdentity();
  // Default receipt template (header/footer/QR) — same degradation contract.
  const { template: receiptTemplate, isLoading: templateLoading } = useReceiptTemplate();
  // S73 Lot 2 review fix — the org toggles are now an ASYNC read (they were a
  // synchronous localStorage read before). This modal mounts fresh right after
  // a sale, so on the first sale of a session the query may still be loading;
  // firing the effect at that instant would use the built-in DEFAULTS
  // (true/true) and ignore an org that disabled auto-open-drawer as a fraud
  // control. Gate the fire-once effect on resolution instead: wait for
  // `isLoading` to clear (resolved OR errored — an error also clears it, so a
  // dead config read still degrades to DEFAULTS and never blocks the
  // encaissement), then fire exactly once.
  const firedRef = useRef(false);

  async function handlePrint() {
    setIsPrinting(true);
    const isReprint = useReceiptJobs.getState().jobs.some((job) => job.id === receiptKey);
    // ADR-072 — une vente payée et confirmée par le serveur porte un code Wi-Fi.
    const wifi = props.offline || props.outstandingDue !== undefined ? null : await claimWifiVoucher(props.orderId);
    const payload = buildReceiptPayload(props, taxRate, taxInclusive, businessIdentity, receiptTemplate, wifi);
    const result = await runReceiptJob(payload, cashierPrinter, props.paymentAttemptId);
    // S72 audit — journal every receipt print (reprints are a fraud signal).
    emitPosEvent(isReprint ? 'receipt_reprinted' : 'receipt_printed', {
      order_number_snap: orderNumber,
      payload: { printed: result.success },
    });
    if (!result.success) {
      toast.warning('Receipt confirmation unavailable — check Printing before reprinting');
    }
    setIsPrinting(false);
  }

  // S57 C-D4 — confirm the sale on the customer display (thank-you + change to
  // collect). Emitted here so it fires for every tender path (fast-path AND
  // split), since this modal renders after any successful checkout.
  // Split-brand redesign — also carries tax included, the customer's name and
  // the loyalty outcome so the display mirrors the receipt's payment details.
  useEffect(() => {
    if (!open || props.outstandingDue !== undefined) return;
    broadcastPaymentComplete({
      total,
      change: changeGiven,
      method: paymentMethod,
      // Server-authoritative tax (money-path); falls back to the client
      // estimate at the server config, mirroring buildReceiptPayload.
      tax_amount: props.taxAmount ?? calculateTotals(props.cart, taxRate, taxInclusive, readLoyaltyConfig()).tax_amount,
      tax_inclusive: taxInclusive,
      customer_name: customerName ?? null,
      points_earned: pointsEarned !== undefined && pointsEarned > 0 ? pointsEarned : null,
      loyalty_balance_after: props.loyaltyBalanceAfter ?? null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once per success; the extra fields are frozen success props
  }, [open, total, changeGiven, paymentMethod]);

  useEffect(() => {
    mountedRef.current = true;
    // Gate on BOTH async config reads (org toggles + identity): auto-printing
    // before the identity resolves would stamp the fallback header on the first
    // receipt of the session. Both queries settle on error too (retry: 1), so a
    // dead config read still degrades to defaults and never blocks the drawer.
    if (!open || orgSettingsLoading || identityLoading || templateLoading || firedRef.current) {
      return () => { mountedRef.current = false; };
    }
    firedRef.current = true;
    try {
      if (!usePaymentStore.getState().claimSuccessEffects()) return;
    } catch {
      toast.warning('Automatic printing paused — saved payment could not be updated. Use Reprint after checking the printer.');
      return;
    }
    void (async () => {
      // S72 audit P1: only physically open the drawer when cash is actually
      // involved — a pure card/QRIS payment must NOT pop the till (open drawer =
      // theft window + needless wear). changeGiven > 0 also catches a split that
      // includes a cash tender even when paymentMethod (first tender only) isn't
      // 'cash'. Previously the call was gated solely on the autoOpenDrawer
      // setting, so every card/QRIS sale opened the drawer.
      const needsDrawer = (props.amountReceived ?? (props.outstandingDue === undefined ? props.total : 0)) > 0 && (props.tenders?.some((t) => t.method === 'cash') ?? (props.paymentMethod === 'cash' || (props.changeGiven ?? 0) > 0));
      const drawerTask = autoOpenDrawer && needsDrawer
        ? openCashDrawer()
        : Promise.resolve({ success: true } as const);
      const printTask = autoPrint && !useReceiptJobs.getState().jobs.some((job) => job.id === receiptKey) ? handlePrint() : Promise.resolve();
      const [drawer] = await Promise.all([drawerTask, printTask]);
      // S72 audit — journal the till kick on a sale (fraud signal: a cash sale
      // that opens the drawer). Emitted for the attempt; `opened` records whether
      // the hardware confirmed. Fire-and-forget, never blocks the flow.
      if (autoOpenDrawer && needsDrawer) {
        emitPosEvent('cash_drawer_opened', {
          order_number_snap: orderNumber,
          amount: changeGiven ?? 0,
          payload: { trigger: 'sale', method: paymentMethod, opened: drawer.success },
        });
      }
      if (!mountedRef.current) return;
      // Only warn when we actually attempted to open it for a cash sale.
      if (autoOpenDrawer && needsDrawer && !drawer.success) {
        toast.warning('Cash drawer did not open — please open it manually');
      }
    })();
    return () => { mountedRef.current = false; };
  }, [open, orgSettingsLoading, identityLoading, templateLoading, autoPrint, autoOpenDrawer]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <FullScreenModal
      open={open}
      onOpenChange={() => { /* must click action */ }}
      accessibleTitle={props.outstandingDue !== undefined ? 'Outstanding saved' : props.offline ? 'Payment recorded offline' : 'Payment successful'}
    >
      <div
        className="m-auto bg-bg-overlay rounded-xl p-8 max-w-md w-full shadow-modal text-center space-y-6 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:duration-300"
        data-testid="receipt-success"
      >
        <div className="grid place-items-center">
          <div
            className={`h-16 w-16 rounded-full border-2 grid place-items-center motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-500 ${
              props.offline ? 'bg-warning-soft border-warning' : 'bg-success-soft border-green'
            }`}
          >
            {props.offline
              ? <CloudOff className="h-8 w-8 text-warning" strokeWidth={2.5} aria-hidden />
              : <Check className="h-8 w-8 text-green" strokeWidth={3} aria-hidden />}
          </div>
        </div>
        <div className="space-y-1">
          <h2 className="font-bold text-2xl">{props.outstandingDue !== undefined ? 'Outstanding saved' : props.offline ? 'Payment recorded' : 'Payment successful!'}</h2>
          {props.offline ? (
            <p className="text-warning text-sm" data-testid="success-offline-note">
              Offline — will sync when the connection returns · {orderNumber}
            </p>
          ) : (
            <p className="text-text-secondary text-sm">{props.outstandingDue !== undefined ? 'Payment due' : 'Order completed'} · {orderNumber}</p>
          )}
          {customerName && <p className="text-text-secondary text-xs">{customerName}</p>}
        </div>
        <div className="space-y-4">
          {/* Change to give — the #1 operational number on this screen (cashier
              reads it to hand back cash). Hero treatment when there's change due;
              omitted entirely for card/QRIS where changeGiven is null/0. */}
          {changeGiven !== null && changeGiven > 0 && (
            <div
              className="rounded-lg border border-gold bg-gold-soft px-4 py-4"
              data-testid="success-change-block"
            >
              <div className="text-xs uppercase tracking-widest text-text-secondary mb-1">
                Change to give
              </div>
              <Currency
                amount={changeGiven}
                emphasis="gold"
                className="block font-mono tabular-nums text-4xl font-bold tracking-tight"
              />
            </div>
          )}
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-text-secondary">Total</span>
              <Currency amount={total} emphasis="gold" />
            </div>
            {props.amountReceived !== undefined && <>
              <div className="flex justify-between text-sm"><span>Received now</span><Currency amount={props.amountReceived} /></div>
              <div className="flex justify-between text-sm"><span>Paid to date</span><Currency amount={props.amountPaid ?? 0} /></div>
              <div className="flex justify-between text-sm"><span>Outstanding</span><Currency amount={props.outstandingDue ?? 0} /></div>
            </>}
            {pointsEarned !== undefined && pointsEarned > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-text-secondary">Points earned</span>
                <span className="font-mono text-gold font-semibold">+{pointsEarned} pts</span>
              </div>
            )}
          </div>
        </div>
        {receiptJob && <p role="status" className={receiptJob.status === 'confirmed' ? 'text-text-secondary text-sm' : 'text-gold text-sm'}>
          {receiptJob.status === 'confirmed' ? 'Receipt acknowledged by printer' : 'Receipt printing to verify'}
        </p>}
        <div className="flex gap-3">
          <Button
            variant="secondary"
            size="lg"
            className="flex-1"
            onClick={() => { void handlePrint(); }}
            disabled={isPrinting}
          >
            <Printer className="h-4 w-4 mr-2" aria-hidden /> Reprint
          </Button>
          <Button variant="gold" size="lg" className="flex-1" onClick={onNewOrder}>
            <RotateCw className="h-4 w-4 mr-2" aria-hidden /> New Order
          </Button>
        </div>
      </div>
    </FullScreenModal>
  );
}
