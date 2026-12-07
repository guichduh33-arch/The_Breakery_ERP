// packages/domain/src/combos/__tests__/stock.test.ts
//
// ADR-058 — disponibilité des composants de combo : seule la réserve Delight
// limite encore un choix ; la vitrine ne bloque plus la vente.
import { describe, it, expect } from 'vitest';
import { defaultSelection, isOptionSoldOut, soldOutPicks } from '../stock.js';
import { validateSelection } from '../validateSelection.js';
import type { ComboDefinition, ComboOption } from '../types.js';

function opt(id: string, availability?: 'available' | 'sold_out', is_default = false): ComboOption {
  const base = { id, component_product_id: `p-${id}`, label: id, surcharge: 0, is_default, sort_order: 0 };
  return availability === undefined ? base : { ...base, reserve_availability: availability };
}

function single(id: string, options: ComboOption[]) {
  return { id, name: id, group_type: 'single' as const, is_required: true, min_select: 1, max_select: 1, sort_order: 0, options };
}

// Même forme que « Morning Delight » : viennoiseries de la réserve et boisson.
const def: ComboDefinition = {
  combo_product_id: 'c',
  name: 'Morning Delight',
  base_price: 60000,
  is_delight_combo: true,
  groups: [
    single('pastry', [opt('almond', 'sold_out', true), opt('cruffin', 'available')]),
    single('drink', [opt('coffee', undefined, true)]),
  ],
};

describe('combo component availability (ADR-058)', () => {
  it('drops a sold-out default, keeps the others', () => {
    expect(defaultSelection(def)).toEqual([
      { group_id: 'pastry', option_ids: [] },
      { group_id: 'drink', option_ids: ['coffee'] },
    ]);
  });

  it('refuses a sold-out reserve pick, without any quantity in the message', () => {
    const r = validateSelection(def, [
      { group_id: 'pastry', option_ids: ['almond'] },
      { group_id: 'drink', option_ids: ['coffee'] },
    ]);
    expect(r).toEqual({ ok: false, errors: ['"almond": sold out'] });
  });

  it('accepts an available reserve pick and components without availability', () => {
    expect(validateSelection(def, [
      { group_id: 'pastry', option_ids: ['cruffin'] },
      { group_id: 'drink', option_ids: ['coffee'] },
    ])).toEqual({ ok: true });
  });

  it('never limits an ordinary component, even picked twice', () => {
    const twice: ComboDefinition = {
      ...def,
      is_delight_combo: false,
      groups: [single('a', [opt('x', undefined, true)]), single('b', [opt('x', undefined, true)])],
    };
    expect(defaultSelection(twice)).toEqual([
      { group_id: 'a', option_ids: ['x'] },
      { group_id: 'b', option_ids: ['x'] },
    ]);
    expect(soldOutPicks(twice, defaultSelection(twice))).toEqual([]);
  });

  it('reads sold-out from the reserve flag only', () => {
    expect(isOptionSoldOut(opt('a', 'sold_out'))).toBe(true);
    expect(isOptionSoldOut(opt('b', 'available'))).toBe(false);
    expect(isOptionSoldOut(opt('c'))).toBe(false);
  });
});
