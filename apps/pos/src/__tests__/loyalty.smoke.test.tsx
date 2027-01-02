// apps/pos/src/__tests__/loyalty.smoke.test.tsx
/// <reference types="@testing-library/jest-dom" />
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useCartStore } from '@/stores/cartStore';
import { ActiveOrderPanel } from '@/features/cart/ActiveOrderPanel';
import { BottomActionBar } from '@/features/cart/BottomActionBar';
import type { Customer, CustomerCategory } from '@breakery/domain';
import type { CustomerWithCategory } from '@/stores/cartTypes';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  Toaster: () => null,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { setSession: vi.fn(), signOut: vi.fn().mockResolvedValue({}), getSession: vi.fn().mockResolvedValue({ data: { session: null } }) },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn().mockResolvedValue({ data: [], error: null }),
          not: vi.fn(() => ({ not: vi.fn().mockResolvedValue({ data: [], error: null }) })),
        })),
        not: vi.fn(() => ({ not: vi.fn().mockResolvedValue({ data: [], error: null }) })),
      })),
    })),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  },
  supabaseUrl: 'http://localhost:54321',
}));

const GOLD_CUSTOMER: Customer = {
  id: 'cust-gold-uuid',
  name: 'Loyal Gold Customer',
  phone: '+62833333333',
  email: null,
  customer_type: 'retail',
  loyalty_points: 2500,
  lifetime_points: 2500,
  total_spent: 0,
  total_visits: 0,
  last_visit_at: null,
};

function wrapper(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Loyalty smoke — customer attach + earn display', () => {
  beforeEach(() => {
    useCartStore.setState({
      cart: { items: [], order_type: 'dine_in' },
      lockedItemIds: [],
      attachedCustomer: null,
    });
  });

  it('shows the Customer action in the bottom bar when no customer attached', () => {
    // The attach trigger moved from the cart panel to the global action bar.
    render(wrapper(<BottomActionBar onOpenCustomerSearch={vi.fn()} />));
    expect(screen.getByRole('button', { name: /customer/i })).toBeInTheDocument();
  });

  it('shows the attached customer and the detach action after attaching a customer', () => {
    useCartStore.getState().attachCustomer(GOLD_CUSTOMER);
    render(wrapper(<ActiveOrderPanel onOpenCustomerSearch={vi.fn()} />));
    expect(screen.getByText('Loyal Gold Customer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /detach customer/i })).toBeInTheDocument();
  });

  // ADR-064 — plus de palier : le badge client ne montre que le solde.
  it('shows the points balance and no tier for the attached customer', () => {
    useCartStore.getState().attachCustomer(GOLD_CUSTOMER);
    render(wrapper(<ActiveOrderPanel onOpenCustomerSearch={vi.fn()} />));
    expect(screen.queryByText('Gold')).not.toBeInTheDocument();
    expect(screen.getByText(/2\.500 pts/)).toBeInTheDocument();
  });

  it('shows Points to earn line when items in cart and customer attached', () => {
    useCartStore.setState({
      cart: {
        items: [{ id: 'l1', product_id: 'p1', name: 'Cake', unit_price: 120000, quantity: 1, modifiers: [] }],
        order_type: 'dine_in',
      },
      lockedItemIds: [],
      attachedCustomer: GOLD_CUSTOMER,
    });
    render(wrapper(<ActiveOrderPanel onOpenCustomerSearch={vi.fn()} />));
    expect(screen.getByText(/points to earn/i)).toBeInTheDocument();
    // ADR-064 — 1 point par tranche complète de 50 000 IDR, sans multiplicateur :
    // 120 000 → 2 points, il manque 30 000 pour le troisième.
    expect(screen.getByText('2 pts')).toBeInTheDocument();
    expect(screen.getByTestId('loyalty-points-line')).toHaveTextContent(/Rp\s?30\.000\s*more for the next point/);
  });

  it('shows 0 points and what is missing on a ticket below one tranche', () => {
    useCartStore.setState({
      cart: { items: [{ id: 'l1', product_id: 'p1', name: 'Americano', unit_price: 35000, quantity: 1, modifiers: [] }], order_type: 'dine_in' },
      lockedItemIds: [],
      attachedCustomer: GOLD_CUSTOMER,
    });
    render(wrapper(<ActiveOrderPanel onOpenCustomerSearch={vi.fn()} />));
    expect(screen.getByText('0 pts')).toBeInTheDocument();
    expect(screen.getByTestId('loyalty-points-line')).toHaveTextContent(/Rp\s?15\.000\s*more for the next point/);
  });

  it('earns nothing on a ticket with a cart-level discount', () => {
    useCartStore.setState({
      cart: {
        items: [{ id: 'l1', product_id: 'p1', name: 'Cake', unit_price: 120000, quantity: 1, modifiers: [] }],
        order_type: 'dine_in',
        cartDiscount: { type: 'fixed_amount', value: 5000, amount: 5000, reason: 'regular customer' },
      },
      lockedItemIds: [],
      attachedCustomer: GOLD_CUSTOMER,
    });
    render(wrapper(<ActiveOrderPanel onOpenCustomerSearch={vi.fn()} />));
    expect(screen.getByText('0 pts')).toBeInTheDocument();
  });

  it.each([
    { type: 'retail', enabled: false, visible: false },
    { type: 'b2b', enabled: true, visible: false },
    { type: 'retail', enabled: true, visible: true },
  ])('only promises points to eligible customers ($type, enabled=$enabled)', ({ type, enabled, visible }) => {
    const category: CustomerCategory = { id: 'category-1', name: 'Regular', slug: 'regular', color: null,
      icon: null, price_modifier_type: 'retail', discount_percentage: 0,
      loyalty_enabled: enabled, points_multiplier: 1, is_default: false };
    // La projection de recherche peut contenir B2B malgré le type retail du domaine.
    const customer = { ...GOLD_CUSTOMER, customer_type: type, category } as unknown as CustomerWithCategory;
    useCartStore.setState({ cart: { items: [{ id: 'l1', product_id: 'p1', name: 'Americano',
      unit_price: 120000, quantity: 1, modifiers: [] }], order_type: 'dine_in' }, attachedCustomer: customer });
    render(wrapper(<ActiveOrderPanel />));
    if (visible) expect(screen.getByText('2 pts')).toBeInTheDocument();
    else expect(screen.queryByText(/points to earn/i)).not.toBeInTheDocument();
  });

  it('shows redemption discount line when points redeemed', () => {
    useCartStore.setState({
      cart: {
        items: [{ id: 'l1', product_id: 'p1', name: 'Cake', unit_price: 80000, quantity: 1, modifiers: [] }],
        order_type: 'dine_in',
        customerId: GOLD_CUSTOMER.id,
        loyaltyPointsToRedeem: 10,
      },
      lockedItemIds: [],
      attachedCustomer: GOLD_CUSTOMER,
    });
    render(wrapper(<ActiveOrderPanel onOpenCustomerSearch={vi.fn()} />));
    // ADR-064 — 10 points = un bon de 30 000 IDR ; total 80 000 − 30 000 = 50 000.
    expect(screen.getByText(/loyalty voucher \(10 pts\)/i)).toBeInTheDocument();
    expect(screen.getAllByText(/-Rp 30.000/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Rp 50.000/).length).toBeGreaterThan(0);
  });

  it('detachCustomer removes customer and resets loyalty points', () => {
    // Un bon ne dépasse jamais les articles : le panier doit en contenir.
    useCartStore.setState((s) => ({ cart: { ...s.cart, items: [{ id: 'l1', product_id: 'p1', name: 'Cake', unit_price: 1500000, quantity: 1, modifiers: [] }] } }));
    useCartStore.getState().attachCustomer(GOLD_CUSTOMER);
    useCartStore.getState().setRedeemPoints(500);
    expect(useCartStore.getState().cart.loyaltyPointsToRedeem).toBe(500);
    useCartStore.getState().detachCustomer();
    expect(useCartStore.getState().attachedCustomer).toBeNull();
    expect(useCartStore.getState().cart.customerId).toBeUndefined();
    expect(useCartStore.getState().cart.loyaltyPointsToRedeem).toBeUndefined();
  });

  it('redemptionAmount computed getter returns correct value', () => {
    // Un bon ne dépasse jamais les articles : le panier doit en contenir.
    useCartStore.setState((s) => ({ cart: { ...s.cart, items: [{ id: 'l1', product_id: 'p1', name: 'Cake', unit_price: 100000, quantity: 1, modifiers: [] }] } }));
    useCartStore.getState().attachCustomer(GOLD_CUSTOMER);
    useCartStore.getState().setRedeemPoints(20);
    // ADR-064 — 2 bons de 30 000 IDR (réglages par défaut, cache vide).
    expect(useCartStore.getState().redemptionAmount()).toBe(60000);
  });

  it('Use vouchers action appears in the bottom-bar More menu when customer attached', () => {
    useCartStore.setState({
      cart: {
        items: [{ id: 'l1', product_id: 'p1', name: 'Americano', unit_price: 35000, quantity: 1, modifiers: [] }],
        order_type: 'dine_in',
      },
      lockedItemIds: [],
      attachedCustomer: GOLD_CUSTOMER,
    });
    render(wrapper(<BottomActionBar onOpenCustomerSearch={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    expect(screen.getByRole('button', { name: /use vouchers/i })).toBeInTheDocument();
  });
});
