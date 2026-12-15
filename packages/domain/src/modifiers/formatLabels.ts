// packages/domain/src/modifiers/formatLabels.ts
//
// Un même extra peut être choisi plusieurs fois sur une ligne (« 2× fromage »).
// Le format de fil reste celui que le serveur sait déjà pricer et déstocker :
// une entrée par unité d'extra dans `modifiers` (`_resolve_line_price_v2` et
// `_resolve_modifier_ingredients_v1` additionnent chaque entrée). L'affichage,
// lui, regroupe les répétitions pour ne pas écrire « Fromage · Fromage ».

import type { SelectedModifiers } from './types.js';

function keyOf(groupName: string, optionLabel: string): string {
  return `${groupName}\u0000${optionLabel}`;
}

/** Nombre d'occurrences d'une option dans une sélection. */
export function countModifierOption(
  modifiers: SelectedModifiers,
  groupName: string,
  optionLabel: string,
): number {
  let n = 0;
  for (const m of modifiers) {
    if (m.group_name === groupName && m.option_label === optionLabel) n += 1;
  }
  return n;
}

export interface GroupedModifierOption {
  group_name: string;
  option_label: string;
  count: number;
}

/** Options regroupées (groupe + libellé), dans l'ordre de première apparition. */
export function groupModifierOptions(
  modifiers: readonly { group_name: string; option_label: string }[],
): GroupedModifierOption[] {
  const byKey = new Map<string, GroupedModifierOption>();
  const out: GroupedModifierOption[] = [];
  for (const m of modifiers) {
    const key = keyOf(m.group_name, m.option_label);
    const seen = byKey.get(key);
    if (seen) {
      seen.count += 1;
    } else {
      const entry = { group_name: m.group_name, option_label: m.option_label, count: 1 };
      byKey.set(key, entry);
      out.push(entry);
    }
  }
  return out;
}

/**
 * Libellés d'affichage, dans l'ordre de première apparition, une option
 * répétée devenant « 2× Libellé ».
 */
export function formatModifierLabels(
  modifiers: readonly { group_name: string; option_label: string }[],
): string[] {
  return groupModifierOptions(modifiers).map((g) =>
    g.count > 1 ? `${g.count}× ${g.option_label}` : g.option_label,
  );
}
