import { useReceiptJobs } from '@/services/print/receiptJobs';
// apps/pos/src/features/payment/__tests__/receipt-wifi-code.smoke.test.tsx
//
// ADR-072 — une vente payée confirmée par le serveur porte le code Wi-Fi client
// réservé pour elle ; une vente hors ligne ou en attente de règlement n'en
// réserve aucun. Harnais repris de receipt-template-applied.smoke.test.tsx.

/// <reference types="@testing-library/jest-dom" />
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useCartStore } from '@/stores/cartStore';
import { useAuthStore } from '@/stores/authStore';
import {
  getMockPrintBuffer,
  clearMockPrintBuffer,
} from '@/services/print/printService';
import type { ReceiptPayload } from '@/services/print/printService';
import type { SuccessModalProps } from '../SuccessModal';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  Toaster: () => null,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'tok' } } }) } },
  supabaseUrl: 'http://localhost:54321',
}));

const claimWifiVoucher = vi.fn<(orderId: string | undefined) => Promise<unknown>>();
vi.mock('../wifiVoucher', () => ({ claimWifiVoucher: (orderId: string | undefined) => claimWifiVoucher(orderId) }));

vi.mock('@/features/cart/hooks/useStationPrinters', () => ({
  useStationPrinters: () => ({
    data: new Map([['cashier', { ip_address: '192.168.1.10', port: 9100, name: 'Cashier' }]]),
  }),
}));

vi.mock('@/features/settings/hooks/useReceiptTemplate', () => ({
  useReceiptTemplate: () => ({
    template: {
      header: 'Lombok, Indonesia\nOpen 7am — 7pm',
      footer: 'Terima kasih!\nWiFi: breakery-guest',
      show_qr: true,
      show_logo: true,
      paper_size: '80mm',
    },
    isLoading: false,
  }),
}));
vi.mock('@/features/settings/hooks/useBusinessIdentity', () => ({
  useBusinessIdentity: () => ({
    name: 'The Breakery',
    address: 'Kuta, Lombok Tengah',
    phone: '+62-370-000000',
    taxId: '01.234.567.8-901.000',
    isLoading: false,
  }),
}));
vi.mock('@/features/settings/hooks/useOrgDisplaySettings', () => ({
  useOrgDisplaySettings: () => ({
    displayFooterMessage: '',
    displaySlogan: '',
    autoPrint: true,
    autoOpenDrawer: true,
    isLoading: false,
  }),
}));

const originalFetch = globalThis.fetch;

function withQuery(node: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{node}</QueryClientProvider>;
}

function buildProps(): SuccessModalProps {
  return {
    open: true,
    orderNumber: 'ORD-778',
    total: 25_000,
    changeGiven: 0,
    pointsEarned: 0,
    cashReceived: 25_000,
    cashierName: 'Test Cashier',
    cart: {
      items: [
        { id: 'line-1', product_id: 'p1', name: 'Espresso', unit_price: 25_000, quantity: 1, modifiers: [] },
      ],
      order_type: 'dine_in',
    },
    paymentMethod: 'cash',
    onNewOrder: vi.fn(),
  };
}

describe('SuccessModal — Wi-Fi code on the receipt (ADR-072)', () => {
  beforeEach(() => {
    useReceiptJobs.setState({ jobs: [] });
    claimWifiVoucher.mockReset();
    vi.stubEnv('VITE_PRINT_MOCK', '1');
    clearMockPrintBuffer();
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    useCartStore.setState({
      cart: { items: [], order_type: 'dine_in' },
      printedItemIds: [],
      lockedItemIds: [],
      attachedCustomer: null,
      pickedUpOrderId: null,
      appliedPromotions: [],
      dismissedPromotionIds: new Set<string>(),
      isOffline: false,
    });
    useAuthStore.setState({
      user: { id: 'u1', full_name: 'Tester', role_code: 'CASHIER', employee_code: 'EMP1' },
      sessionToken: 'tok',
      permissions: [],
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  it('prints the code reserved for a server-confirmed paid order', async () => {
    claimWifiVoucher.mockResolvedValue({ ssid: 'the breakery', code: 'K7P2M9' });
    const { SuccessModal } = await import('../SuccessModal');
    render(withQuery(<SuccessModal {...buildProps()} orderId="order-uuid-1" />));
    await waitFor(() => {
      expect(getMockPrintBuffer().some((e) => e.kind === 'receipt')).toBe(true);
    });
    const payload = getMockPrintBuffer().find((e) => e.kind === 'receipt')!.payload as ReceiptPayload;
    expect(claimWifiVoucher).toHaveBeenCalledWith('order-uuid-1');
    expect(payload.wifi).toEqual({ ssid: 'the breakery', code: 'K7P2M9' });
  });

  it('prints without a code when none could be reserved', async () => {
    claimWifiVoucher.mockResolvedValue(null);
    const { SuccessModal } = await import('../SuccessModal');
    render(withQuery(<SuccessModal {...buildProps()} orderId="order-uuid-2" />));
    await waitFor(() => {
      expect(getMockPrintBuffer().some((e) => e.kind === 'receipt')).toBe(true);
    });
    const payload = getMockPrintBuffer().find((e) => e.kind === 'receipt')!.payload as ReceiptPayload;
    expect(payload.wifi).toBeUndefined();
  });

  it('reserves no code for an offline sale', async () => {
    const { SuccessModal } = await import('../SuccessModal');
    render(withQuery(<SuccessModal {...buildProps()} orderId="order-uuid-3" offline />));
    await waitFor(() => {
      expect(getMockPrintBuffer().some((e) => e.kind === 'receipt')).toBe(true);
    });
    const payload = getMockPrintBuffer().find((e) => e.kind === 'receipt')!.payload as ReceiptPayload;
    expect(claimWifiVoucher).not.toHaveBeenCalled();
    expect(payload.wifi).toBeUndefined();
  });
});
