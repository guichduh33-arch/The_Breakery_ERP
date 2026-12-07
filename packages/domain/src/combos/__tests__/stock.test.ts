// packages/domain/src/combos/__tests__/stock.test.ts
//
// Stock des composants de combo : un article de vitrine épuisé ne doit plus
// passer la validation (le serveur le refuse au paiement, P0002).
import { describe, it, expect } from 'vitest';
import { defaultSelection, optionStockLeft, pickedStock } from '../stock.js';
import { validateSelection } from '../validateSelection.js';
import type { ComboDefinition, ComboOption } from '../types.js';

function opt(id: string, product: string, stock_left: number | null | undefined, is_default = false): ComboOption {
  const base = { id, component_product_id: product, label: id, surcharge: 0, is_default, sort_order: 0 };
  return stock_left === undefined ? base : { ...base, stock_left };
}

function single(id: string, options: ComboOption[]) {
  return { id, name: id, group_type: 'single' as const, is_required: true, min_select: 1, max_select: 1, sort_order: 0, options };
}

// Même forme que « Morning Delight » : la même viennoiserie dans deux groupes.
const def: ComboDefinition = {
  combo_product_id: 'c',
  name: 'Morning',
  base_price: 60000,
  groups: [
    single('g1', [opt('mini', 'p-mini', 0, true), opt('almond', 'p-almond', 1), opt('coffee', 'p-coffee', undefined)]),
    single('g2', [opt('almond', 'p-almond', 1, true), opt('choco', 'p-choco', 7)]),
  ],
};

describe('combo component stock', () => {
  it('drops a default that is out of stock, keeps the others', () => {
    expect(defaultSelection(def)).toEqual([
      { group_id: 'g1', option_ids: [] },
      { group_id: 'g2', option_ids: ['almond'] },
    ]);
  });

  it('never pre-selects the same component beyond its stock', () => {
    const twice: ComboDefinition = {
      ...def,
      groups: [single('a', [opt('x', 'p-x', 1, true)]), single('b', [opt('x', 'p-x', 1, true)])],
    };
    expect(defaultSelection(twice)).toEqual([
      { group_id: 'a', option_ids: ['x'] },
      { group_id: 'b', option_ids: [] },
    ]);
  });

  it('refuses an out-of-stock pick', () => {
    const r = validateSelection(def, [
      { group_id: 'g1', option_ids: ['mini'] },
      { group_id: 'g2', option_ids: ['choco'] },
    ]);
    expect(r).toEqual({ ok: false, errors: ['"mini": out of stock'] });
  });

  it('refuses the same component picked in two groups beyond its stock', () => {
    const r = validateSelection(def, [
      { group_id: 'g1', option_ids: ['almond'] },
      { group_id: 'g2', option_ids: ['almond'] },
    ]);
    expect(r).toEqual({ ok: false, errors: ['"almond": only 1 left (selected 2)'] });
  });

  it('accepts picks within stock and components without a known limit', () => {
    expect(validateSelection(def, [
      { group_id: 'g1', option_ids: ['coffee'] },
      { group_id: 'g2', option_ids: ['almond'] },
    ])).toEqual({ ok: true });
  });

  it('counts another option of the SAME group pointing at the same product', () => {
    const dup: ComboDefinition = {
      ...def,
      groups: [{ ...single('m', [opt('a1', 'p-a', 1), opt('a2', 'p-a', 1)]), group_type: 'multi', max_select: 2 }],
    };
    const sel = [{ group_id: 'm', option_ids: ['a1'] }];
    expect(optionStockLeft(dup, sel, 'm', 'a2')).toBe(0);
    expect(optionStockLeft(dup, sel, 'm', 'a1')).toBe(1);
  });

  it('counts the other groups when telling what is left for one option', () => {
    const sel = [{ group_id: 'g1', option_ids: ['almond'] }, { group_id: 'g2', option_ids: [] }];
    expect(optionStockLeft(def, sel, 'g2', 'almond')).toBe(0);
    expect(optionStockLeft(def, sel, 'g1', 'almond')).toBe(1);
    expect(optionStockLeft(def, sel, 'g1', 'coffee')).toBeNull();
    expect(pickedStock(def, sel).get('p-almond')).toEqual({ label: 'almond', picked: 1, left: 1 });
  });
});
