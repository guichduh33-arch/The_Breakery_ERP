// apps/backoffice/src/features/inventory-production/__tests__/ProductionPage.smoke.test.tsx
//
// Smoke tests for the redesigned station-based Production page.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { todayIsoDate } from '@breakery/utils';
import ProductionPage from '@/pages/inventory/ProductionPage.js';

let currentPerms = new Set<string>(['inventory.read', 'inventory.production.create']);
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: (p: string) => currentPerms.has(p) }),
}));

// Per-table resolver for a fully-chainable thenable mock (any filter order works).
const resolvers: Record<string, () => { data: unknown; error: unknown }> = {};

vi.mock('@/lib/supabase.js', () => {
  const methods = ['select', 'eq', 'in', 'is', 'order', 'gte', 'lte', 'limit'] as const;
  function makeChain(table: string) {
    const resolve = () => (resolvers[table] ?? (() => ({ data: [], error: null })))();
    const chain: Record<string, unknown> = {};
    for (const m of methods) chain[m] = () => chain;
    (chain as { then: unknown }).then = (onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) =>
      Promise.resolve(resolve()).then(onF, onR);
    return chain;
  }
  return {
    supabase: {
      from: (table: string) => makeChain(table),
      rpc: () => Promise.resolve({ data: null, error: null }),
    },
  };
});

const STATIONS = [
  { id: 'st-pastry', code: 'STN_PASTRY', name: 'Pastry', kind: 'production', display_order: 110 },
  { id: 'st-hot', code: 'STN_HOT_KITCHEN', name: 'Hot Kitchen', kind: 'production', display_order: 120 },
  { id: 'st-cafe', code: 'COFFEE_STATION', name: 'Coffee Station', kind: 'sales', display_order: 30 },
];

// La station active et le jour vivent dans l'URL (`useSearchParams`) : le rendu
// EXIGE un Router. `initialEntries` est ce qui permet de figer la restitution
// d'un lien partagé — c'est le sujet de deux des cas ci-dessous.
function renderPage(entry = '/backoffice/inventory/production') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <QueryClientProvider client={qc}>
        <ProductionPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('ProductionPage smoke', () => {
  beforeEach(() => {
    currentPerms = new Set(['inventory.read', 'inventory.production.create']);
    resolvers.sections = () => ({ data: STATIONS, error: null });
    resolvers.product_sections = () => ({ data: [], error: null });
    resolvers.production_records = () => ({ data: [], error: null });
    resolvers.products = () => ({ data: [], error: null });
  });

  it('shows only production-station tabs and selects the first', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByTestId('station-tab-STN_PASTRY')).toBeInTheDocument();
    });
    expect(screen.getByTestId('station-tab-STN_HOT_KITCHEN')).toBeInTheDocument();
    // Sales section must NOT appear as a production station.
    expect(screen.queryByTestId('station-tab-COFFEE_STATION')).not.toBeInTheDocument();
    // La sélection est désormais DÉRIVÉE de l'URL, plus posée par un `useEffect`
    // un cycle après le rendu : l'onglet naît courant, il n'existe plus un
    // instant à l'état non courant. L'assertion peut donc être directe — c'est
    // ce qui retire la course qui avait fait rougir la CI de la PR #414 alors
    // que la suite passait en local.
    //
    // `aria-current` et non `aria-selected` : le `role="tablist"` a été retiré
    // le 2026-08-21 (il ne contrôlait aucun `tabpanel`), et `aria-selected`
    // n'est valide que sous un rôle qui l'admet. L'attribut est ABSENT sur les
    // onglets non courants — `aria-current="false"` est du bruit pour un lecteur
    // d'écran, là où `aria-selected="false"` était porteur.
    expect(screen.getByTestId('station-tab-STN_PASTRY')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('station-tab-STN_HOT_KITCHEN')).not.toHaveAttribute('aria-current');
    // Le tablist est bien parti : plus aucun rôle de composite à panneaux.
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
  });

  it('renders exactly one <h1> — the shared page header', async () => {
    const { container } = renderPage();
    await waitFor(() => {
      expect(screen.getByTestId('station-tab-STN_PASTRY')).toBeInTheDocument();
    });
    const headings = container.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Production');
  });

  it('restores the station and the day from the URL', async () => {
    renderPage('/backoffice/inventory/production?station=st-hot&day=2026-08-14');
    await waitFor(() => {
      expect(screen.getByTestId('station-tab-STN_HOT_KITCHEN')).toHaveAttribute('aria-current', 'true');
    });
    expect(screen.getByTestId('station-tab-STN_PASTRY')).not.toHaveAttribute('aria-current');
    // Le jour se lit dans le fuseau métier, pas dans celui du poste : la chaîne
    // ISO de l'URL doit ressortir telle quelle, quel que soit le `TZ` du runner.
    expect(screen.getByTestId('production-selected-date')).toHaveTextContent('14/08/2026');
    expect(screen.queryByText('Today')).not.toBeInTheDocument();
  });

  it('falls back to the defaults on unknown station / malformed day, without crashing', async () => {
    renderPage('/backoffice/inventory/production?station=does-not-exist&day=2026-13-45');
    await waitFor(() => {
      expect(screen.getByTestId('station-tab-STN_PASTRY')).toHaveAttribute('aria-current', 'true');
    });
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByTestId('production-selected-date')).toHaveTextContent(
      todayIsoDate().split('-').reverse().join('/'),
    );
  });

  it('renders the entry card for the active station + empty production log', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText(/Production Entry/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/— Pastry/)).toBeInTheDocument();
    expect(screen.getByTestId('production-datetime')).toBeInTheDocument();
    expect(screen.getByTestId('submit-production')).toBeDisabled();
    expect(screen.getByTestId('kpi-produced')).toHaveTextContent('0');
    expect(screen.getByTestId('kpi-waste')).toHaveTextContent('0');
    expect(await screen.findByTestId('today-production-empty')).toBeInTheDocument();
  });

  // Une perte de stock existant (périmé, abîmé) n'est pas un raté de
  // production : saisie ici, elle consomme la recette au lieu de retirer le
  // produit (PROD-20261207-1884). La carte renvoie vers l'outil de perte.
  it('explains that waste is a failed batch and links to the inventory waste tool', async () => {
    renderPage();
    const note = await screen.findByTestId('production-waste-help');
    expect(note).toHaveTextContent(/failed during this production/i);
    expect(screen.getByRole('link', { name: /Inventory/i })).toHaveAttribute('href', '/backoffice/inventory');
  });

  it('day navigator shows Today and steps backward', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('Today')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Previous day/i }));
    await waitFor(() => {
      expect(screen.queryByText('Today')).not.toBeInTheDocument();
    });
  });

  // Lot 4 — les deux refus passent par le bloc « restricted » partagé, qui NOMME
  // le droit manquant. L'ancienne phrase (« You do not have permission to record
  // production. ») disait vrai sans être exploitable : elle ne donnait pas le
  // code à demander. On assertionne donc sur le code, pas sur la formule.
  // `toHaveTextContent` et non `getByText` : le code vit dans un <span> imbriqué,
  // que `getByText` ne voit pas depuis le nœud parent.
  it('blocks entry (but not the page) without inventory.production.create', async () => {
    currentPerms = new Set(['inventory.read']);
    renderPage();
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Access to recording production is restricted.',
      );
    });
    expect(screen.getByRole('status')).toHaveTextContent('inventory.production.create');
    expect(screen.queryByTestId('submit-production')).not.toBeInTheDocument();
  });

  it('blocks the whole page without inventory.read', () => {
    currentPerms = new Set();
    renderPage();
    const restricted = screen.getByRole('status');
    expect(restricted).toHaveTextContent('Access to production is restricted.');
    expect(restricted).toHaveTextContent('inventory.read');
    // Le refus de permission garde son titre : la vue rend exactement un <h1>
    // dans TOUS ses états, pas seulement quand elle a le droit de montrer.
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});
