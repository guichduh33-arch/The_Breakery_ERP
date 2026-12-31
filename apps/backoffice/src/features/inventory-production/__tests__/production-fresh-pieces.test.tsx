// ADR-079 — la saisie d'almonds demande combien de pièces viennent de la vitrine.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ProductionEntryCard } from '../components/ProductionEntryCard.js';
import { useProducibleProductsBySection } from '../hooks/useProducibleProductsBySection.js';

const api = vi.hoisted((): { rpc: ReturnType<typeof vi.fn>; tables: Record<string, unknown[]> } => ({ rpc: vi.fn(), tables: {} }));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/supabase.js', () => ({
  supabase: {
    rpc: api.rpc,
    from: (table: string) => {
      const result = Promise.resolve({ data: api.tables[table] ?? [], error: null });
      const chain: Record<string, unknown> = { then: result.then.bind(result) };
      for (const m of ['select', 'eq', 'in', 'is', 'order']) chain[m] = () => chain;
      return chain;
    },
  },
}));
vi.mock('../components/IngredientAggregatePreview.js', () => ({ IngredientAggregatePreview: () => null }));
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (select: (state: { hasPermission: () => boolean }) => unknown) => select({ hasPermission: () => true }),
}));

const material = (id: string, name: string, extra: object = {}) =>
  ({ id, name, unit: 'pcs', is_display_item: true, display_feed: 'production', deleted_at: null, ...extra });
const product = (id: string, name: string) => ({ id, sku: id.toUpperCase(), name, unit: 'pcs', product_type: 'finished' });

function wrapper({ children }: PropsWithChildren) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>;
}
async function add(name: string) {
  render(<ProductionEntryCard sectionId="s" sectionName="Viennoiserie" selectedDate={new Date('2027-01-01T08:00:00Z')} />, { wrapper });
  const search = screen.getByTestId('production-search');
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: name } });
  fireEvent.mouseDown(await screen.findByRole('option', { name: new RegExp(name) }));
}
const field = () => screen.getByLabelText('Croissant from the display for Croissant Almond');

beforeEach(() => {
  vi.clearAllMocks();
  api.rpc.mockResolvedValue({ data: { batch_number: 'B-1', production_records: [{}], fresh_uses: [] }, error: null });
  api.tables = {
    product_sections: [{ product_id: 'almond' }, { product_id: 'bread' }, { product_id: 'two' }],
    products: [product('almond', 'Croissant Almond'), product('bread', 'Bread'), product('two', 'Two bases')],
    recipes: [
      { product_id: 'almond', quantity: 1, unit: 'pcs', material: material('croissant', 'Croissant') },
      { product_id: 'almond', quantity: 0.03, unit: 'kg', material: material('cream', 'Cream', { unit: 'kg', is_display_item: false }) },
      { product_id: 'bread', quantity: 1, unit: 'pcs', material: material('manual', 'Manual', { display_feed: 'manual' }) },
      { product_id: 'two', quantity: 1, unit: 'pcs', material: material('x', 'X') },
      { product_id: 'two', quantity: 1, unit: 'pcs', material: material('y', 'Y') },
    ],
  };
});

describe('fresh pieces used by a production', () => {
  it('finds the single display product of a recipe', async () => {
    const { result } = renderHook(() => useProducibleProductsBySection('s'), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(3));
    expect(result.current.data?.map((p) => p.fresh_base)).toEqual(
      [{ id: 'croissant', name: 'Croissant', unit: 'pcs', per_unit: 1 }, null, null]);
  });

  it('requires an answer, then sends it', async () => {
    await add('Croissant Almond');
    fireEvent.change(screen.getByLabelText('Quantity for Croissant Almond'), { target: { value: '14' } });
    expect(screen.getByTestId('submit-production')).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('enter how many Croissant came from the display. Enter 0 if none.');
    fireEvent.change(field(), { target: { value: '15' } });
    expect(screen.getByRole('alert')).toHaveTextContent('at most 14 Croissant');
    expect(screen.getByTestId('submit-production')).toBeDisabled();
    fireEvent.change(field(), { target: { value: '9' } });
    fireEvent.click(screen.getByTestId('submit-production'));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(api.rpc).toHaveBeenCalledWith('record_batch_production_v15', expect.objectContaining({
      p_items: [{ product_id: 'almond', quantity_produced: 14, fresh_qty: 9 }] }));
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('accepts zero and warns when the display was already counted', async () => {
    api.rpc.mockResolvedValue({ data: { batch_number: 'B-1', production_records: [{}],
      fresh_uses: [{ product_id: 'croissant', product_name: 'Croissant', quantity: 1, applied: false }] }, error: null });
    await add('Croissant Almond');
    fireEvent.change(field(), { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('submit-production'));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('already counted')));
  });

  it('says that later changes were not saved when the server replays the first try', async () => {
    api.rpc.mockResolvedValue({ data: { batch_number: 'B-1', production_records: [{}], fresh_uses: [], idempotent_replay: true }, error: null });
    await add('Croissant Almond');
    fireEvent.change(field(), { target: { value: '1' } });
    fireEvent.click(screen.getByTestId('submit-production'));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(expect.stringContaining('B-1 was already recorded')));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('asks nothing for a product without a display base', async () => {
    await add('Bread');
    expect(screen.queryByLabelText(/from the display/)).not.toBeInTheDocument();
    expect(screen.getByTestId('submit-production')).toBeEnabled();
  });
});
