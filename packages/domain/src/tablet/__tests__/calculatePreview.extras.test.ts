import { describe, it, expect } from 'vitest';
import { calculatePreview, extraAddTotalOf } from '../calculatePreview';
import type { TabletCart, TabletExtraAdd } from '../types';

// ADR-074 — extras ajoutés à un article déjà envoyé.

const cheese = { group_name: 'Extra', option_label: 'Cheese', price_adjustment: 5000 };
const ham = { group_name: 'Extra', option_label: 'Ham', price_adjustment: 8000 };

const extra: TabletExtraAdd = {
  order_item_id: 'oi-1',
  product_id: 'p1',
  name: 'Sandwich',
  quantity: 2,
  modifiers: [cheese, cheese, ham],
};

describe('extraAddTotalOf', () => {
  it('multiplie les ajustements par la quantité de la ligne', () => {
    expect(extraAddTotalOf(extra)).toBe(36000);
  });
});

describe('calculatePreview avec extras', () => {
  it('ajoute les extras au total des nouveaux articles', () => {
    const cart: TabletCart = {
      items: [{ id: 'l1', product_id: 'p2', name: 'Latte', unit_price: 30000, quantity: 1, modifiers: [] }],
      tableNumber: '4',
      orderType: 'dine_in',
      extras: [extra],
    };
    expect(calculatePreview(cart, 0.1, true).items_total).toBe(66000);
  });

  it('compte des extras seuls, sans nouvel article', () => {
    const cart: TabletCart = { items: [], tableNumber: '4', orderType: 'dine_in', extras: [extra] };
    expect(calculatePreview(cart, 0.1, true).total).toBe(36000);
  });
});
