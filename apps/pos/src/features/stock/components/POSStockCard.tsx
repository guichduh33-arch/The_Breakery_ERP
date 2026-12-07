// apps/pos/src/features/stock/components/POSStockCard.tsx
//
// Session 14 — Phase 2.D — Single product card in the POS "Stock vitrine" grid.
// Session 72 — audit fixes: 56px touch targets, unit-derived quick-add chips,
//   full FR copy, readable threshold label. Shared logic in useStockQuickEntry.
//
// ADR-058 (spécification 058x, section 9) — la carte n'affiche plus aucune
// quantité de vitrine ni d'état « épuisé / bas » : la vente d'un produit de
// vitrine n'est plus bloquée, et le personnel ne voit pas le compteur. La mise
// en vitrine n'est proposée que pour un produit alimenté à la main
// (`display_feed = 'manual'`) : la production alimente déjà les autres.
//
// Quick entry: stepper (- / +) + numeric input + unit-aware +N chips.
// Submits via the parent's callbacks. The card itself only knows about local
// pending qty (via useStockQuickEntry) and triggers upward.

import { type JSX } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@breakery/ui';
import type { POSStockProductRow } from '../hooks/usePOSStockProducts';
import { useStockQuickEntry } from '../hooks/useStockQuickEntry';
import { StockGestureModals } from './StockGestureModals';
import { isDisplayQuantity } from '../quantity';
import { displayFeedLabel } from '../displayFeed';
import type { WasteChoice } from '../wasteReasons';

export interface POSStockCardProps {
  product: POSStockProductRow;
  isReceiving: boolean;
  retryPending?: boolean;
  onReceive?: ((qty: number) => Promise<boolean>) | undefined;
  /** Closure gestures (display-stock isolation). Optional — gated by display.manage upstream. */
  onReturnToKitchen?: ((qty: number) => Promise<boolean>) | undefined;
  onWaste?: ((qty: number, choice: WasteChoice) => Promise<boolean>) | undefined;
  onAdjust?: ((newQty: number, reason: string) => Promise<boolean>) | undefined;
}

export function POSStockCard({
  product,
  isReceiving,
  retryPending = false,
  onReceive,
  onReturnToKitchen,
  onWaste,
  onAdjust,
}: POSStockCardProps): JSX.Element {
  const entry = useStockQuickEntry(product, { onReceive, onReturnToKitchen, onWaste, onAdjust });
  const { qty, increments } = entry;

  const busy = isReceiving || retryPending;
  const disabled = busy || !onReceive;
  const hasEntry = Boolean(onReceive ?? onReturnToKitchen);
  const hasClosure = Boolean(onReturnToKitchen ?? onWaste ?? onAdjust);

  return (
    <div
      data-testid={`pos-stock-card-${product.sku}`}
      className="flex flex-col gap-3 rounded-lg border-2 border-border-subtle bg-bg-elevated p-4"
    >
      {/* Header — image + name + sku */}
      <div className="flex items-start gap-3">
        <div
          aria-hidden
          className="h-12 w-12 shrink-0 rounded-md bg-bg-overlay overflow-hidden border border-border-subtle"
        >
          {product.image_url ? (
            <img
              src={product.image_url}
              alt=""
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full grid place-items-center text-text-muted text-xs">
              {product.name.charAt(0)}
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-text-primary truncate">{product.name}</div>
          <div className="text-xs uppercase tracking-widest text-text-muted">{product.sku}</div>
        </div>
      </div>

      {/* Feed + unit label */}
      <div className="flex items-center justify-between text-xs text-text-secondary">
        <span>{displayFeedLabel(product)}</span>
        <span>{product.unit}</span>
      </div>

      {/* Stepper row — 56px touch targets (h-touch-comfy) */}
      {hasEntry && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Decrease"
            onClick={() => entry.bump(-1)}
            disabled={busy}
            className="h-touch-comfy w-touch-comfy shrink-0 inline-flex items-center justify-center rounded-md border border-border-subtle hover:bg-bg-overlay disabled:opacity-50 transition-colors"
          >
            <Minus className="h-5 w-5" aria-hidden />
          </button>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            disabled={busy}
            min={0}
            value={qty}
            onChange={(e) => entry.setQty(Number(e.target.value) || 0)}
            aria-label={`Enter quantity for ${product.name}`}
            className="h-touch-comfy flex-1 min-w-0 rounded-md border border-border-subtle bg-bg-base px-2 text-center text-lg tabular-nums focus:outline focus:outline-2 focus:outline-gold min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
          />
          <button
            type="button"
            aria-label="Increase"
            onClick={() => entry.bump(1)}
            disabled={busy}
            className="h-touch-comfy w-touch-comfy shrink-0 inline-flex items-center justify-center rounded-md border border-border-subtle hover:bg-bg-overlay disabled:opacity-50 transition-colors"
          >
            <Plus className="h-5 w-5" aria-hidden />
          </button>
        </div>
      )}

      {/* Unit-aware quick-add chips — own row, 44px targets */}
      {onReceive && <>
        <div className="flex items-center gap-2">
          {increments.map((n) => (
            <PresetChip
              key={n}
              label={`+${n}`}
              onClick={() => { void entry.submitPreset(n); }}
              disabled={disabled}
            />
          ))}
        </div>

        {qty > 0 ? (
          <Button variant="primary" size="md" onClick={() => { void entry.submitReceive(); }} disabled={disabled || !isDisplayQuantity(qty)} className="w-full">
            Receive +{qty}
          </Button>
        ) : (
          <div className="h-touch-comfy inline-flex items-center justify-center rounded-md border border-border-subtle text-text-muted text-xs">
            Enter quantity
          </div>
        )}
      </>}

      {/* Closure gestures (display-stock isolation) — only rendered when wired by the view. */}
      {hasClosure && (
        <div className="grid grid-cols-2 gap-2">
          {onReturnToKitchen && (
            <Button
              variant="secondary"
              size="md"
              onClick={() => { void entry.submitReturn(); }}
              disabled={busy || qty <= 0 || !isDisplayQuantity(qty)}
              className="col-span-2 w-full"
            >
              Return to kitchen
            </Button>
          )}
          {onWaste && (
            <Button
              variant="ghostDestructive"
              size="md"
              onClick={() => entry.setWasteOpen(true)}
              disabled={busy}
              className="w-full"
            >
              Waste
            </Button>
          )}
          {onAdjust && (
            <Button
              variant="ghost"
              size="md"
              onClick={() => entry.setAdjustOpen(true)}
              disabled={busy}
              className="w-full"
            >
              Adjust
            </Button>
          )}
        </div>
      )}

      <StockGestureModals
        product={product}
        entry={entry}
        isPending={isReceiving}
        locked={retryPending}
        hasWaste={Boolean(onWaste)}
        hasAdjust={Boolean(onAdjust)}
      />
    </div>
  );
}

function PresetChip({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-11 flex-1 min-w-0 inline-flex items-center justify-center rounded-md border border-border-subtle text-sm font-semibold text-text-secondary hover:bg-bg-overlay hover:text-text-primary disabled:opacity-50 transition-colors"
    >
      {label}
    </button>
  );
}
