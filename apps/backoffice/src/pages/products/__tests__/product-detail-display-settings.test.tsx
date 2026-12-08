// ADR-058, lot L3 — la fiche produit monte les réglages de vitrine pour un
// produit ENREGISTRÉ comme produit de vitrine, et seulement pour lui.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProductDetailPage from '@/pages/products/ProductDetailPage.js';

const state = vi.hoisted((): { product: Record<string, unknown> } => ({ product: {} }));

const BASE = {
  id: 'p-1', sku: 'CR-01', name: 'Croissant', category_id: 'c-1', retail_price: 25000, wholesale_price: null,
  cost_price: 0, product_type: 'finished', image_url: null, current_stock: null, min_stock_threshold: 0, unit: 'pcs',
  is_active: true, is_favorite: false, variant_sort_order: 0, dispatch_stations: null, categories: { name: 'Pastry' },
  display_day_end_rule: 'freeze', display_max_age_hours: null, display_feed: 'production', display_count_mode: 'required',
};

vi.mock('@/lib/supabase.js', () => {
  function chain(): unknown {
    const c: Record<string, () => unknown> = {};
    c.select = () => c; c.eq = () => c; c.is = () => c; c.in = () => c;
    c.order = () => Promise.resolve({ data: [], error: null });
    c.limit = () => Promise.resolve({ data: [], error: null });
    c.maybeSingle = () => Promise.resolve({ data: null, error: null });
    return c;
  }
  return {
    supabase: {
      from: () => chain(),
      rpc: (name: string) => Promise.resolve({ data: name === 'get_operational_products_v3' ? [state.product] : [], error: null }),
    },
  };
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/backoffice/products/p-1']}>
        <Routes><Route path="/backoffice/products/:productId" element={<ProductDetailPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { state.product = { ...BASE }; });

describe('ProductDetailPage — display settings', () => {
  it('shows the display settings of a display-case product', async () => {
    state.product = { ...BASE, is_display_item: true };
    renderPage();
    expect(await screen.findByTestId('display-settings-card')).toBeInTheDocument();
    expect(screen.getByLabelText('Day-end rule')).toHaveValue('freeze');
  });

  it('does not show them for a product that is not a display-case item', async () => {
    state.product = { ...BASE, is_display_item: false };
    renderPage();
    await screen.findByText('CR-01');
    expect(screen.queryByTestId('display-settings-card')).not.toBeInTheDocument();
  });
});
