// packages/domain/src/combos/stock.ts
//
// Disponibilité des composants d'un combo, vue depuis la sélection du caissier.
//
// ADR-058 (spécification 058x, sections 5 et 9) — la vitrine ne refuse plus la
// vente : aucun composant ordinaire n'est limité côté client, et la caisse ne
// connaît plus aucune quantité. Seul le combo Delight garde une limite : ses
// viennoiseries `delight_reserve` prennent sur la réserve du jour, que le
// serveur décrit par un booléen (« Available » / « Sold out »). Le refus au
// paiement (`delight_reserve_exhausted`) reste possible : la lecture ignore les
// paniers en cours et les autres terminaux.
import type { ComboDefinition, ComboOption, ComboSelection } from './types.js';

export function isOptionSoldOut(option: ComboOption): boolean {
  return option.reserve_availability === 'sold_out';
}

/** Libellés des options retenues que la réserve ne couvre plus. */
export function soldOutPicks(def: ComboDefinition, sel: ComboSelection[]): string[] {
  const out: string[] = [];
  for (const group of def.groups) {
    const chosen = sel.find((s) => s.group_id === group.id)?.option_ids ?? [];
    for (const option of group.options) {
      if (chosen.includes(option.id) && isOptionSoldOut(option) && !out.includes(option.label)) {
        out.push(option.label);
      }
    }
  }
  return out;
}

/**
 * Sélection par défaut (options `is_default`) qui ne retient jamais une option
 * épuisée : un défaut épuisé laisse le groupe vide, et le caissier choisit.
 */
export function defaultSelection(def: ComboDefinition): ComboSelection[] {
  return def.groups.map((g) => ({
    group_id: g.id,
    option_ids: g.options.filter((o) => o.is_default && !isOptionSoldOut(o)).map((o) => o.id),
  }));
}
