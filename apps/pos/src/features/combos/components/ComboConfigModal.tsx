// apps/pos/src/features/combos/components/ComboConfigModal.tsx
//
// Session 47 — POS modal for configuring a combo product before adding to cart.
//
// Renders one section per combo group; cashier picks an option per group
// (radio for single groups, checkbox for multi groups). Shows a live price
// summary. Confirm is disabled until validateSelection passes.
//
// DEV-S47-D2-01 (deviation from plan): ComboSelection[] is internal state only.
// onConfirm emits {components, modifiers, unitPrice} as D3 expects — not the
// raw selection. The plan listed `selection` in the signature but D3 only needs
// the resolved payload.

import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@breakery/ui';
import {
  configuredPrice,
  defaultSelection,
  isOptionSoldOut,
  validateSelection,
  type ComboComponent,
  type ComboDefinition,
  type ComboGroup,
  type ComboOption,
  type ComboSelection,
  type ModifierOption,
  type SelectedModifiers,
} from '@breakery/domain';
import { formatIdr } from '@breakery/utils';
import { useComboConfig } from '@/features/combos/hooks/useComboConfig';
import { useDelightAvailability, withDelightAvailability } from '@/features/combos/hooks/useDelightAvailability';
import { modifiersFor, setComponentModifier, setSingle, toggleMulti } from './comboSelectionState';

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

export interface ComboConfigModalProps {
  open: boolean;
  /** The combo product tapped on the POS grid. */
  product: { id: string; name: string } | null;
  onConfirm: (result: {
    components: ComboComponent[];
    modifiers: ModifierOption[];
    unitPrice: number;
  }) => void;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ComboConfigModal({
  open,
  product,
  onConfirm,
  onClose,
}: ComboConfigModalProps): JSX.Element {
  const { data: rawDef, isLoading, isError, refetch } = useComboConfig(product?.id ?? '');
  // ADR-058 — seule la réserve Delight limite un choix, et seulement dans le
  // combo Delight : « Available » / « Sold out », sans quantité. La vitrine ne
  // bloque plus la vente : les autres combos n'ont plus d'étiquette de stock.
  const isDelight = rawDef?.is_delight_combo === true;
  const delight = useDelightAvailability(open && isDelight);
  const stockPending = isDelight && delight.pending;
  // Hors ligne ou lecture impossible : le combo Delight n'est pas proposé.
  const delightBlocked = isDelight && !delight.pending && (delight.unavailable || delight.availability === null);
  const def = useMemo(
    () => (rawDef ? withDelightAvailability(rawDef, delight.availability) : undefined),
    [rawDef, delight.availability],
  );

  // Internal selection state — reset whenever the loaded definition changes
  // (i.e. when a different product is opened) and on every close: the modal stays
  // mounted and the cached definition keeps its identity, so the next customer
  // would otherwise inherit these picks (ADR-017 dec. 4). Never on a stock refresh: the
  // cashier's picks stay, and validation speaks if one ran out meanwhile.
  const [selection, setSelection] = useState<ComboSelection[]>([]);
  const initialisedFor = useRef<ComboDefinition | null>(null);

  useEffect(() => {
    if (!open) {
      initialisedFor.current = null;
      setSelection([]);
      return;
    }
    if (!rawDef || stockPending || initialisedFor.current === rawDef) return;
    initialisedFor.current = rawDef;
    // ADR-017 — the combo's own options keep their pre-selection (minus the
    // components out of stock), but a component's modifier groups stay EMPTY:
    // an answer posted by default is never missing, so the required block
    // would never fire.
    setSelection(defaultSelection(withDelightAvailability(rawDef, delight.availability)));
  }, [open, rawDef, delight.availability, stockPending]);

  // Validation
  const validation = useMemo(() => {
    if (!def) return { ok: false as const, errors: ['Loading...'] };
    return validateSelection(def, selection);
  }, [def, selection]);

  const totalPrice = useMemo(() => {
    if (!def) return 0;
    return configuredPrice(def, selection);
  }, [def, selection]);

  function handleConfirm() {
    if (!def || !validation.ok || delightBlocked) return;

    const components: ComboComponent[] = [];
    const modifiers: ModifierOption[] = [];

    for (const group of def.groups) {
      const selForGroup = selection.find((s) => s.group_id === group.id);
      if (!selForGroup) continue;
      for (const optionId of selForGroup.option_ids) {
        const option = group.options.find((o) => o.id === optionId);
        if (!option) continue;

        // ADR-017 — the component carries its own answers. Only retained options
        // contribute, so a leftover answer for a deselected option never ships.
        const componentModifiers = modifiersFor(selection, group.id, optionId);
        components.push({
          name: option.label,
          product_id: option.component_product_id,
          quantity: 1,
          ...(componentModifiers.length > 0 ? { modifiers: componentModifiers } : {}),
        });

        modifiers.push({
          group_name: group.name,
          option_label: option.label,
          price_adjustment: option.surcharge,
        });
      }
    }

    // unitPrice = base_price; option surcharges and component-modifier
    // adjustments are re-resolved server-side from `components`.
    onConfirm({ components, modifiers, unitPrice: def.base_price });
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{product?.name ?? 'Configure combo'}</DialogTitle>
          <Badge variant="outline" className="w-fit">
            COMBO
          </Badge>
        </DialogHeader>

        {isError && !def ? (
          <div role="alert" className="space-y-4 py-8 text-center">
            <p>Unable to load this combo. Check your connection and retry.</p>
            <div className="flex gap-3">
              <Button variant="ghost" className="min-h-12 flex-1" onClick={onClose}>Cancel</Button>
              <Button className="min-h-12 flex-1" onClick={() => { void refetch(); }}>Retry</Button>
            </div>
          </div>
        ) : isLoading || stockPending || !def ? (
          <div className="py-8 text-center text-text-muted">Loading…</div>
        ) : (
          <>
            <div className="space-y-6">
              {def.groups.map((group) => (
                <GroupSection
                  key={group.id}
                  group={group}
                  selection={selection}
                  onSelect={setSelection}
                />
              ))}
            </div>

            {/* Price summary */}
            <div className="mt-4 flex items-center justify-between rounded-lg bg-bg-overlay px-4 py-3">
              <span className="text-sm font-medium text-text-muted">Total</span>
              {/* tabular-nums : ce total bouge sous l'œil à chaque sélection
                  (Règle du Chiffre Immobile). */}
              <span className="font-mono tabular-nums text-xl font-bold text-gold">
                {formatIdr(totalPrice)}
              </span>
            </div>

            {delightBlocked && (
              <p role="alert" className="mt-2 text-sm text-danger-as-text">
                Delight pastry availability could not be checked. This combo can only be sold online.
              </p>
            )}

            {/* Actions */}
            <div className="mt-2 flex gap-3">
              <Button variant="ghost" className="flex-1" onClick={onClose}>
                Cancel
              </Button>
              <Button
                className="flex-1"
                disabled={!validation.ok || delightBlocked}
                onClick={handleConfirm}
              >
                Confirm
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// GroupSection sub-component
// ---------------------------------------------------------------------------

interface GroupSectionProps {
  group: ComboGroup;
  selection: ComboSelection[];
  onSelect: React.Dispatch<React.SetStateAction<ComboSelection[]>>;
}

/**
 * ADR-058 — étiquette d'une viennoiserie de la réserve Delight, sans quantité.
 * Les autres options n'ont plus d'étiquette de stock.
 */
function AvailabilityTag({ option }: { option: ComboOption }): JSX.Element | null {
  if (option.reserve_availability === undefined) return null;
  if (option.reserve_availability === 'sold_out') {
    return (
      <span className="text-xs font-semibold uppercase tracking-wide text-danger-as-text">
        Sold out
      </span>
    );
  }
  return <span className="text-xs font-medium text-text-muted">Available</span>;
}

function GroupSection({ group, selection, onSelect }: GroupSectionProps): JSX.Element {
  const selForGroup = selection.find((s) => s.group_id === group.id);
  const chosenIds = selForGroup?.option_ids ?? [];
  const atMax = group.group_type === 'multi' && chosenIds.length >= group.max_select;

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-base font-semibold">{group.name}</h3>
        {group.is_required && (
          <span className="text-xs font-medium text-text-muted">
            {group.group_type === 'multi'
              ? `${group.min_select}–${group.max_select}`
              : 'Required'}
          </span>
        )}
      </div>

      <div className="space-y-2">
        {group.options.map((option) => {
          const isChosen = chosenIds.includes(option.id);
          // ADR-058 — not chosen and the Delight reserve is empty: the server
          // would refuse the sale (delight_reserve_exhausted). A chosen option
          // that ran out meanwhile stays tickable off; validation speaks.
          const soldOut = isOptionSoldOut(option) && !isChosen;
          // Disable unchecked options when multi group is at max_select
          const disabledByMax = group.group_type === 'multi' && !isChosen && atMax;
          const stockTag = <AvailabilityTag option={option} />;

          const control = group.group_type === 'single' ? (
              <label
                className={`flex min-h-[3.5rem] items-center gap-3 rounded-lg border px-4 py-3 transition-colors ${
                  soldOut
                    ? 'cursor-not-allowed border-border-subtle bg-bg-input'
                    : isChosen
                      ? 'cursor-pointer border-gold bg-gold-soft'
                      : 'cursor-pointer border-border-subtle bg-bg-elevated hover:bg-surface-4'
                }`}
              >
                <input
                  type="radio"
                  name={`group-${group.id}`}
                  value={option.id}
                  checked={isChosen}
                  disabled={soldOut}
                  onChange={() =>
                    onSelect((prev) => setSingle(prev, group.id, option.id))
                  }
                  className="sr-only min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
                  aria-label={option.label}
                />
                {/* Custom radio indicator */}
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                    isChosen ? 'border-gold bg-gold' : 'border-border-strong bg-transparent'
                  }`}
                >
                  {isChosen && (
                    <span className="h-2 w-2 rounded-full bg-bg-base" />
                  )}
                </span>
                <span className={`flex-1 text-base ${soldOut ? 'text-text-muted' : ''}`}>{option.label}</span>
                {stockTag}
                {option.surcharge > 0 && (
                  <span className="font-mono text-sm text-text-muted">
                    +{formatIdr(option.surcharge)}
                  </span>
                )}
              </label>
          ) : (
            <label
              className={`flex min-h-[3.5rem] items-center gap-3 rounded-lg border px-4 py-3 transition-colors ${
                disabledByMax || soldOut
                  ? 'cursor-not-allowed border-border-subtle bg-bg-input' + (disabledByMax ? ' opacity-50' : '')
                  : isChosen
                    ? 'cursor-pointer border-gold bg-gold-soft'
                    : 'cursor-pointer border-border-subtle bg-bg-elevated hover:bg-surface-4'
              }`}
            >
              <input
                type="checkbox"
                checked={isChosen}
                disabled={disabledByMax || soldOut}
                onChange={() =>
                  onSelect((prev) => toggleMulti(prev, group.id, option.id))
                }
                className="sr-only min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold placeholder:text-text-secondary"
                aria-label={option.label}
              />
              {/* Custom checkbox indicator */}
              <span
                aria-hidden="true"
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 ${
                  isChosen ? 'border-gold bg-gold' : 'border-border-strong bg-transparent'
                }`}
              >
                {isChosen && (
                  <svg
                    viewBox="0 0 10 10"
                    className="h-3 w-3 fill-none stroke-bg-base stroke-2"
                  >
                    <polyline points="1.5,5 4,7.5 8.5,2.5" />
                  </svg>
                )}
              </span>
              <span className={`flex-1 text-base ${soldOut ? 'text-text-muted' : ''}`}>{option.label}</span>
              {stockTag}
              {option.surcharge > 0 && (
                <span className="font-mono text-sm text-text-muted">
                  +{formatIdr(option.surcharge)}
                </span>
              )}
            </label>
          );

          // ADR-017 — a retained component is configured right here, under the
          // option that brought it in. Nothing is pre-ticked: Confirm stays
          // disabled until every required group has an answer.
          return (
            <div key={option.id} className="space-y-2">
              {control}
              {isChosen && (option.component_modifier_groups?.length ?? 0) > 0 && (
                <ComponentModifierSections
                  group={group}
                  option={option}
                  answered={modifiersFor(selection, group.id, option.id)}
                  onSelect={onSelect}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ComponentModifierSections — ADR-017
// ---------------------------------------------------------------------------

interface ComponentModifierSectionsProps {
  group: ComboGroup;
  option: ComboOption;
  answered: SelectedModifiers;
  onSelect: React.Dispatch<React.SetStateAction<ComboSelection[]>>;
}

/**
 * The modifier groups of a component retained in a combo, rendered under the
 * option that brought it in. Same choices, same prices and same required rule
 * as when that component is sold on its own — that is the whole decision.
 *
 * Nothing is pre-ticked (see buildDefaultSelection): a required group with no
 * answer keeps Confirm disabled, which is what makes the cashier state hot or
 * iced instead of letting a default decide silently.
 */
function ComponentModifierSections({
  group,
  option,
  answered,
  onSelect,
}: ComponentModifierSectionsProps): JSX.Element {
  const modGroups = [...(option.component_modifier_groups ?? [])].sort(
    (a, b) => a.group_sort_order - b.group_sort_order,
  );

  return (
    <div
      className="ml-4 space-y-3 border-l-2 border-gold-soft pl-4"
      data-testid={`component-modifiers-${option.id}`}
    >
      {modGroups.map((mg) => {
        const multi = mg.group_type === 'multi_select';
        const picks = answered.filter((m) => m.group_name === mg.group_name);
        const unanswered = mg.group_required && picks.length === 0;

        return (
          <div key={mg.group_name}>
            <div className="mb-1.5 flex items-center gap-2">
              <h4 className="text-sm font-semibold text-text-secondary">
                {option.label} · {mg.group_name}
              </h4>
              {mg.group_required && (
                <span
                  className={
                    unanswered
                      ? 'text-xs font-semibold uppercase tracking-wide text-danger-as-text'
                      : 'text-xs font-medium text-text-muted'
                  }
                  data-testid={`required-${option.id}-${mg.group_name}`}
                >
                  Required
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {[...mg.options]
                .sort((a, b) => a.option_sort_order - b.option_sort_order)
                .map((mo) => {
                  const isPicked = picks.some((p) => p.option_label === mo.option_label);
                  return (
                    <button
                      key={mo.option_label}
                      type="button"
                      aria-pressed={isPicked}
                      aria-label={`${option.label} ${mg.group_name} ${mo.option_label}`}
                      onClick={() =>
                        onSelect((prev) =>
                          setComponentModifier(
                            prev,
                            group.id,
                            option.id,
                            mg.group_name,
                            { option_label: mo.option_label, price_adjustment: mo.price_adjustment },
                            multi,
                          ),
                        )
                      }
                      className={`min-h-touch-min rounded-lg border px-3 py-2 text-sm transition-colors ${
                        isPicked
                          ? 'border-gold bg-gold-soft font-semibold'
                          : 'border-border-subtle bg-bg-elevated hover:bg-surface-4'
                      }`}
                    >
                      {mo.option_label}
                      {mo.price_adjustment > 0 && (
                        <span className="ml-1.5 font-mono text-xs text-text-muted">
                          +{formatIdr(mo.price_adjustment)}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
