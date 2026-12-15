// packages/ui/src/components/ModifierModal.tsx
//
// Session 14 / Phase 2.C — restyled per refs 20-22.
//
// The cashier customises a product before adding it to the cart. The modal
// is now a centered card on the dark backdrop (NOT full-screen) — matches
// the screenshots which keep the underlying product grid faintly visible.
//
// Layout (refs 20/21/22) :
//   Header row : small rounded product thumbnail (image_url with fallback)
//                + product name (Playfair) + "Choose your options" sub-copy
//                + X close icon (top-right).
//   Body       : per-group sections stacked vertically. Each group :
//                  - small uppercase label with red asterisk if required
//                  - 2-column grid of pill-style buttons. Selected = gold
//                    border + inner fill ; modifier with +Rp shows the
//                    delta below the label.
//   Footer     : "Total price:  Rp 35.000" row + gold gradient "ADD TO
//                CART · Rp 35.000" CTA.
//
// v2 (session 6) multi-select groups remain supported — selected options
// get the gold border treatment identical to single-select selected state.
//
// Spec ref: 2026-05-05-session-2-modifiers-kds-spec.md §4.1
//           2026-05-06-session-6-discounts-multi-modifiers-loyalty-mult-spec.md §4.6
//           2026-05-14-session-14-screenshot-audit.md rows 20-22

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Check, Minus, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  calculatePriceAdjustment,
  countModifierOption,
  validateSelections,
  type ModifierGroup,
  type ModifierGroupOption,
  type ModifierOption,
  type SelectedModifiers,
} from '@breakery/domain';
import { cn } from '../lib/cn.js';
import { Button } from '../primitives/Button.js';
import { Currency } from './Currency.js';
import { FullScreenModal } from './FullScreenModal.js';

const SR_ONLY = 'absolute -m-px h-px w-px overflow-hidden whitespace-nowrap border-0 p-0';

export interface ModifierModalProduct {
  id: string;
  name: string;
  retail_price: number;
  /** Optional product photo for the small thumbnail in the header. */
  image_url?: string | null;
}

export interface ModifierModalProps {
  open: boolean;
  product: ModifierModalProduct;
  groups: ModifierGroup[];
  onClose: () => void;
  onConfirm: (selections: SelectedModifiers) => void;
  /** Sous-titre de l'en-tête (défaut « Choose your options »). */
  subtitle?: string;
  /** Libellé du bouton de validation (défaut « Add to Cart »). */
  confirmLabel?: string;
  /** Bloque la validation tant qu'aucune option n'est choisie (ajout d'extras). */
  requireSelection?: boolean;
  /** Sélection à l'ouverture, à la place des options par défaut (reprise d'une saisie). */
  initialSelections?: SelectedModifiers;
}

/**
 * Plafond d'unités d'une même option dans un groupe multi_select. Le fil
 * porte une entrée par unité (cf. `formatModifierLabels`), le serveur en
 * additionne chacune : 5 couvre « triple fromage » sans ouvrir la porte à
 * une ligne de 40 entrées par appui répété.
 */
export const MAX_OPTION_QUANTITY = 5;

/** Compute initial selections from `is_default` flags. */
function defaultSelections(groups: ModifierGroup[]): SelectedModifiers {
  const selections: SelectedModifiers = [];
  for (const group of groups) {
    const def = group.options.find((o) => o.is_default);
    if (def) {
      selections.push({
        group_name: group.group_name,
        option_label: def.option_label,
        price_adjustment: def.price_adjustment,
      });
    }
  }
  return selections;
}

export function ModifierModal({
  open,
  product,
  groups,
  onClose,
  onConfirm,
  subtitle = 'Choose your options',
  confirmLabel = 'Add to Cart',
  requireSelection = false,
  initialSelections,
}: ModifierModalProps): JSX.Element {
  const [selections, setSelections] = useState<SelectedModifiers>(() =>
    initialSelections ?? defaultSelections(groups),
  );

  // Reset selections whenever the modal is (re)opened or product changes.
  useEffect(() => {
    if (open) setSelections(initialSelections ?? defaultSelections(groups));
    // initialSelections n'est relu qu'à l'ouverture : une saisie en cours ne
    // doit pas être écrasée par un re-rendu du parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product.id, groups]);

  const errors = useMemo(
    () => validateSelections(groups, selections),
    [groups, selections],
  );
  const hasError = errors.length > 0 || (requireSelection && selections.length === 0);
  const total = product.retail_price + calculatePriceAdjustment(selections);

  function isSelected(groupName: string, optionLabel: string): boolean {
    return selections.some(
      (s) => s.group_name === groupName && s.option_label === optionLabel,
    );
  }

  function toggleOption(group: ModifierGroup, option: ModifierGroupOption): void {
    const next: ModifierOption = {
      group_name: group.group_name,
      option_label: option.option_label,
      price_adjustment: option.price_adjustment,
    };

    if (group.group_type === 'multi_select') {
      // Tuile : 0 → 1 unité ; ≥ 1 → retire toutes les unités de l'option.
      // Le pas-à-pas (−/+) sous la tuile règle la quantité au-delà de 1.
      setSelections((prev) => {
        const count = countModifierOption(prev, group.group_name, option.option_label);
        if (count === 0) return [...prev, next];
        if (group.group_required) {
          const groupTotal = prev.filter((s) => s.group_name === group.group_name).length;
          // Ne pas vider un groupe obligatoire.
          if (groupTotal <= count) return prev;
        }
        return prev.filter(
          (s) => !(s.group_name === group.group_name && s.option_label === option.option_label),
        );
      });
      return;
    }

    // single_select : tapping the already-selected option in a non-required
    // group toggles it OFF. In a required group, we keep the prior selection.
    setSelections((prev) => {
      const existing = prev.find((s) => s.group_name === group.group_name);
      if (existing?.option_label === option.option_label) {
        if (group.group_required) return prev;
        return prev.filter((s) => s.group_name !== group.group_name);
      }
      const without = prev.filter((s) => s.group_name !== group.group_name);
      return [...without, next];
    });
  }

  function stepOption(group: ModifierGroup, option: ModifierGroupOption, delta: 1 | -1): void {
    setSelections((prev) => {
      const count = countModifierOption(prev, group.group_name, option.option_label);
      if (delta === 1) {
        if (count >= MAX_OPTION_QUANTITY) return prev;
        return [
          ...prev,
          {
            group_name: group.group_name,
            option_label: option.option_label,
            price_adjustment: option.price_adjustment,
          },
        ];
      }
      if (count === 0) return prev;
      if (group.group_required) {
        const groupTotal = prev.filter((s) => s.group_name === group.group_name).length;
        if (groupTotal <= 1) return prev;
      }
      // Retire la DERNIÈRE occurrence, l'ordre des autres reste stable.
      let idx = -1;
      prev.forEach((s, i) => {
        if (s.group_name === group.group_name && s.option_label === option.option_label) idx = i;
      });
      return prev.filter((_, i) => i !== idx);
    });
  }

  function handleConfirm(): void {
    if (hasError) return;
    onConfirm(selections);
  }

  return (
    <FullScreenModal open={open} onOpenChange={(o) => !o && onClose()} accessibleTitle={`Customize ${product.name}`}>
      <DialogPrimitive.Title asChild>
        <span className={cn(SR_ONLY)}>Customize {product.name}</span>
      </DialogPrimitive.Title>
      <DialogPrimitive.Description asChild>
        <span className={cn(SR_ONLY)}>
          Choose options for this product before adding it to the cart.
        </span>
      </DialogPrimitive.Description>

      <div
        className="m-auto bg-bg-overlay rounded-2xl border border-border-subtle shadow-modal w-full max-w-md flex flex-col max-h-[90vh] overflow-hidden"
        data-testid="modifier-modal"
      >
        {/* Header */}
        <header className="flex items-center gap-3 px-5 pt-5 pb-4 border-b border-border-subtle">
          <ProductThumb name={product.name} imageUrl={product.image_url ?? null} />
          <div className="flex-1 min-w-0">
            <h2 className="font-display text-lg leading-tight text-text-primary truncate">
              {product.name}
            </h2>
            <p className="text-text-secondary text-xs">{subtitle}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="h-11 w-11 grid place-items-center rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-input focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {groups.length === 0 ? (
            <p className="text-text-secondary text-sm text-center py-2">
              No additional modifiers for this product.
            </p>
          ) : null}

          {groups.map((group) => {
            // Audit 2026-08-24 (a11y P1) — le groupe est un vrai role="group"
            // nommé par son titre, et « required » vit DANS le nom du groupe
            // (sr-only) au lieu d'un aria-label flottant sur l'astérisque.
            const headingId = `mod-group-${group.group_name.replace(/\s+/g, '-')}`;
            return (
              <section
                key={group.group_name}
                role="group"
                aria-labelledby={headingId}
                className="space-y-2"
              >
                <div id={headingId} className="flex items-center gap-1.5">
                  <span className="text-xs font-bold uppercase tracking-widest text-text-primary">
                    {group.group_name}
                  </span>
                  {group.group_required && (
                    <>
                      {/* text-danger-as-text plein : la variante /80 est une classe
                          morte (alpha impossible sur token var() nu). */}
                      <span aria-hidden className="text-base leading-none text-danger-as-text">
                        *
                      </span>
                      <span className={SR_ONLY}>(required)</span>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {group.options.map((option) => {
                    const selected = isSelected(group.group_name, option.option_label);
                    const count = countModifierOption(selections, group.group_name, option.option_label);
                    const showStepper = group.group_type === 'multi_select' && count > 0;
                    return (
                      <div key={option.option_label} className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleOption(group, option)}
                        aria-pressed={selected}
                        className={cn(
                          'relative rounded-md border-2 px-3 py-3 text-center text-sm font-bold uppercase tracking-wide transition-colors',
                          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold',
                          selected
                            ? 'border-gold bg-bg-input text-text-primary'
                            // bg-bg-input plein — la variante /80 est une classe
                            // morte (alpha sur token nu) : les tuiles rendaient
                            // SANS fond, délimitées par une bordure à ~1,1:1.
                            : 'border-border-subtle bg-bg-input text-text-secondary hover:text-text-primary hover:border-border-strong',
                        )}
                      >
                        {group.group_type === 'multi_select' && (
                          <span
                            aria-hidden
                            className={cn(
                              'absolute top-1.5 right-1.5 h-3.5 w-3.5 rounded-sm border-2 grid place-items-center',
                              selected ? 'border-gold bg-gold text-gold-fg' : 'border-border-strong bg-transparent',
                            )}
                          >
                            {selected ? <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden /> : null}
                          </span>
                        )}
                        <div className="flex flex-col items-center gap-0.5">
                          <span className="leading-tight">
                            {option.option_icon ? (
                              <span aria-hidden className="mr-1.5">{option.option_icon}</span>
                            ) : null}
                            {option.option_label}
                          </span>
                          {option.price_adjustment > 0 && (
                            <span className="text-[10px] font-medium normal-case tracking-normal text-gold">
                              +<Currency amount={option.price_adjustment} />
                            </span>
                          )}
                        </div>
                      </button>
                      {showStepper && (
                        <div
                          role="group"
                          aria-label={`${option.option_label} quantity`}
                          className="flex items-center justify-between rounded-md border border-border-subtle bg-bg-input"
                          data-testid={`modifier-qty-${option.option_label}`}
                        >
                          <button
                            type="button"
                            aria-label="Decrease"
                            onClick={() => stepOption(group, option, -1)}
                            className="h-11 w-11 grid place-items-center rounded-md text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                          >
                            <Minus className="h-4 w-4" aria-hidden />
                          </button>
                          <span
                            aria-live="polite"
                            className="text-sm font-semibold text-text-primary tabular-nums"
                          >
                            ×{count}
                          </span>
                          <button
                            type="button"
                            aria-label="Increase"
                            onClick={() => stepOption(group, option, 1)}
                            disabled={count >= MAX_OPTION_QUANTITY}
                            className="h-11 w-11 grid place-items-center rounded-md text-text-secondary hover:text-text-primary disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                          >
                            <Plus className="h-4 w-4" aria-hidden />
                          </button>
                        </div>
                      )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {/* Total price card */}
          <div className="bg-bg-input border border-border-subtle rounded-md px-4 py-3 flex items-center justify-between mt-2">
            <span className="text-sm text-text-secondary">Total price:</span>
            <Currency amount={total} emphasis="gold" className="text-base font-semibold" />
          </div>
        </div>

        {/* Footer CTA */}
        <footer className="px-5 pb-5">
          {/* Audit 2026-08-24 (a11y P1) — la validation était muette : le seul
              signal était un astérisque et un bouton disabled (donc hors du
              parcours Tab). Le message nomme les groupes manquants, pour tout
              le monde — et aria-live l'annonce aux lecteurs d'écran. */}
          {errors.length > 0 && (
            <p
              role="status"
              aria-live="polite"
              data-testid="modifier-required-hint"
              className="mb-3 text-sm text-danger-as-text"
            >
              Required: choose {errors.map((e) => e.group_name).join(', ')}
            </p>
          )}
          <Button
            variant="gold"
            size="lg"
            className="w-full uppercase tracking-widest font-semibold"
            onClick={handleConfirm}
            disabled={hasError}
            aria-disabled={hasError}
            data-testid="modifier-add-to-cart"
          >
            <span className="inline-flex items-center gap-2">
              <Check className="h-4 w-4" aria-hidden />
              {confirmLabel}
              {/* Séparateur purement visuel — hors du nom accessible, qui
                  lisait « Add to Cart · » avec un point pendouillant. */}
              <span aria-hidden>·</span>
              <Currency amount={total} className="text-gold-fg" />
            </span>
          </Button>
        </footer>
      </div>
    </FullScreenModal>
  );
}

/** Square thumbnail with image fallback (silhouette gradient). */
function ProductThumb({
  name,
  imageUrl,
}: {
  name: string;
  imageUrl: string | null;
}): JSX.Element {
  return (
    <div
      aria-hidden
      className="h-12 w-12 rounded-md overflow-hidden flex-shrink-0 bg-gradient-to-br from-bg-input to-bg-base border border-border-subtle grid place-items-center"
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          decoding="async"
        />
      ) : (
        <span className="text-text-muted text-xs font-display uppercase">
          {name.charAt(0)}
        </span>
      )}
    </div>
  );
}
