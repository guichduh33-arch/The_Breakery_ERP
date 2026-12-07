// ADR-058 — lecture de la réserve Delight : forme stricte de la réponse et
// pose des étiquettes sur le seul combo Delight.
import { describe, expect, it, vi } from 'vitest';
import type { ComboDefinition } from '@breakery/domain';

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }));

import { parseDelightAvailability, withDelightAvailability } from '../useDelightAvailability';

const DEF: ComboDefinition = {
  combo_product_id: 'combo-1',
  name: 'Delight',
  base_price: 30_000,
  groups: [{
    id: 'g1', name: 'Pastry', group_type: 'single', is_required: true,
    min_select: 1, max_select: 1, sort_order: 1,
    options: [
      { id: 'croissant', component_product_id: 'croissant', label: 'Croissant', surcharge: 0, is_default: true, sort_order: 0 },
      { id: 'pain-choc', component_product_id: 'pain-choc', label: 'Pain au chocolat', surcharge: 0, is_default: false, sort_order: 1 },
      { id: 'coffee', component_product_id: 'coffee', label: 'Coffee', surcharge: 0, is_default: false, sort_order: 2 },
    ],
  }],
};

describe('parseDelightAvailability', () => {
  it('maps product_id to available', () => {
    const map = parseDelightAvailability({
      business_day: '2026-12-07',
      products: [{ product_id: 'croissant', available: true }, { product_id: 'pain-choc', available: false }],
    });
    expect(map.get('croissant')).toBe(true);
    expect(map.get('pain-choc')).toBe(false);
    expect(map.size).toBe(2);
  });

  it('rejects a malformed response instead of treating it as empty', () => {
    expect(() => parseDelightAvailability(null)).toThrow();
    expect(() => parseDelightAvailability({ products: null })).toThrow();
    expect(() => parseDelightAvailability({ products: [{ product_id: 'x', available: 'yes' }] })).toThrow();
    expect(() => parseDelightAvailability({ products: [{ product_id: 'x', available: true, quantity: 3 }] })).not.toThrow();
  });
});

describe('withDelightAvailability', () => {
  const availability = new Map([['croissant', true], ['pain-choc', false]]);

  it('tags only reserve options of a Delight combo', () => {
    const out = withDelightAvailability({ ...DEF, is_delight_combo: true }, availability);
    const [croissant, painChoc, coffee] = out.groups[0]!.options;
    expect(croissant!.reserve_availability).toBe('available');
    expect(painChoc!.reserve_availability).toBe('sold_out');
    expect(coffee!.reserve_availability).toBeUndefined();
  });

  it('leaves an ordinary combo untouched', () => {
    expect(withDelightAvailability(DEF, availability)).toBe(DEF);
  });

  it('leaves the definition untouched while availability is unknown', () => {
    const def = { ...DEF, is_delight_combo: true };
    expect(withDelightAvailability(def, null)).toBe(def);
  });
});
