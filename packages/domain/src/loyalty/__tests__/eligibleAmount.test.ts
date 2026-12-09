// ADR-064 décision 2 — prévision client du montant éligible. Les cas suivent
// ceux de supabase/tests/adr064_loyalty_card.test.sql, côté panier.
import { describe, it, expect } from 'vitest';
import type { Cart, CartItem } from '../../types/index.js';
import type { AppliedPromotion } from '../../promotions/types.js';
import { previewLoyaltyEligibleAmount, type LoyaltyEligibleProduct, type LoyaltyPromotionScope } from '../eligibleAmount';

const line = (id: string, product_id: string, unit_price: number, extra: Partial<CartItem> = {}): CartItem => ({
  id, product_id, name: id, unit_price, quantity: 1, modifiers: [], ...extra,
});

const PRODUCTS: Record<string, LoyaltyEligibleProduct> = {
  bread: { retail_price: 40_000, category_id: 'cat-bread', product_type: 'finished' },
  cake: { retail_price: 60_000, category_id: 'cat-cake', product_type: 'finished' },
  delight: { retail_price: 45_000, category_id: 'cat-combo', product_type: 'combo', is_delight_combo: true },
  combo: { retail_price: 70_000, category_id: 'cat-combo', product_type: 'combo' },
};
const productOf = (id: string) => PRODUCTS[id];

const cart = (items: CartItem[], extra: Partial<Cart> = {}): Cart => ({ items, order_type: 'take_out', ...extra });

const applied = (promotion_id: string, type: AppliedPromotion['type'], amount: number, scope_line_id?: string): AppliedPromotion => ({
  promotion_id, slug: promotion_id, name: promotion_id, type, amount, description: promotion_id,
  ...(scope_line_id ? { scope_line_id } : {}),
});

const promo = (id: string, extra: Partial<LoyaltyPromotionScope>): LoyaltyPromotionScope => ({
  id, type: 'percentage', scope: 'cart', scope_product_ids: [], scope_category_ids: [],
  bogo_trigger_product_ids: [], bogo_reward_product_ids: [], bundle_product_ids: [], ...extra,
});

describe('previewLoyaltyEligibleAmount', () => {
  it('counts every undiscounted line (tax included: total unchanged)', () => {
    const c = cart([line('l1', 'bread', 40_000), line('l2', 'cake', 60_000)]);
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1 })).toBe(100_000);
  });

  it('adds the tax in exclusive mode, like the ticket total', () => {
    const c = cart([line('l1', 'cake', 60_000)]);
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1, taxInclusive: false })).toBe(66_000);
  });

  it('excludes a Morning Delight combo but keeps an ordinary combo', () => {
    const c = cart([line('l1', 'delight', 45_000, { product_type: 'combo' }), line('l2', 'combo', 70_000, { product_type: 'combo' })]);
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1 })).toBe(70_000);
  });

  it('excludes a line discount, a promo gift, a promotion line and a cancelled line', () => {
    const c = cart([
      line('l1', 'cake', 60_000),
      line('l2', 'bread', 40_000, { discount: { type: 'percentage', value: 10, amount: 4_000, reason: 'staff meal' } }),
      line('l3', 'bread', 0, { is_promo_gift: true, promotion_id: 'p-gift' }),
      line('l4', 'bread', 40_000, { is_cancelled: true }),
    ]);
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1 })).toBe(60_000);
  });

  it('excludes a line priced below retail by a customer category (combo exempt)', () => {
    const c = cart([line('l1', 'cake', 50_000), line('l2', 'bread', 40_000), line('l3', 'combo', 60_000, { product_type: 'combo' })]);
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1 })).toBe(100_000);
  });

  it('gives nothing when a cart-level discount applies', () => {
    const c = cart([line('l1', 'cake', 60_000)], { cartDiscount: { type: 'fixed_amount', value: 5_000, amount: 5_000, reason: 'regular' } });
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1 })).toBe(0);
  });

  it('gives nothing when a ticket-wide promotion applies', () => {
    const c = cart([line('l1', 'cake', 60_000)]);
    const input = { cart: c, productOf, taxRate: 0.1, appliedPromotions: [applied('p-cart', 'threshold', 5_000)] };
    expect(previewLoyaltyEligibleAmount(input)).toBe(0);
    expect(previewLoyaltyEligibleAmount({ ...input, promotions: [promo('p-cart', { type: 'threshold' })] })).toBe(0);
  });

  it('treats a promotion missing from the catalogue as ticket-wide (server mirror)', () => {
    const c = cart([line('l1', 'cake', 60_000)]);
    expect(previewLoyaltyEligibleAmount({
      cart: c, productOf, taxRate: 0.1, appliedPromotions: [applied('p-gone', 'percentage', 1_000)], promotions: [],
    })).toBe(0);
  });

  it('excludes only the lines a product- or category-scoped promotion targets', () => {
    const c = cart([line('l1', 'cake', 60_000), line('l2', 'bread', 40_000)]);
    const base = { cart: c, productOf, taxRate: 0.1 };
    expect(previewLoyaltyEligibleAmount({
      ...base, appliedPromotions: [applied('p-prod', 'percentage', 6_000)],
      promotions: [promo('p-prod', { scope: 'product', scope_product_ids: ['cake'] })],
    })).toBe(40_000);
    expect(previewLoyaltyEligibleAmount({
      ...base, appliedPromotions: [applied('p-cat', 'fixed_amount', 4_000)],
      promotions: [promo('p-cat', { type: 'fixed_amount', scope: 'category', scope_category_ids: ['cat-bread'] })],
    })).toBe(60_000);
  });

  it('excludes bogo trigger/reward and bundle lines', () => {
    const c = cart([line('l1', 'cake', 60_000), line('l2', 'bread', 40_000), line('l3', 'combo', 70_000, { product_type: 'combo' })]);
    expect(previewLoyaltyEligibleAmount({
      cart: c, productOf, taxRate: 0.1,
      appliedPromotions: [applied('p-bogo', 'bogo', 1_000), applied('p-bundle', 'bundle', 1_000)],
      promotions: [
        promo('p-bogo', { type: 'bogo', scope: null, bogo_trigger_product_ids: ['cake'] }),
        promo('p-bundle', { type: 'bundle', scope: null, bundle_product_ids: ['bread'] }),
      ],
    })).toBe(70_000);
  });

  it('without a catalogue, uses the targeted line of the application', () => {
    const c = cart([line('l1', 'cake', 60_000), line('l2', 'bread', 40_000)]);
    expect(previewLoyaltyEligibleAmount({
      cart: c, productOf, taxRate: 0.1, appliedPromotions: [applied('p-line', 'percentage', 6_000, 'l1')],
    })).toBe(40_000);
  });

  it('ignores a promotion application of zero', () => {
    const c = cart([line('l1', 'cake', 60_000)]);
    expect(previewLoyaltyEligibleAmount({
      cart: c, productOf, taxRate: 0.1, appliedPromotions: [applied('p-cart', 'threshold', 0)],
    })).toBe(60_000);
  });

  it('subtracts the voucher used, floor 0', () => {
    const c = cart([line('l1', 'cake', 60_000), line('l2', 'bread', 40_000)]);
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1, redemptionAmount: 30_000 })).toBe(70_000);
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1, redemptionAmount: 200_000 })).toBe(0);
  });

  it('counts a line whose product is unknown (known preview gap)', () => {
    const c = cart([line('l1', 'variant-x', 10_000)]);
    expect(previewLoyaltyEligibleAmount({ cart: c, productOf, taxRate: 0.1 })).toBe(10_000);
  });
});
