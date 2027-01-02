// apps/pos/src/features/cart/ActiveOrderPanel.tsx
//
// Active Order panel — DISPLAY ONLY (cart redesign).
//
// All action buttons (Send to Kitchen, Checkout, Hold, Print Bill, Discount,
// Customer, Table, Clear/Void, Held Orders…) now live in the global
// <BottomActionBar> rendered by the POS shell. This panel renders:
//   - header  : "Order #NEW" + compact service-type tabs + condensed
//               table / customer info (read-only here ; edited from the bar).
//   - list    : the cart lines (delete-first rows), scrollable, fills height.
//   - footer  : subtotal / promotions / tax / TOTAL — no buttons.
//
// The promotion orchestrator + realtime + customer-display mirror stay anchored
// here (single source of truth for promo sync), and the per-line cancel flow
// (tablet pickups) remains because it is triggered from the rows themselves.

import { useCallback, useState, type JSX } from 'react';
import { MapPin, ShoppingBag, User, X } from 'lucide-react';
import { toast } from 'sonner';
import { DiscountModal, PinVerificationModal, SectionLabel, cn } from '@breakery/ui';
import { formatIdr } from '@breakery/utils';
import { calculateCartTotals } from '@breakery/domain';
import type { CartItem, OrderType } from '@breakery/domain';
import { useCartStore } from '@/stores/cartStore';
import { useTaxConfig } from '@/features/settings/hooks/useTaxConfig';
import { usePOSPresets } from '@/features/settings/hooks/usePOSPresets';
import { useApplyLineDiscount, lineDiscountBase } from '@/features/discounts/hooks/useApplyLineDiscount';
import { LoyaltyPointsLine } from '@/features/loyalty/components/LoyaltyPointsLine';
import { useLoyaltyPreview } from '@/features/loyalty/hooks/useLoyaltyPreview';
import { useLoyaltyConfig } from '@/features/settings/hooks/useLoyaltyConfig';
import { PromotionsList } from '@/features/promotions/components/PromotionsList';
import { CartLineRow } from './CartLineRow';
import { CustomerBadge } from './CustomerBadge';
import { CancelItemModal } from './CancelItemModal';
import { QtyEditModal } from './QtyEditModal';
import { useCancelOrderItem } from './hooks/useCancelOrderItem';
import { canAddCounterExtra } from './hooks/useAddCounterExtras';
import { CounterExtraPicker } from './CounterExtraPicker';

// cancel-item EF error codes → actionable, English messages. The EF redacts
// the underlying RPC message (ADR-013 D15/M5 — no raw DB text to the client),
// so `check_violation` covers several distinct RPC guards (already served,
// already cancelled, waste declaration missing/out of range) that the client
// cannot tell apart; the message below names the likely causes and the
// recovery step (ask a manager to check the order) instead of echoing the code.
const CANCEL_ERROR_MESSAGES: Record<string, string> = {
  wrong_pin: 'Wrong manager PIN — try again.',
  invalid_pin_format: 'Enter a 6-digit manager PIN.',
  check_violation:
    'Cannot cancel — item may already be served or cancelled, or needs a waste declaration. Ask a manager to check the order.',
  not_found: 'Item not found — it may have already been removed. Refresh and try again.',
  permission_denied: "This manager PIN can't authorize cancellations.",
  reason_too_short: 'Reason must be at least 3 characters.',
  invalid_waste_qty: 'Waste quantity is out of range for this line.',
  not_authenticated: 'Session expired — sign in again.',
  internal_error: 'Server error — try again in a moment.',
};

function cancelErrorMessage(code: string): string {
  return CANCEL_ERROR_MESSAGES[code] ?? 'Could not cancel this item — try again or ask a manager.';
}

interface ActiveOrderPanelProps {
  /** Kept for POS-shell wiring compatibility (the attach trigger lives in the bar). */
  onOpenCustomerSearch?: () => void;
  onDetachCustomer?: () => void;
}

const SERVICE_TABS: { value: OrderType; label: string }[] = [
  { value: 'dine_in', label: 'Dine-In' },
  { value: 'take_out', label: 'Take-Out' },
  { value: 'delivery', label: 'Delivery' },
];

function orderLabel(number: string | null): string {
  return number ?? '#NEW';
}

export function ActiveOrderPanel({ onDetachCustomer }: ActiveOrderPanelProps): JSX.Element {
  const orderNumber = useCartStore((s) => s.orderNumber);
  // ── store reads ──────────────────────────────────────────────────────────
  const cart = useCartStore((s) => s.cart);
  const lockedIds = useCartStore((s) => s.lockedItemIds);
  const attachedCustomer = useCartStore((s) => s.attachedCustomer);
  const pickedUpOrderId = useCartStore((s) => s.pickedUpOrderId);
  const offlineOrder = useCartStore((s) => s.offlineOrder);
  const detachCustomer = useCartStore((s) => s.detachCustomer);
  const update = useCartStore((s) => s.update);
  const remove = useCartStore((s) => s.remove);
  const restoreLine = useCartStore((s) => s.restoreLine);
  const setOrderType = useCartStore((s) => s.setOrderType);
  const setCartDiscount = useCartStore((s) => s.setCartDiscount);
  const setRedeemPoints = useCartStore((s) => s.setRedeemPoints);
  const appliedPromotions = useCartStore((s) => s.appliedPromotions);

  // Tax estimated at the SERVER config (useTaxConfig: rate + inclusive mode) —
  // the money-path RPC charges this same split; no hardcoded 0.10 on the
  // encaissement path. Also feeds the customer-display mirror's tax line.
  const { taxRate, taxInclusive } = useTaxConfig();
  const loyaltyConfig = useLoyaltyConfig();
  const loyaltyPreview = useLoyaltyPreview();

  // ── orchestrators anchored here (single source of truth) ─────────────────

  // ── per-line cancel (tablet pickups) ─────────────────────────────────────
  const [cancelTarget, setCancelTarget] = useState<CartItem | null>(null);
  const cancelMutation = useCancelOrderItem();

  // ── ADR-076 — « + Extra » on a line already sent (saved order only) ──────
  const [extraTarget, setExtraTarget] = useState<CartItem | null>(null);
  const closeExtraPicker = useCallback(() => setExtraTarget(null), []);

  // ── per-line quantity edit (Numpad) ──────────────────────────────────────
  const [qtyTarget, setQtyTarget] = useState<CartItem | null>(null);

  // Remove with a 5s undo toast — no blocking confirm on this frequent gesture
  // (cart redesign v2, point #5). Snapshots the line + its index so "Annuler"
  // re-inserts it exactly where it was.
  function removeWithUndo(target: CartItem): void {
    const index = cart.items.findIndex((i) => i.id === target.id);
    const before = cart;
    remove(target.id);
    toast(`${target.name} removed`, {
      duration: 5000,
      action: {
        label: 'Undo',
        onClick: () => restoreLine(target, index < 0 ? 0 : index, before),
      },
    });
  }

  // Apply a Numpad-entered quantity; 0 routes to the same undo-safe removal.
  function applyQty(target: CartItem, qty: number): void {
    if (qty <= 0) {
      removeWithUndo(target);
      return;
    }
    update(target.id, qty);
  }

  // ── per-line discount (manager-PIN gated above threshold) ────────────────
  const lineDiscount = useApplyLineDiscount();
  const { presets: posPresets } = usePOSPresets();

  // ── totals — ADR-013 D11 : ordre canonique dans le domaine ───────────────
  // La promo vit dans `cart.promotionTotal` (écrit par setAppliedPromotions) ;
  // calculateCartTotals applique items → promo → redemption → remise → taxe et le
  // split PB1 une seule fois. Plus aucun post-traitement ici.
  const baseTotals = calculateCartTotals(cart, taxRate, taxInclusive, loyaltyConfig);
  const { tax_amount, total } = baseTotals;

  const isEmpty = cart.items.length === 0;
  const pickedUp = Boolean(pickedUpOrderId);

  return (
    <aside
      aria-label="Active order"
      className="w-full min-h-0 shrink-0 bg-bg-elevated border-l border-border-subtle flex flex-col h-full max-[899px]:border-l-0"
    >
      {/* Header ──────────────────────────────────────────────────────────── */}
      {/* Critique 2026-08-23 (P2) — shrink-0 : sans lui, sous contrainte de
          hauteur, le header se comprimait et sa dernière ligne (« Walk-in »)
          finissait peinte SOUS la barre d'actions z-50 du shell (occlusion
          100 % relevée à l'overlay). Seule la liste, scrollable, se comprime. */}
      <header className="shrink-0 px-4 pt-4 pb-3 border-b border-border-subtle space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-bold uppercase tracking-widest text-sm text-text-primary">
              Order
            </span>
            <span className="font-bold text-base text-gold">
              {orderLabel(orderNumber)}
            </span>
          </div>
        </div>

        {/* Service-type tabs — frequent rush action: 44px touch targets on a
            dedicated full-width row (was h-7/10px inline, below the 44px floor).
            Critique run 4 lot 2 (harden) — tablist promettait les flèches ;
            boutons à bascule aria-pressed, honnêtes au clavier. */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-bg-input rounded-md" role="group" aria-label="Service type">
          {SERVICE_TABS.map((tab) => {
            const active = cart.order_type === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                aria-pressed={active}
                onClick={() => setOrderType(tab.value)}
                className={cn(
                  'h-11 rounded text-sm font-semibold uppercase tracking-wide transition-colors',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gold',
                  active
                    ? 'bg-gold-soft text-gold border border-gold'
                    : 'text-text-muted hover:text-text-primary',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Condensed order info — read-only (edited from the bottom bar) */}
        {attachedCustomer ? (
          <CustomerBadge customer={attachedCustomer} onDetach={onDetachCustomer ?? detachCustomer} />
        ) : (
          <div className="flex items-center gap-2 text-sm text-text-secondary">
            {cart.order_type === 'dine_in' && (
              <>
                {/* Fiche 02 D2.5 — dine-in requires a table: missing state reads
                    as a warning, not a neutral fact (fire/checkout will block). */}
                {cart.tableNumber ? (
                  <span className="flex items-center gap-1">
                    <MapPin className="h-4 w-4" aria-hidden />
                    Table {cart.tableNumber}
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-amber-warn font-semibold">
                    <MapPin className="h-4 w-4" aria-hidden />
                    Table required
                  </span>
                )}
                <span className="text-border-subtle" aria-hidden>•</span>
              </>
            )}
            <span className="flex items-center gap-1">
              <User className="h-4 w-4" aria-hidden />
              Walk-in
            </span>
          </div>
        )}
      </header>

      {/* Items list ──────────────────────────────────────────────────────── */}
      {/* Audit 2026-08-24 (a11y P2) — ul/li : le lecteur d'écran annonce
          « liste, N éléments » et navigue par article, comme le KDS et
          l'historique le font déjà. */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3" data-testid="cart-items">
        {isEmpty ? (
          <EmptyBagState />
        ) : (
          <ul className="space-y-2">
            {cart.items.map((item) => (
              <li key={item.id}>
                <CartLineRow
                  item={item}
                  locked={lockedIds.includes(item.id)}
                  onChangeQty={(q) => update(item.id, q)}
                  onEditQty={(it) => setQtyTarget(it)}
                  onRemove={() => removeWithUndo(item)}
                  onApplyLineDiscount={lineDiscount.openForItem}
                  {...(pickedUp ? { onRequestCancel: (it) => setCancelTarget(it) } : {})}
                  {...(pickedUp && !offlineOrder && canAddCounterExtra(item, lockedIds.includes(item.id))
                    ? { onAddExtra: (it) => setExtraTarget(it) }
                    : {})}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Totals footer — no buttons ──────────────────────────────────────── */}
      {!isEmpty && (
        <footer className="shrink-0 px-4 py-3 border-t border-border-subtle space-y-1 bg-bg-elevated">
          {loyaltyPreview && <LoyaltyPointsLine preview={loyaltyPreview} />}

          <div className="flex items-center justify-between text-xs text-text-muted">
            <span className="uppercase tracking-wide">Subtotal</span>
            <span className="font-mono tabular-nums">{formatIdr(baseTotals.subtotal)}</span>
          </div>

          {appliedPromotions.length > 0 && (
            <div className="text-xs text-red-as-text">
              <PromotionsList applied={appliedPromotions} />
            </div>
          )}

          {baseTotals.redemption_amount > 0 && (
            <div className="flex items-center justify-between text-xs text-red-as-text">
              <span className="uppercase tracking-wide">
                Loyalty voucher ({cart.loyaltyPointsToRedeem ?? 0} pts)
              </span>
              <span className="ml-auto font-mono tabular-nums">-{formatIdr(baseTotals.redemption_amount)}</span>
              <button
                type="button"
                onClick={() => setRedeemPoints(0)}
                aria-label="Remove loyalty voucher"
                className="h-11 w-11 shrink-0 grid place-items-center rounded-md text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gold"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          )}

          {cart.cartDiscount && (
            <div className="flex items-center justify-between text-xs text-red-as-text">
              <span className="uppercase tracking-wide">
                Discount ({cart.cartDiscount.type === 'percentage' ? `${cart.cartDiscount.value}%` : 'fixed'})
              </span>
              <span className="ml-auto font-mono tabular-nums">-{formatIdr(cart.cartDiscount.amount)}</span>
              <button
                type="button"
                onClick={() => setCartDiscount(null)}
                aria-label="Remove order discount"
                className="h-11 w-11 shrink-0 grid place-items-center rounded-md text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gold"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between text-xs text-text-muted">
            <span className="uppercase tracking-wide">
              {taxInclusive ? 'Tax Included' : 'Tax'} ({Math.round(taxRate * 100)}%)
            </span>
            <span className="font-mono tabular-nums">{formatIdr(tax_amount)}</span>
          </div>

          <div className="flex items-baseline justify-between pt-2.5 mt-1 border-t border-border-subtle">
            <span className="font-bold uppercase tracking-widest text-sm text-text-primary">
              Total
            </span>
            <span
              key={total}
              className="font-mono tabular-nums text-3xl font-bold tracking-tight text-gold motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:fade-in-0 motion-safe:duration-200"
            >
              {formatIdr(total)}
            </span>
          </div>
        </footer>
      )}

      {/* Per-line cancel (tablet pickup) ─────────────────────────────────── */}
      {cancelTarget && (
        <CancelItemModal
          open={Boolean(cancelTarget)}
          itemName={cancelTarget.name}
          itemQty={cancelTarget.quantity}
          locked={lockedIds.includes(cancelTarget.id)}
          onClose={() => setCancelTarget(null)}
          isPending={cancelMutation.isPending}
          onSubmit={async ({ reason, managerPin, idempotencyKey, wasteQty }) => {
            try {
              await cancelMutation.mutateAsync({
                orderItemId: cancelTarget.id,
                reason,
                managerPin,
                idempotencyKey,
                ...(wasteQty !== undefined ? { wasteQty } : {}),
              });
              toast.success(`${cancelTarget.name} cancelled`);
            } catch (err: unknown) {
              const e = err as { details?: { error?: string }; status?: number };
              const code = e.details?.error ?? 'cancel_failed';
              toast.error(cancelErrorMessage(code));
              throw err;
            }
          }}
        />
      )}

      {/* ADR-076 — extras on a sent line (triggered from the row's + Extra) ── */}
      {extraTarget && pickedUpOrderId && (
        <CounterExtraPicker item={extraTarget} orderId={pickedUpOrderId} onClose={closeExtraPicker} />
      )}

      {/* Per-line quantity edit (triggered from the qty chip on each row) ─── */}
      {qtyTarget && (
        <QtyEditModal
          open={Boolean(qtyTarget)}
          itemName={qtyTarget.name}
          currentQty={qtyTarget.quantity}
          onClose={() => setQtyTarget(null)}
          onConfirm={(qty) => applyQty(qtyTarget, qty)}
        />
      )}

      {/* Per-line discount (triggered from the Tag button on each row) ────── */}
      {lineDiscount.targetItem && (
        <DiscountModal
          open={Boolean(lineDiscount.targetItem)}
          onClose={lineDiscount.closeDiscountModal}
          onConfirm={lineDiscount.onConfirm}
          {...(lineDiscount.targetItem.discount ? { onRemove: lineDiscount.onRemove } : {})}
          base={lineDiscountBase(lineDiscount.targetItem)}
          onRequireAuthorization={lineDiscount.onRequireAuthorization}
          presets={posPresets.discountPresets}
        />
      )}
      <PinVerificationModal
        open={lineDiscount.pinModalOpen}
        onClose={lineDiscount.onPinClose}
        onVerified={lineDiscount.onPinVerified}
        verifyFn={lineDiscount.verifyFn}
      />
    </aside>
  );
}

function EmptyBagState(): JSX.Element {
  return (
    <div className="h-full grid place-items-center px-6">
      <div className="text-center space-y-3 max-w-[220px]">
        <div className="mx-auto h-16 w-16 rounded-full bg-bg-overlay grid place-items-center">
          <ShoppingBag className="h-8 w-8 text-text-muted" aria-hidden />
        </div>
        <SectionLabel size="sm" className="text-text-secondary block">
          Empty Bag
        </SectionLabel>
        <p className="text-xs text-text-muted">Select products to begin</p>
      </div>
    </div>
  );
}
