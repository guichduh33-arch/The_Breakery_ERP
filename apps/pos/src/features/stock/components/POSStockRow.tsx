// apps/pos/src/features/stock/components/POSStockRow.tsx
//
// Session 72 — dense list-row variant of POSStockCard for the POS "Stock
// vitrine" list view. Same gestures & shared quick-entry logic, laid out on a
// single 56px-tall line so a cashier can scan & recount many products at once.
// Secondary quick-add chips + closure gestures live in an inline expansion to
// keep the row dense.
//
// ADR-058 (spécification 058x, section 9) — aucune quantité de vitrine ni état
// « épuisé / bas » ; mise en vitrine pour les seuls produits `manual`.

import { useState, type JSX } from 'react';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { cn, Button } from '@breakery/ui';
import type { POSStockProductRow } from '../hooks/usePOSStockProducts';
import { useStockQuickEntry } from '../hooks/useStockQuickEntry';
import { StockGestureModals } from './StockGestureModals';
import { isDisplayQuantity } from '../quantity';
import { displayFeedLabel } from '../displayFeed';
import type { WasteChoice } from '../wasteReasons';

export interface POSStockRowProps {
  product: POSStockProductRow;
  isReceiving: boolean;
  retryPending?: boolean;
  onReceive?: ((qty: number) => Promise<boolean>) | undefined;
  onReturnToKitchen?: ((qty: number) => Promise<boolean>) | undefined;
  onWaste?: ((qty: number, choice: WasteChoice) => Promise<boolean>) | undefined;
  onAdjust?: ((newQty: number, reason: string) => Promise<boolean>) | undefined;
}

export function POSStockRow({
  product,
  isReceiving,
  retryPending = false,
  onReceive,
  onReturnToKitchen,
  onWaste,
  onAdjust,
}: POSStockRowProps): JSX.Element {
  const entry = useStockQuickEntry(product, { onReceive, onReturnToKitchen, onWaste, onAdjust });
  const { qty, increments } = entry;
  const [expanded, setExpanded] = useState(false);

  const busy = isReceiving || retryPending;
  const disabled = busy || !onReceive;
  const hasEntry = Boolean(onReceive ?? onReturnToKitchen);
  const hasClosure = Boolean(onReturnToKitchen ?? onWaste ?? onAdjust);

  return (
    <div
      data-testid={`pos-stock-row-${product.sku}`}
      // Critique run 3 (polish) : le border-l-4 coloré était le seul « side-tab »
      // de la surface — DESIGN.md réserve la bordure porteuse d'état au ticket
      // de cuisine. `bg-bg-elevated` seul : token nu, pas d'alpha hors cat-*.
      className="rounded-md border border-border-subtle bg-bg-elevated"
    >
      <div className="flex items-center gap-3 px-3 py-2">
        {/* Thumbnail */}
        <div
          aria-hidden
          className="h-10 w-10 shrink-0 rounded-md bg-bg-overlay overflow-hidden border border-border-subtle"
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

        {/* Name + sku + feed */}
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-text-primary truncate">{product.name}</div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-text-muted">
            <span className="truncate">{product.sku}</span>
            <span className="normal-case tracking-normal">{displayFeedLabel(product)}</span>
          </div>
        </div>

        <span className="text-xs text-text-muted whitespace-nowrap">{product.unit}</span>

        {/* Stepper — 56px touch targets */}
        {hasEntry && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="Decrease"
              onClick={() => entry.bump(-1)}
              disabled={busy}
              className="h-touch-comfy w-touch-comfy inline-flex items-center justify-center rounded-md border border-border-subtle hover:bg-bg-overlay disabled:opacity-50 transition-colors"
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
              className="h-touch-comfy w-16 rounded-md border border-border-subtle bg-bg-base px-2 text-center text-lg tabular-nums focus:outline focus:outline-2 focus:outline-gold min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
            />
            <button
              type="button"
              aria-label="Increase"
              onClick={() => entry.bump(1)}
              disabled={busy}
              className="h-touch-comfy w-touch-comfy inline-flex items-center justify-center rounded-md border border-border-subtle hover:bg-bg-overlay disabled:opacity-50 transition-colors"
            >
              <Plus className="h-5 w-5" aria-hidden />
            </button>
          </div>
        )}

        {/* Receive — produits alimentés à la main seulement (ADR-058). */}
        {onReceive && (
          <Button
            variant="primary"
            size="md"
            onClick={() => { void entry.submitReceive(); }}
            disabled={disabled || qty <= 0 || !isDisplayQuantity(qty)}
            className="shrink-0 whitespace-nowrap"
          >
            Receive{qty > 0 ? ` +${qty}` : ''}
          </Button>
        )}

        {/* Expand toggle for chips + closure gestures */}
        {(Boolean(onReceive) || hasClosure) && (
          <button
            type="button"
            aria-label={expanded ? 'Collapse' : 'More actions'}
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="h-touch-comfy w-touch-comfy shrink-0 inline-flex items-center justify-center rounded-md border border-border-subtle hover:bg-bg-overlay transition-colors"
          >
            <ChevronDown
              className={cn('h-5 w-5 transition-transform motion-reduce:transition-none', expanded && 'rotate-180')}
              aria-hidden
            />
          </button>
        )}
      </div>

      {/* Inline expansion — quick-add chips + closure gestures */}
      {expanded && (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
          {onReceive && increments.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => { void entry.submitPreset(n); }}
              disabled={disabled}
              className="h-11 px-4 inline-flex items-center justify-center rounded-md border border-border-subtle text-sm font-semibold text-text-secondary hover:bg-bg-overlay hover:text-text-primary disabled:opacity-50 transition-colors"
            >
              +{n}
            </button>
          ))}
          <div className="flex-1" />
          {onReturnToKitchen && (
            <Button
              variant="secondary"
              size="md"
              onClick={() => { void entry.submitReturn(); }}
              disabled={busy || qty <= 0 || !isDisplayQuantity(qty)}
            >
              Return to kitchen
            </Button>
          )}
          {onWaste && (
            <Button variant="ghostDestructive" size="md" onClick={() => entry.setWasteOpen(true)} disabled={busy}>
              Waste
            </Button>
          )}
          {onAdjust && (
            <Button variant="ghost" size="md" onClick={() => entry.setAdjustOpen(true)} disabled={busy}>
              Adjust
            </Button>
          )}
        </div>
      )}

      {hasClosure && (
        <StockGestureModals
          product={product}
          entry={entry}
          isPending={isReceiving}
          locked={retryPending}
          hasWaste={Boolean(onWaste)}
          hasAdjust={Boolean(onAdjust)}
        />
      )}
    </div>
  );
}
