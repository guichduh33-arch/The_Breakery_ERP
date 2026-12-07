// apps/pos/src/features/combos/hooks/__tests__/useComboComponentStock.test.ts
//
// Règle de lecture du stock des composants : seuls les articles de vitrine sont
// limités, et une ligne `display_stock` absente vaut 0 (le serveur la traite
// ainsi : COALESCE(quantity, 0) dans la famille `_record_sale_stock`).
import { describe, it, expect, vi } from 'vitest';
import type { OperationalProduct } from '@/lib/operationalProducts';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

import { componentStockMap } from '../useComboComponentStock';

function product(id: string, is_display_item: boolean, quantity: number | null | undefined): OperationalProduct {
  return {
    id,
    is_display_item,
    display_stock: quantity === undefined ? null : { quantity },
  } as unknown as OperationalProduct;
}

describe('componentStockMap', () => {
  it('limits display items only, missing counter = 0, never negative or fractional', () => {
    const map = componentStockMap([
      product('croissant', true, 3),
      product('no-row', true, undefined),
      product('null-qty', true, null),
      product('negative', true, -2),
      product('half', true, 1.5),
      product('latte', false, 0),
    ]);
    expect(Object.fromEntries(map)).toEqual({
      croissant: 3,
      'no-row': 0,
      'null-qty': 0,
      negative: 0,
      half: 1,
    });
  });
});
