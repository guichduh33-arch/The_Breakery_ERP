// ADR-058, lot L3 — la lecture du produit ramène ses réglages de vitrine ;
// une valeur hors enum (serveur plus ancien) ne s'affiche pas inventée.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useProductDetail } from '../useProductDetail.js';

const state = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
vi.mock('@/lib/operationalProducts.js', () => ({ getOperationalProducts: () => Promise.resolve(state.rows) }));

const base = {
  id: 'p1', sku: 'CR', name: 'Croissant', category_id: 'c1', retail_price: 25000, wholesale_price: null, cost_price: 0,
  product_type: 'finished', image_url: null, current_stock: null, min_stock_threshold: 0, unit: 'pcs', is_active: true,
  is_favorite: false, description: null, visible_on_pos: true, available_for_sale: true, track_inventory: false,
  deduct_stock: true, is_semi_finished: false, target_gross_margin_pct: null, default_shelf_life_hours: null,
  is_display_item: true, is_test: false, parent_product_id: null, variant_label: null, variant_axis: null,
  variant_sort_order: 0, dispatch_stations: null, categories: null,
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => { state.rows = []; });

describe('useProductDetail — display settings', () => {
  it('maps the four display settings of the product', async () => {
    state.rows = [{ ...base, display_day_end_rule: 'freeze', display_max_age_hours: null, display_feed: 'production', display_count_mode: 'required' }];
    const { result } = renderHook(() => useProductDetail('p1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.display_settings).toEqual({ day_end_rule: 'freeze', max_age_hours: null, feed: 'production', count_mode: 'required' });
  });

  it('leaves the settings out when a value is not a known enum value', async () => {
    state.rows = [{ ...base, display_day_end_rule: 'compost', display_max_age_hours: 72, display_feed: 'manual', display_count_mode: 'optional' }];
    const { result } = renderHook(() => useProductDetail('p1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.display_settings).toBeUndefined();
  });
});
