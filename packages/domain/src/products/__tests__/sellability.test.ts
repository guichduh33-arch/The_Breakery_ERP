import { describe, it, expect } from 'vitest';
import { isSellable } from '../sellability.js';

describe('isSellable', () => {
  it('ADR-058 — a display product is always sellable, whatever the counters say', () => {
    expect(isSellable({ is_display_item: true, is_sellable: false, track_inventory: true, current_stock: 0 })).toBe(true);
    expect(isSellable({ is_display_item: true, track_inventory: true, current_stock: null })).toBe(true);
    expect(isSellable({ is_display_item: true })).toBe(true);
  });
  it('the server verdict wins for a non-display product', () => {
    expect(isSellable({ is_display_item: false, is_sellable: false, track_inventory: false, current_stock: 9 })).toBe(false);
    expect(isSellable({ is_display_item: false, is_sellable: true, track_inventory: true, current_stock: 0 })).toBe(true);
  });
  it('legacy snapshot: untracked product is always sellable even at 0 stock', () => {
    expect(isSellable({ track_inventory: false, current_stock: 0 })).toBe(true);
  });
  it('legacy snapshot: tracked product reads the general stock', () => {
    expect(isSellable({ track_inventory: true, current_stock: 2 })).toBe(true);
    expect(isSellable({ track_inventory: true, current_stock: 0 })).toBe(false);
    expect(isSellable({ track_inventory: true, current_stock: null })).toBe(false);
  });
  it('undefined track_inventory (legacy rows) behaves as tracked', () => {
    expect(isSellable({ current_stock: 0 })).toBe(false);
  });
});
