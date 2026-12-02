// apps/backoffice/src/pages/btob/B2BStatementPage.tsx
//
// Relevé de compte B2B imprimable (demande de Mamat du 2026-12-02) : un
// client, une période, ses commandes, ses règlements et ce qu'il doit encore.
//
// L'état vit dans l'URL — `customer`, `from`, `to` (YYYY-MM-DD) — pour qu'un
// lien depuis une commande ouvre directement le bon relevé et que le retour
// arrière rende la vue qu'on regardait. Période par défaut : le mois métier en
// cours (Asia/Makassar), jamais calculée dans le fuseau du navigateur.
//
// Impression : il n'existe pas de règle `@media print` globale qui masque le
// shell du back-office. La page pose donc la sienne, active seulement tant
// qu'elle est montée : tout est masqué sauf le document.

import { useCallback, useEffect, useState, type JSX } from 'react';
import { flushSync } from 'react-dom';
import { Printer } from 'lucide-react';
import { Input, Select } from '@breakery/ui';
import { EmptyState } from '@/components/BackofficeUi.js';
import { PageHeader } from '@/components/PageHeader.js';
import { Breadcrumb } from '@/components/Breadcrumb.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { TOOLBAR_BTN_PRIMARY } from '@/components/toolbarButton.js';
import { useListParams } from '@/hooks/useListParams.js';
import { useB2bCustomers } from '@/features/btob/hooks/useB2bCustomers.js';
import {
  isIsoDay,
  resolveStatementPeriod,
  useB2bStatement,
} from '@/features/btob/hooks/useB2bStatement.js';
import { B2bStatementPrintView } from '@/features/btob/components/B2bStatementPrintView.js';

// Seul le document s'imprime : le shell (navigation, en-tête, filtres) reste à
// l'écran. `visibility` plutôt que `display` pour ne pas toucher au shell.
const PRINT_ONLY_DOCUMENT_CSS = `
@media print {
  body * { visibility: hidden; }
  [data-print-root], [data-print-root] * { visibility: visible; }
  [data-print-root] { position: absolute; left: 0; top: 0; width: 100%; }
}`;

export default function B2BStatementPage(): JSX.Element {
  const [params, patchParams] = useListParams();
  const customerId = params.get('customer') ?? '';
  const period = resolveStatementPeriod(params.get('from'), params.get('to'));
  // L'instant d'impression porté par la feuille : rafraîchi au clic Print ET
  // sur `beforeprint` (Ctrl+P, menu du navigateur). `flushSync` force le rendu
  // avant que le navigateur ne fige la page pour l'impression.
  const [printedAt, setPrintedAt] = useState<Date>(() => new Date());
  const stampPrintTime = useCallback((): void => {
    flushSync(() => { setPrintedAt(new Date()); });
  }, []);
  useEffect(() => {
    window.addEventListener('beforeprint', stampPrintTime);
    return () => { window.removeEventListener('beforeprint', stampPrintTime); };
  }, [stampPrintTime]);

  const customers = useB2bCustomers();
  const statement = useB2bStatement(customerId === '' ? null : customerId, period);

  const options = customers.data ?? [];
  // Un client absent de la liste (fiche supprimée, lien ancien) reste
  // sélectionné plutôt que de basculer en silence sur un autre.
  const knownCustomer = customerId === '' || options.some((c) => c.id === customerId);

  const setDate = (key: 'from' | 'to', value: string): void => {
    patchParams({ [key]: isIsoDay(value) ? value : null });
  };

  // Après un refetch en échec, React Query garde l'ancien `data` ET pose
  // `error` : la bannière promet « rien plutôt qu'incomplet », donc une erreur
  // masque le document et coupe l'impression, même avec des données en cache.
  const failed = statement.error !== null;
  const data = failed ? undefined : statement.data;
  const canPrint = customerId !== '' && data !== undefined && data.customer !== null;

  return (
    <div className="flex flex-col gap-[13px]">
      <style>{PRINT_ONLY_DOCUMENT_CSS}</style>
      <div className="print:hidden flex flex-col gap-[13px]">
        <Breadcrumb items={[
          { label: 'Sales' },
          { label: 'B2B wholesale', to: '/backoffice/b2b' },
          { label: 'Statement' },
        ]} />

        <PageHeader
          title="B2B statement"
          subtitle="Orders, payments and balance due for one customer over a period."
          actions={
            <button
              type="button"
              className={TOOLBAR_BTN_PRIMARY}
              disabled={!canPrint}
              onClick={() => { stampPrintTime(); window.print(); }}
            >
              <Printer className="h-3.5 w-3.5" aria-hidden /> Print
            </button>
          }
        />

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="b2b-statement-customer" className="text-xs text-text-secondary">Customer</label>
            <Select
              id="b2b-statement-customer"
              value={customerId}
              onChange={(e) => { patchParams({ customer: e.target.value || null }); }}
              className="h-9 w-72"
              disabled={customers.isLoading}
            >
              <option value="">{customers.isLoading ? 'Loading customers…' : 'Select a B2B customer'}</option>
              {!knownCustomer && <option value={customerId}>Selected customer</option>}
              {options.map((c) => (
                <option key={c.id} value={c.id}>{c.b2b_company_name ?? c.name}</option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="b2b-statement-from" className="text-xs text-text-secondary">From</label>
            <Input
              id="b2b-statement-from"
              type="date" lang="id-ID"
              value={period.from}
              max={period.to}
              onChange={(e) => { setDate('from', e.target.value); }}
              className="h-9 w-40"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="b2b-statement-to" className="text-xs text-text-secondary">To</label>
            <Input
              id="b2b-statement-to"
              type="date" lang="id-ID"
              value={period.to}
              min={period.from}
              onChange={(e) => { setDate('to', e.target.value); }}
              className="h-9 w-40"
            />
          </div>
        </div>

        {customers.error !== null && (
          <QueryErrorBanner onRetry={() => { void customers.refetch(); }}>
            The customer list could not be loaded.
          </QueryErrorBanner>
        )}
        {failed && (
          <QueryErrorBanner onRetry={() => { void statement.refetch(); }} data-testid="b2b-statement-error">
            The statement could not be loaded. Nothing is shown rather than incomplete figures.
          </QueryErrorBanner>
        )}
      </div>

      {customerId === '' ? (
        <EmptyState
          title="Choose a customer"
          description="Pick a B2B customer and a period to see their orders, payments and balance due."
          size="md"
        />
      ) : failed ? null : statement.isLoading ? (
        <p className="text-sm text-text-secondary" role="status">Loading statement…</p>
      ) : data?.customer === null ? (
        <EmptyState
          title="B2B customer not found"
          description="This customer does not exist, is not a B2B customer, or you do not have access."
          size="md"
        />
      ) : data !== undefined ? (
        <div data-print-root>
          <B2bStatementPrintView statement={data} period={period} printedAt={printedAt} />
        </div>
      ) : null}
    </div>
  );
}
