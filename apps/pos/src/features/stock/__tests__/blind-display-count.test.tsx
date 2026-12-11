// ADR-058 (spécification 058x, sections 6.1 à 6.6) — écran de comptage aveugle
// choisi par l'interrupteur, écarts après l'envoi, remarques dues et reprise.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DisplayCountModal } from '../components/DisplayCountModal';
import { blindCountItems, countableProducts } from '../components/BlindDisplayCountModal';
import type { POSStockProductRow } from '../hooks/usePOSStockProducts';
import { useAuthStore } from '@/stores/authStore';
import { useShiftStore } from '@/stores/shiftStore';

interface RpcResult { data: unknown; error: { message: string; code?: string } | null }
interface Api {
  rpc: ReturnType<typeof vi.fn<(name: string, args?: Record<string, unknown>) => Promise<RpcResult>>>;
  active: boolean;
  recorded: unknown;
  loseNextSubmit: boolean;
}
const api = vi.hoisted((): Api => ({
  rpc: vi.fn<(name: string, args?: Record<string, unknown>) => Promise<RpcResult>>(),
  active: true,
  recorded: null,
  loseNextSubmit: false,
}));
vi.mock('@/lib/supabase', () => ({
  supabaseUrl: 'https://ikcyvlovptebroadgtvd.supabase.co',
  supabase: {
    rpc: api.rpc,
    from: (table: string) => ({
      select: () => ({ limit: () => ({ maybeSingle: () => Promise.resolve(table === 'business_config'
        ? { data: { display_count_blocks_close: api.active }, error: null }
        : { data: null, error: { message: 'unexpected table' } }) }) }),
    }),
  },
}));

const profile = '11111111-1111-4111-8111-111111111111';
const croissant = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const opera = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const bun = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const closingId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function catalogueRow(id: string, name: string, mode: string, rule: string) {
  return { id, name, sku: name.toUpperCase(), unit: 'pcs', is_active: true, is_display_item: true, current_stock: null,
    is_sellable: true, display_stock: { quantity: 888 }, categories: null, category_id: null, min_stock_threshold: 0,
    retail_price: 10000, display_feed: 'production', display_count_mode: mode, display_day_end_rule: rule };
}
const submitResult = {
  closing_id: closingId, business_day: '2026-12-06', revision: 1, complete: false, idempotent_replay: false,
  items: [{ product_id: croissant, product_name: 'Croissant', missing_qty: 2, rule_waste_qty: 0, rule_waste_reason: null,
    remark_required: true, remark_recorded: false }],
};

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}><DisplayCountModal onClose={vi.fn()} /></QueryClientProvider>);
}

beforeEach(() => {
  api.active = true;
  api.recorded = null;
  api.loseNextSubmit = false;
  api.rpc.mockReset();
  useAuthStore.setState({ user: { id: profile, full_name: 'Cashier', employee_code: 'C', role_code: 'CASHIER' },
    permissions: ['display.count'], sessionToken: 'session', isAuthenticated: true, isLocked: false, cloudValidated: true });
  // Shift ouvert le 6 décembre à 22 h WITA : le jour métier du comptage est le 6 (6.1).
  useShiftStore.setState({ current: { id: 'shift-1', opened_at: '2026-12-06T14:00:00Z', opening_cash: 0 } });
  api.rpc.mockImplementation((name: string) => {
    if (name === 'get_operational_products_v4') return Promise.resolve({ data: [
      catalogueRow(croissant, 'Croissant', 'required', 'freeze'),
      catalogueRow(opera, 'Opera', 'optional', 'keep'),
      catalogueRow(bun, 'Burger bun', 'excluded', 'keep'),
    ], error: null });
    if (name === 'get_display_day_closing_v3') return Promise.resolve({ data: api.recorded, error: null });
    if (name === 'submit_display_day_closing_v4') {
      api.recorded = { closing_id: closingId, business_day: '2026-12-06', complete: false, is_owner: false,
        remarks_due: [{ product_id: croissant, product_name: 'Croissant', unit: 'pcs', missing_qty: 2 }] };
      if (api.loseNextSubmit) { api.loseNextSubmit = false; return Promise.resolve({ data: null, error: { message: 'Failed to fetch' } }); }
      return Promise.resolve({ data: submitResult, error: null });
    }
    if (name === 'submit_display_count_remarks_v1') {
      api.recorded = { closing_id: closingId, business_day: '2026-12-06', complete: true, is_owner: false, remarks_due: [] };
      return Promise.resolve({ data: { closing_id: closingId, business_day: '2026-12-06', recorded: 1, complete: true, idempotent_replay: false }, error: null });
    }
    return Promise.reject(new Error(`Unexpected rpc ${name}`));
  });
});

describe('Blind display count (ADR-058)', () => {
  it('serves the old count screen while the switch is off', async () => {
    api.active = false;
    mount();
    expect(await screen.findByLabelText('Waste — Croissant')).toBeInTheDocument();
    expect(api.rpc).not.toHaveBeenCalledWith('get_display_day_closing_v3', expect.anything());
  });

  it('lists required and optional products, hides excluded ones and never shows a quantity', async () => {
    mount();
    const croissantInput = await screen.findByLabelText('Pieces present — Croissant');
    expect(croissantInput).toHaveValue(null);
    expect(screen.getByLabelText('Pieces present (optional) — Opera')).toBeInTheDocument();
    expect(screen.queryByText(/Burger bun/)).not.toBeInTheDocument();
    expect(screen.getByText(/Put in the freezer/)).toBeInTheDocument();
    expect(screen.getByText(/Declare pieces older than 72 h as waste/)).toBeInTheDocument();
    expect(screen.queryByText('888')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Waste —/)).not.toBeInTheDocument();
    expect(screen.getByText(/Business day 2026-12-06/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record end-of-day count' })).toBeDisabled();
  });

  it('sends required rows and filled optional rows, then shows variances and records remarks', async () => {
    mount();
    fireEvent.change(await screen.findByLabelText('Pieces present — Croissant'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record end-of-day count' }));
    await screen.findByLabelText('Count variances');
    const submit = api.rpc.mock.calls.find(([name]) => name === 'submit_display_day_closing_v4')?.[1];
    expect(submit).toMatchObject({ p_business_day: '2026-12-06', p_items: [{ product_id: croissant, remaining_qty: 3 }] });
    expect(typeof submit?.p_idempotency_key).toBe('string');
    expect(within(screen.getByLabelText('Count variances')).getByText('Missing pieces: 2')).toBeInTheDocument();

    const record = screen.getByRole('button', { name: 'Record remarks' });
    expect(record).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reason — Croissant'), { target: { value: 'damaged' } });
    fireEvent.change(screen.getByLabelText('Note (required) — Croissant'), { target: { value: 'ab' } });
    expect(record).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Note (required) — Croissant'), { target: { value: '  Dropped tray  ' } });
    fireEvent.click(record);
    expect(await screen.findByText('Remarks recorded. The display count is complete.')).toBeInTheDocument();
    const remarks = api.rpc.mock.calls.find(([name]) => name === 'submit_display_count_remarks_v1')?.[1];
    expect(remarks).toMatchObject({ p_business_day: '2026-12-06',
      p_remarks: [{ product_id: croissant, waste_reason: 'damaged', note: 'Dropped tray' }] });
  });

  it('retries a lost submit with the same idempotency key', async () => {
    api.loseNextSubmit = true;
    mount();
    fireEvent.change(await screen.findByLabelText('Pieces present — Croissant'), { target: { value: '3' } });
    // La lecture du jour est rechargée après l'échec : on la neutralise pour
    // rejouer la même saisie, comme une réponse perdue avant l'écriture.
    const original = api.rpc.getMockImplementation()!;
    api.rpc.mockImplementation((name: string, args?: Record<string, unknown>) =>
      name === 'get_display_day_closing_v3' ? Promise.resolve({ data: null, error: null }) : original(name, args));
    fireEvent.click(screen.getByRole('button', { name: 'Record end-of-day count' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('retry the same count');
    fireEvent.click(screen.getByRole('button', { name: 'Record end-of-day count' }));
    await screen.findByLabelText('Count variances');
    const keys = api.rpc.mock.calls.filter(([name]) => name === 'submit_display_day_closing_v4')
      .map(([, args]) => args?.p_idempotency_key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('lets another cashier finish the remarks of a recorded count', async () => {
    api.recorded = { closing_id: closingId, business_day: '2026-12-06', complete: false, is_owner: false,
      remarks_due: [{ product_id: croissant, product_name: 'Croissant', unit: 'pcs', missing_qty: 2 }] };
    mount();
    expect(await screen.findByLabelText('Reason — Croissant')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Pieces present/)).not.toBeInTheDocument();
    expect(screen.getByText(/2 missing/)).toBeInTheDocument();
  });
});

describe('blind count helpers', () => {
  const base = { sku: 'S', unit: 'pcs', image_url: null, display_stock: null, display_feed: 'production' as const,
    min_stock_threshold: 0, retail_price: 0, category_id: '', category_name: '', category_slug: '' };
  const rows: POSStockProductRow[] = [
    { ...base, id: 'r', name: 'R', display_count_mode: 'required', display_day_end_rule: 'discard' },
    { ...base, id: 'o', name: 'O', display_count_mode: 'optional', display_day_end_rule: 'keep' },
    { ...base, id: 'x', name: 'X', display_count_mode: 'excluded', display_day_end_rule: 'keep' },
  ];
  it('drops excluded products from the count', () => {
    expect(countableProducts(rows).map((row) => row.id)).toEqual(['r', 'o']);
  });
  it('requires every required product and skips an empty optional one', () => {
    const countable = countableProducts(rows);
    expect(blindCountItems(countable, { o: '2' })).toBeNull();
    expect(blindCountItems(countable, { r: '0' })).toEqual([{ product_id: 'r', remaining_qty: 0 }]);
    expect(blindCountItems(countable, { r: '1', o: '2' })).toEqual([
      { product_id: 'r', remaining_qty: 1 }, { product_id: 'o', remaining_qty: 2 }]);
    expect(blindCountItems(countable, { r: '0.0001' })).toBeNull();
  });
});
