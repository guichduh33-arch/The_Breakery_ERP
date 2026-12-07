// apps/pos/src/features/combos/components/comboSelectionState.ts
//
// Transitions pures de l'état de sélection du configurateur de combo, sorties de
// ComboConfigModal.tsx (taille du fichier) sans changement de comportement.
import type { ComboSelection, SelectedModifiers } from '@breakery/domain';

/** Answers currently given for one option of one group. */
export function modifiersFor(sel: ComboSelection[], groupId: string, optionId: string): SelectedModifiers {
  return sel.find((s) => s.group_id === groupId)?.option_modifiers?.[optionId] ?? [];
}

/**
 * Record the answer to ONE modifier group of a component. `single_select`
 * replaces the previous answer for that group; `multi_select` toggles it.
 */
export function setComponentModifier(
  sel: ComboSelection[],
  groupId: string,
  optionId: string,
  groupName: string,
  option: { option_label: string; price_adjustment: number },
  multi: boolean,
): ComboSelection[] {
  return sel.map((s) => {
    if (s.group_id !== groupId) return s;
    const current = s.option_modifiers?.[optionId] ?? [];
    const isChosen = current.some(
      (m) => m.group_name === groupName && m.option_label === option.option_label,
    );
    const others = current.filter((m) => m.group_name !== groupName);
    const sameGroup = current.filter((m) => m.group_name === groupName);

    let next: SelectedModifiers;
    if (multi) {
      next = isChosen
        ? current.filter(
            (m) => !(m.group_name === groupName && m.option_label === option.option_label),
          )
        : [...current, { group_name: groupName, ...option }];
    } else {
      // Re-tapping the current answer clears it — the cashier can undo a misfire
      // and the required-group block speaks again.
      next = isChosen && sameGroup.length === 1
        ? others
        : [...others, { group_name: groupName, ...option }];
    }
    return { ...s, option_modifiers: { ...s.option_modifiers, [optionId]: next } };
  });
}

/** Toggle one optionId in a multi-select group's selection list. */
export function toggleMulti(sel: ComboSelection[], groupId: string, optionId: string): ComboSelection[] {
  return sel.map((s) => {
    if (s.group_id !== groupId) return s;
    const has = s.option_ids.includes(optionId);
    return {
      ...s,
      option_ids: has ? s.option_ids.filter((id) => id !== optionId) : [...s.option_ids, optionId],
    };
  });
}

/** Replace the single selection for a single group. */
export function setSingle(sel: ComboSelection[], groupId: string, optionId: string): ComboSelection[] {
  return sel.map((s) => {
    if (s.group_id !== groupId) return s;
    return { ...s, option_ids: [optionId] };
  });
}
