// packages/domain/src/combos/stock.ts
//
// Stock des composants d'un combo, vu depuis la sélection du caissier.
//
// Le serveur refuse la vente d'un article de vitrine dont le compteur ne couvre
// pas la quantité (famille `_record_sale_stock`, erreur P0002). Un combo dont un
// composant est épuisé échouait donc au paiement, sans que le configurateur ne
// l'ait signalé. Ces helpers portent la même arithmétique côté client.
import type { ComboDefinition, ComboSelection } from './types.js';

export interface PickedStock {
  label: string;
  /** Sélections du composant, tous groupes confondus. */
  picked: number;
  /** Pièces vendables connues. */
  left: number;
}

/** Composants à stock limité, avec le total de leurs sélections. */
export function pickedStock(
  def: ComboDefinition,
  sel: ComboSelection[],
): Map<string, PickedStock> {
  const out = new Map<string, PickedStock>();
  for (const group of def.groups) {
    const chosen = sel.find((s) => s.group_id === group.id)?.option_ids ?? [];
    for (const option of group.options) {
      if (option.stock_left === undefined || option.stock_left === null) continue;
      const entry = out.get(option.component_product_id)
        ?? { label: option.label, picked: 0, left: option.stock_left };
      if (chosen.includes(option.id)) entry.picked += 1;
      out.set(option.component_product_id, entry);
    }
  }
  return out;
}

/**
 * Pièces encore disponibles pour cette option dans ce groupe, une fois déduites
 * les AUTRES sélections du même composant (autres groupes, ou autre option du
 * même groupe pointant le même produit). `null` = pas de limite connue.
 */
export function optionStockLeft(
  def: ComboDefinition,
  sel: ComboSelection[],
  groupId: string,
  optionId: string,
): number | null {
  const group = def.groups.find((g) => g.id === groupId);
  const option = group?.options.find((o) => o.id === optionId);
  if (option?.stock_left === undefined || option.stock_left === null) return null;
  let elsewhere = 0;
  for (const g of def.groups) {
    const chosen = sel.find((s) => s.group_id === g.id)?.option_ids ?? [];
    for (const o of g.options) {
      if (g.id === groupId && o.id === optionId) continue;
      if (o.component_product_id === option.component_product_id && chosen.includes(o.id)) {
        elsewhere += 1;
      }
    }
  }
  return Math.max(option.stock_left - elsewhere, 0);
}

/**
 * Sélection par défaut (options `is_default`) qui ne retient jamais un
 * composant que le stock ne couvre plus : un défaut épuisé laisse le groupe
 * vide, et le caissier choisit.
 */
export function defaultSelection(def: ComboDefinition): ComboSelection[] {
  const used = new Map<string, number>();
  return def.groups.map((g) => ({
    group_id: g.id,
    option_ids: g.options
      .filter((o) => {
        if (!o.is_default) return false;
        if (o.stock_left === undefined || o.stock_left === null) return true;
        const n = used.get(o.component_product_id) ?? 0;
        if (n >= o.stock_left) return false;
        used.set(o.component_product_id, n + 1);
        return true;
      })
      .map((o) => o.id),
  }));
}
