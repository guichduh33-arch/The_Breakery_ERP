// apps/backoffice/src/features/accounting/__tests__/trial-balance.smoke.test.tsx
//
// Session 26b / Wave 4 — smoke for TrialBalancePage + CSV builder.
//   T1 — Renders balanced badge + lines from get_trial_balance_v4.
//   T2 — buildTrialBalanceCsv emits BOM + header + locale-formatted numbers.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TrialBalancePage from '@/features/accounting/pages/TrialBalancePage.js';
import { buildTrialBalanceCsv } from '@/features/accounting/components/exportTrialBalanceCsv.js';

const mockRpc = vi.fn();

const TB_PAYLOAD = {
  period: { start: '2026-05-01', end: '2026-05-31' },
  lines: [
    {
      account_id: 'a1', code: '1110', name: 'Cash', account_class: 1,
      balance_type: 'debit', total_debit: 1500000, total_credit: 0, balance: 1500000,
      opening_balance: 0,
    },
    {
      account_id: 'a2', code: '4100', name: 'Sales Revenue', account_class: 4,
      balance_type: 'credit', total_debit: 0, total_credit: 1500000, balance: 1500000,
      opening_balance: 0,
    },
  ],
  total_debit: 1500000,
  total_credit: 1500000,
  balanced: true,
  delta: 0,
};

interface RpcResult { data: unknown; error: { message: string } | null }

vi.mock('@/lib/supabase.js', () => ({
  supabase: {
    from: () => ({
      select: () => ({ is: () => ({ order: () => ({ then: (r: (v: RpcResult) => unknown) => r({ data: [], error: null }) }) }) }),
    }),
    rpc: (fn: string, args: unknown) => {
      const out = mockRpc(fn, args) as RpcResult | undefined;
      return Promise.resolve(out ?? { data: TB_PAYLOAD, error: null });
    },
  },
}));

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: () => true }),
}));

function newClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

describe('TrialBalancePage (S26b Wave 4)', () => {
  beforeEach(() => mockRpc.mockReset());

  it('T1 — renders balanced badge + 2 rows', async () => {
    mockRpc.mockReturnValueOnce({ data: TB_PAYLOAD, error: null });
    render(
      <QueryClientProvider client={newClient()}>
        <MemoryRouter>
          <TrialBalancePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.queryByTestId('tb-row-1110')).not.toBeNull();
      expect(screen.queryByTestId('tb-row-4100')).not.toBeNull();
    });
    const badge = screen.getByTestId('tb-balanced-badge');
    expect(badge.textContent).toMatch(/Balanced/i);
  });

  // Critique 2026-08-31 — la balance rendait des `<tr>` nus : on ne pouvait pas
  // aller d'un compte aux écritures qui le composent. Ce test fige les trois
  // choses qui rendent le geste utile : la route, le compte visé, ET la période
  // affichée — un lien qui perd la période renvoie l'expert-comptable sur une
  // fenêtre par défaut, donc sur d'autres chiffres que ceux qu'il vient de lire.
  it('T3 — each account code links to its general ledger, period included', async () => {
    mockRpc.mockReturnValueOnce({ data: TB_PAYLOAD, error: null });
    render(
      <QueryClientProvider client={newClient()}>
        <MemoryRouter>
          <TrialBalancePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const link = await screen.findByTestId('tb-drilldown-1110');
    const href = link.getAttribute('href') ?? '';
    expect(href).toContain('/backoffice/accounting/general-ledger');
    expect(href).toContain('account=a1');
    expect(href).toMatch(/start=\d{4}-\d{2}-\d{2}/);
    expect(href).toMatch(/end=\d{4}-\d{2}-\d{2}/);
    // Le pied de tableau porte le TOTAL : ce n'est pas un compte, il ne mène
    // nulle part et ne doit pas devenir cliquable.
    expect(screen.queryByTestId('tb-drilldown-Total')).toBeNull();
  });

  it('T2 — buildTrialBalanceCsv emits BOM + header + locale numbers', () => {
    const csv = buildTrialBalanceCsv(TB_PAYLOAD);
    // BOM
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
    // header
    // Revue F6 (M4c) : builder commun `buildCsv` — fins de ligne CRLF.
    const lines = csv.replace(/^﻿/, '').trimEnd().split('\r\n');
    // Lot F6-01 : mêmes colonnes que l'écran — opening · debit · credit · closing.
    expect(lines[0]).toBe('code,name,class,opening,debit,credit,closing');
    // First row code 1110, class Asset, opening 0, debit 1.500.000 (id-ID locale)
    expect(lines[1]).toBe('1110,Cash,Asset,0,1.500.000,0,1.500.000');
    // 1500000 formatted in id-ID uses thousand-dot separator -> "1.500.000"
    expect(lines[1]).toContain('1.500.000');
    // Total footer
    expect(lines[lines.length - 1]).toMatch(/^,TOTAL,,,1\.500\.000,1\.500\.000,$/);
  });

  // Revue F6 (M4c) — un nom de compte qui commence par `=` reste du texte.
  it('T2b — neutralises an account name that would run as a formula', () => {
    const first = TB_PAYLOAD.lines[0]!;
    const csv = buildTrialBalanceCsv({ ...TB_PAYLOAD, lines: [{ ...first, name: '=HYPERLINK("x")' }] });
    const row = csv.replace(/^﻿/, '').split('\r\n')[1] ?? '';
    expect(row.startsWith('1110,"\'=HYPERLINK(""x"")",Asset')).toBe(true);
  });

  // Lot F6-01 — la balance en quatre colonnes, l'assertion d'équilibre en
  // clair dans l'en-tête, un sous-total par classe.
  it('T4 — Opening · Debit · Credit · Closing, class subtotals, plain-language Balanced', async () => {
    mockRpc.mockReturnValueOnce({ data: TB_PAYLOAD, error: null });
    render(
      <QueryClientProvider client={newClient()}>
        <MemoryRouter>
          <TrialBalancePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByTestId('tb-row-1110');
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['Code', 'Name', 'Opening', 'Debit', 'Credit', 'Closing']);
    expect(screen.getByTestId('tb-balanced-badge').textContent)
      .toMatch(/Balanced — debits of the period .*1\.500\.000 equal credits .*1\.500\.000/);
    expect(screen.getByTestId('tb-closing-1110').textContent).toContain('1.500.000');
    expect(screen.getByTestId('tb-subtotal-1').textContent).toMatch(/Total asset/);
    expect(screen.getByTestId('tb-subtotal-4').textContent).toMatch(/Total revenue/);
  });
});
