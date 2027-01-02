/// <reference types="@testing-library/jest-dom" />
// À la caisse, des options impossibles à charger doivent se voir et se relancer.
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProductTapHandler } from '../ProductTapHandler';

const mocks = vi.hoisted(() => ({
  refetch: vi.fn(), add: vi.fn(),
  product: { id: 'p1', sku: 'P', name: 'Latte', category_id: 'c', retail_price: 30000, wholesale_price: null, product_type: 'finished', image_url: null, current_stock: 1, is_active: true, is_favorite: false, parent_product_id: null, has_variants: false },
}));
vi.mock('../ProductGrid', () => ({
  ProductGrid: ({ onSelect }: { onSelect: (p: unknown) => void }) => <button type="button" onClick={() => onSelect(mocks.product)}>tile</button>,
}));
vi.mock('../hooks/useProductModifiers', () => ({
  useProductModifiers: ({ enabled }: { enabled: boolean }) => ({ data: undefined, isSuccess: false, isError: enabled, refetch: mocks.refetch }),
}));
vi.mock('@/features/cart/VariantSelectModal', () => ({ VariantSelectModal: () => null }));
vi.mock('@/features/combos/components/ComboConfigModal', () => ({ ComboConfigModal: () => null }));
vi.mock('@/features/customerCategories/hooks/useCustomerProductPrice', () => ({ useCustomerProductPrice: () => vi.fn() }));
vi.mock('@/stores/cartStore', () => ({
  useCartStore: (selector: (s: unknown) => unknown) => selector({ add: mocks.add, addCombo: vi.fn() }),
}));

afterEach(cleanup);

it('shows the failure with Retry, and adds nothing', async () => {
  render(<ProductTapHandler selectedSlug={null} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('tile'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load product options');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(mocks.refetch).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(mocks.add).not.toHaveBeenCalled();
});
