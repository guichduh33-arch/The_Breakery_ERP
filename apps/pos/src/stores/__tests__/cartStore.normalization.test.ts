// Une remise, une promotion ou un bon doit suivre le panier dans la même écriture.
import { beforeEach, describe, expect, it } from 'vitest';
import { calculateTotals, DEFAULT_LOYALTY_CONFIG, type CartItem, type Discount } from '@breakery/domain';
import { useCartStore } from '../cartStore';
import { mergePersistedCart } from '../cartNormalization';

const { pointsPerVoucher, voucherValue } = DEFAULT_LOYALTY_CONFIG;
const item = (id: string, price: number): CartItem => ({ id, product_id: id, name: id, unit_price: price, quantity: 1, modifiers: [] });
const discount: Discount = { type: 'percentage', value: 10, amount: 10_000, reason: 'Regular', authorized_by: 'm1' };
const state = () => useCartStore.getState();
const total = () => calculateTotals(state().cart, 0.1).total;

beforeEach(() => {
  useCartStore.setState({
    cart: { items: [item('a', 100_000)], order_type: 'take_out' }, lockedItemIds: [], printedItemIds: [],
    attachedCustomer: null, pickedUpOrderId: null, appliedPromotions: [], dismissedPromotionIds: new Set(),
  });
});

describe('cartStore — reductions follow the cart', () => {
  it('removing the last line under a promotion does not leave an impossible total', () => {
    state().setAppliedPromotions([{ promotion_id: 'p', slug: 'p', name: 'P', type: 'fixed_amount', amount: 5_000, description: 'P' }]);
    expect(state().cart.promotionTotal).toBe(5_000);
    state().remove('a');
    expect(total()).toBe(0);
  });

  it('removing the last line under a voucher releases the voucher', () => {
    state().setRedeemPoints(pointsPerVoucher);
    state().remove('a');
    expect(total()).toBe(0);
    expect(state().cart.loyaltyPointsToRedeem).toBeUndefined();
  });

  it('recomputes percentage discounts after a quantity change', () => {
    state().setCartDiscount(discount);
    state().update('a', 2);
    expect(state().cart.cartDiscount?.amount).toBe(20_000);
    state().setCartDiscount(null);
    state().setLineDiscount('a', { ...discount, amount: 20_000 });
    state().update('a', 3);
    expect(state().cart.items[0]?.discount?.amount).toBe(30_000);
  });

  it('does not carry an order discount over to the next customer', () => {
    state().setCartDiscount(discount);
    state().remove('a');
    expect(state().cart.cartDiscount).toBeUndefined();
  });

  it('undo brings back the discount and voucher the removal dropped', () => {
    state().setRedeemPoints(pointsPerVoucher);
    state().setCartDiscount(discount);
    const before = state().cart;
    state().remove('a');
    state().restoreLine(before.items[0]!, 0, before);
    expect(state().cart.cartDiscount?.value).toBe(10);
    expect(state().cart.loyaltyPointsToRedeem).toBe(pointsPerVoucher);
  });

  it('undo does not bring back what the cashier removed since', () => {
    useCartStore.setState({ cart: { ...state().cart, items: [item('a', 100_000), item('b', 100_000)] } });
    state().setRedeemPoints(pointsPerVoucher);
    state().setCartDiscount(discount);
    const before = state().cart;
    state().remove('a');
    state().setCartDiscount(null);
    state().setRedeemPoints(0);
    state().restoreLine(before.items[0]!, 0, before);
    expect(state().cart.cartDiscount).toBeUndefined();
    expect(state().cart.loyaltyPointsToRedeem ?? 0).toBe(0);
  });

  it('caps a voucher when a sent line is cancelled', () => {
    state().setRedeemPoints(pointsPerVoucher);
    state().markCancelled('a');
    expect(total()).toBe(0);
  });

  it('repairs a cart saved by an earlier version', () => {
    const merged = mergePersistedCart(
      { cart: { items: [], order_type: 'take_out', loyaltyPointsToRedeem: pointsPerVoucher } }, state(),
    );
    expect(voucherValue).toBeGreaterThan(0);
    expect(calculateTotals(merged.cart, 0.1).total).toBe(0);
  });

  it('restoring a removed gift line re-enables its promotion', () => {
    const gift: CartItem = { ...item('gift-p', 0), is_promo_gift: true, promotion_id: 'p' };
    useCartStore.setState((s) => ({ cart: { ...s.cart, items: [...s.cart.items, gift] } }));
    state().remove('gift-p');
    expect(state().dismissedPromotionIds.has('p')).toBe(true);
    state().restoreLine(gift, 1);
    expect(state().dismissedPromotionIds.has('p')).toBe(false);
  });
});
