// ADR-058 — disponibilité d'une tuile : vitrine toujours vendable, combo Delight
// en ligne seulement, aucun repère de stock bas sur un produit de vitrine.
import { describe, expect, it } from 'vitest';
import type { Product } from '@breakery/domain';
import { lowStockText, productUnavailableLabel } from '../productAvailability';

function product(overrides: Partial<Product> = {}): Product {
  return { id: 'p', sku: 'S', name: 'Croissant', category_id: 'c', retail_price: 10000, wholesale_price: null,
    product_type: 'finished', image_url: null, current_stock: null, is_active: true, is_favorite: false,
    track_inventory: true, is_sellable: true, ...overrides };
}

describe('productUnavailableLabel', () => {
  it('keeps a display product sellable even when an old snapshot said sold out', () => {
    expect(productUnavailableLabel(product({ is_display_item: true, is_sellable: false }), true)).toBeNull();
    expect(productUnavailableLabel(product({ is_display_item: true, is_sellable: false }), false)).toBeNull();
  });
  it('keeps the server verdict for other products', () => {
    expect(productUnavailableLabel(product({ is_sellable: false }), true)).toBe('Sold out');
  });
  it('offers the Delight combo online only', () => {
    const delight = product({ product_type: 'combo', is_delight_combo: true });
    expect(productUnavailableLabel(delight, true)).toBeNull();
    expect(productUnavailableLabel(delight, false)).toBe('Online only');
    expect(productUnavailableLabel(product({ product_type: 'combo' }), false)).toBeNull();
  });
});

describe('lowStockText', () => {
  it('never flags a display product', () => {
    expect(lowStockText(product({ is_display_item: true, current_stock: 2 }))).toBeNull();
  });
  it('flags a known low general stock', () => {
    expect(lowStockText(product({ current_stock: 2 }))).toBe('Low stock · 2 left');
    expect(lowStockText(product({ current_stock: null }))).toBeNull();
  });
});
