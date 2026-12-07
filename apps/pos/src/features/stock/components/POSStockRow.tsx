// apps/pos/src/features/stock/components/POSStockRow.tsx
//
// Session 72 — dense list-row variant of POSStockCard for the POS "Stock
// vitrine" list view. Same gestures & shared quick-entry logic.
//
// ADR-058 (spécification 058x, section 9) — aucune quantité de vitrine ni état
// « épuisé / bas » ; mise en vitrine pour les seuls produits `manual`.
//
// Vue par défaut de l'écran (demande de Mamat, 2026-12-07) : une ligne par
// produit, nom lisible, saisie et gestes visibles sans dépliage, pour remplir
// la vitrine vite. Sur un écran étroit, les gestes passent sous le nom.

import { type JSX } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@breakery/ui';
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

const STEP_BUTTON =
  'h-touch-comfy w-touch-comfy shrink-0 inline-flex items-center justify-center rounded-md border border-border-subtle hover:bg-bg-overlay disabled:opacity-50 transition-colors';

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

  const busy = isReceiving || retryPending;
  const disabled = busy || !onReceive;
  const hasEntry = Boolean(onReceive ?? onReturnToKitchen);
  const hasClosure = Boolean(onReturnToKitchen ?? onWaste ?? onAdjust);
  const qtyValid = qty > 0 && isDisplayQuantity(qty);

  return (
    <div
      data-testid={`pos-stock-row-${product.sku}`}
      // Critique run 3 (polish) : pas de bordure latérale porteuse d'état.
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border-subtle bg-bg-elevated px-3 py-2"
    >
      {/* Produit : vignette, nom lisible, source et unité */}
      <div className="flex min-w-[12rem] flex-1 items-center gap-3">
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
            <div className="h-full w-full grid place-items-center text-text-muted text-sm">
              {product.name.charAt(0)}
            </div>
          )}
        </div>
        <div className="min-w-0">
          <div className="text-base font-semibold text-text-primary truncate">{product.name}</div>
          <div className="text-sm text-text-secondary truncate">
            <span>{displayFeedLabel(product)}</span> · {product.unit}
            <span className="ml-2 text-xs uppercase tracking-widest text-text-muted">{product.sku}</span>
          </div>
        </div>
      </div>

      {/* Saisie et gestes, toujours visibles */}
      {(hasEntry || hasClosure) && (
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {hasEntry && (
            <div className="flex items-center gap-1.5">
              <button type="button" aria-label="Decrease" onClick={() => entry.bump(-1)} disabled={busy} className={STEP_BUTTON}>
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
                onFocus={(e) => e.currentTarget.select()}
                aria-label={`Enter quantity for ${product.name}`}
                className="h-touch-comfy w-20 rounded-md border border-border-subtle bg-bg-base px-2 text-center text-xl font-semibold tabular-nums focus:outline focus:outline-2 focus:outline-gold min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
              />
              <button type="button" aria-label="Increase" onClick={() => entry.bump(1)} disabled={busy} className={STEP_BUTTON}>
                <Plus className="h-5 w-5" aria-hidden />
              </button>
            </div>
          )}

          {/* Mise en vitrine : produits alimentés à la main seulement (ADR-058). */}
          {onReceive && increments.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => { void entry.submitPreset(n); }}
              disabled={disabled}
              className="h-touch-comfy px-3 inline-flex items-center justify-center rounded-md border border-border-subtle text-sm font-semibold text-text-secondary hover:bg-bg-overlay hover:text-text-primary disabled:opacity-50 transition-colors"
            >
              +{n}
            </button>
          ))}
          {onReceive && (
            <Button
              variant="primary"
              size="md"
              onClick={() => { void entry.submitReceive(); }}
              disabled={disabled || !qtyValid}
              className="h-touch-comfy whitespace-nowrap"
            >
              Receive{qty > 0 ? ` +${qty}` : ''}
            </Button>
          )}
          {onReturnToKitchen && (
            <Button
              variant="secondary"
              size="md"
              onClick={() => { void entry.submitReturn(); }}
              disabled={busy || !qtyValid}
              className="h-touch-comfy whitespace-nowrap"
            >
              Return to kitchen
            </Button>
          )}
          {onWaste && (
            <Button variant="ghostDestructive" size="md" onClick={() => entry.setWasteOpen(true)} disabled={busy} className="h-touch-comfy">
              Waste
            </Button>
          )}
          {onAdjust && (
            <Button variant="ghost" size="md" onClick={() => entry.setAdjustOpen(true)} disabled={busy} className="h-touch-comfy">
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
