import { describe, expect, it } from 'vitest';
import type { Cart, CartItem } from '../../types/index.js';
import type { Discount } from '../../discounts/types.js';
import { calculateTotals } from '../calculateTotals.js';
import { calculateCartTotals, normalizeCart } from '../normalizeCart.js';
import { DEFAULT_LOYALTY_CONFIG } from '../../loyalty/config.js';

const line = (id: string, price: number, quantity = 1, extra: Partial<CartItem> = {}): CartItem =>
  ({ id, product_id: id, name: id, unit_price: price, quantity, modifiers: [], ...extra });
const pct = (value: number, amount: number): Discount => ({ type: 'percentage', value, amount, reason: 'Regular' });
const cart = (items: CartItem[], extra: Partial<Cart> = {}): Cart => ({ items, order_type: 'take_out', ...extra });
const { pointsPerVoucher, voucherValue } = DEFAULT_LOYALTY_CONFIG;

/** Total que le serveur calcule à partir des montants transmis. */
const serverTotal = (c: Cart): number => c.items.reduce((s, i) => s + i.unit_price * i.quantity - (i.discount?.amount ?? 0), 0)
  - (c.promotionTotal ?? 0) - ((c.loyaltyPointsToRedeem ?? 0) / pointsPerVoucher) * voucherValue - (c.cartDiscount?.amount ?? 0);

describe('normalizeCart', () => {
  it('follows a percentage order discount when an item is added', () => {
    const c = normalizeCart(cart([line('a', 100_000), line('b', 50_000)], { cartDiscount: pct(10, 10_000) }));
    expect(c.cartDiscount?.amount).toBe(15_000);
    expect(calculateTotals(c, 0.1).total).toBe(serverTotal(c));
  });

  it('follows a percentage line discount when the quantity changes', () => {
    const c = normalizeCart(cart([line('a', 100_000, 2, { discount: pct(10, 10_000) })]));
    expect(c.items[0]?.discount?.amount).toBe(20_000);
    expect(calculateTotals(c, 0.1).total).toBe(serverTotal(c));
  });

  it('rebases the order discount after a promotion and a voucher', () => {
    const c = normalizeCart(cart([line('a', voucherValue * 4)], {
      promotionTotal: 5_000, loyaltyPointsToRedeem: pointsPerVoucher, cartDiscount: pct(10, 1),
    }));
    expect(c.cartDiscount?.amount).toBe(Math.round((voucherValue * 3 - 5_000) * 0.1));
    expect(calculateTotals(c, 0.1).total).toBe(serverTotal(c));
  });

  it('caps a promotion and a voucher at the remaining items', () => {
    const c = normalizeCart(cart([line('a', voucherValue)], { promotionTotal: voucherValue + 5_000, loyaltyPointsToRedeem: pointsPerVoucher }));
    expect(c.promotionTotal).toBe(voucherValue);
    expect(c.loyaltyPointsToRedeem).toBeUndefined();
    expect(calculateTotals(c, 0.1).total).toBe(0);
  });

  it('drops order-level reductions when nothing is left to sell', () => {
    const c = normalizeCart(cart([], { promotionTotal: 5_000, loyaltyPointsToRedeem: pointsPerVoucher, cartDiscount: pct(10, 1_000) }));
    expect(c.cartDiscount).toBeUndefined();
    expect(c.loyaltyPointsToRedeem).toBeUndefined();
    expect(calculateTotals(c, 0.1).total).toBe(0);
  });

  it('never changes a line the server already recorded', () => {
    const saved = line('a', 100_000, 1, { server_id: 's', server_line_total: 100_000, discount: pct(10, 9_999) });
    const c = cart([saved]);
    expect(normalizeCart(c)).toBe(c);
  });

  it('keeps the same object when nothing has to change', () => {
    const c = cart([line('a', 100_000)], { cartDiscount: pct(10, 10_000), loyaltyPointsToRedeem: 0 });
    expect(normalizeCart(c)).toBe(c);
  });

  it('calculateCartTotals does not throw on a stale cart', () => {
    expect(calculateCartTotals(cart([], { promotionTotal: 5_000 }), 0.1).total).toBe(0);
  });
});
