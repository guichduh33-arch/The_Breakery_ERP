// apps/backoffice/src/pages/accounting/MappingsPage.tsx
//
// Session 13 / Phase 6.C / module 10-012 — Accounting mappings admin.
// Table of all rows in `accounting_mappings`. ADMIN+ can edit each row;
// MANAGER+ can read. Audit log row written per change via the
// `update_accounting_mapping` RPC family.

import { useMemo, useState } from 'react';
import { useAuthStore } from '@/stores/authStore.js';
import { useMappings, type MappingRow } from '@/features/accounting-mappings/hooks/useMappings.js';
import { MappingEditDialog } from '@/features/accounting-mappings/components/MappingEditDialog.js';
import { PageHeader } from '@/components/PageHeader.js';
import { Button } from '@/components/BackofficeUi.js';
import { ChevronRight } from 'lucide-react';
import { useChartOfAccounts } from '@/features/accounting/hooks/useChartOfAccounts.js';
import { AccountLedgerLink } from '@/features/accounting/components/AccountLedgerLink.js';
import { formatNumber } from '@breakery/utils';
import { SectionLabel } from '@/components/SectionLabel.js';
import { StatusChip } from '@/components/StatusChip.js';
import { QueryErrorBanner } from '@/components/QueryErrorBanner.js';
import { errorDetailText } from '@/components/errorDetailText.js';

// Lot F8-06 (audit Finance 2026-11-30) : en-tête au canon des tables Finance.
const HEAD: readonly { label: string; right: boolean; editOnly?: boolean }[] = [
  { label: 'Mapping key',  right: false },
  { label: 'Account code', right: false },
  { label: 'Account name', right: false },
  { label: 'Description',  right: false },
  { label: 'Status',       right: false },
  { label: 'Actions',      right: true, editOnly: true },
];

export default function MappingsPage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canRead   = hasPermission('accounting.read');
  const canUpdate = hasPermission('accounting.mapping.update');

  const list = useMappings();
  // Lot F2 — un mapping ne porte que le CODE ; le grand livre veut l'id.
  const accounts = useChartOfAccounts();
  const accountByCode = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.code, a])),
    [accounts.data],
  );

  const [editing, setEditing] = useState<MappingRow | undefined>(undefined);

  if (!canRead) {
    return <div className="text-text-secondary">You do not have permission to view accounting mappings.</div>;
  }

  return (
    <div className="space-y-6">
      {/* Critique 2026-08-31 — comptabilité et inventaire étaient les seuls
          domaines sans fil d'Ariane. Motif recopié d'OrdersListPage, en ligne :
          en extraire un composant partagé serait une décision d'architecture. */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-text-muted">
        <span>Finance</span>
        <ChevronRight className="h-3 w-3 text-text-inert" aria-hidden />
        <span className="text-text-secondary">Account mappings</span>
      </nav>

      <PageHeader
        // Lot F3 : titre = libellé du menu, et un sous-titre qui dit ce que
        // la page règle, sans « JE », « triggers » ni nom de table.
        title="Account mappings"
        subtitle={
          <span className="block max-w-2xl">
            Choose which account receives each kind of operation: a counter sale,
            a supplier payment, a cash deposit… Every automatic entry follows these
            rows. Each change asks for a reason and is kept in the audit log.
          </span>
        }
      />

      {list.isLoading && <div className="text-text-secondary">Loading mappings…</div>}
      {/* Lot F8-04 : un rouge nu sans issue cède la place au bandeau commun,
          avec « Try again » câblé sur la requête. */}
      {list.error && (
        <QueryErrorBanner
          detail={errorDetailText(list.error)}
          onRetry={() => { void list.refetch(); }}
          data-testid="mappings-error"
        >
          Account mappings could not be loaded — which account receives each
          automatic entry is unknown.
        </QueryErrorBanner>
      )}

      {!list.isLoading && !list.error && (
        <div className="bg-bg-elevated rounded-lg border border-border-subtle">
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Account code, account name, description and status per journal-entry mapping key</caption>
            <thead>
              <tr className="border-b border-border-subtle bg-surface-inert text-left">
                {HEAD.filter((h) => canUpdate || h.editOnly !== true).map((h) => (
                  <th key={h.label} scope="col" className={`px-4 py-2.5 font-data ${h.right ? 'text-right' : ''}`}>
                    <SectionLabel as="span" size="xs">{h.label}</SectionLabel>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.data?.map((row) => (
                <tr key={row.mapping_key} className="border-t border-border-subtle hover:bg-surface-4">
                  <td className="px-4 py-3 font-mono text-text-primary">{row.mapping_key}</td>
                  <td className="px-4 py-3">
                    <AccountLedgerLink
                      code={row.account_code}
                      accountId={accountByCode.get(row.account_code)?.id}
                      postable={accountByCode.get(row.account_code)?.is_postable ?? false}
                      data-testid={`mapping-code-${row.mapping_key}`}
                    />
                  </td>
                  <td className="px-4 py-3">{row.account_name ?? '—'}</td>
                  <td className="px-4 py-3 text-text-secondary text-xs max-w-md">
                    {row.description ?? '—'}
                  </td>
                  <td className="px-4 py-3">
                    {/* Lot F8-03 : pastilles d'état communes, fond opaque (Worst-Ground). */}
                    {row.is_active
                      ? <StatusChip tone="success">Active</StatusChip>
                      : <StatusChip tone="neutral">Inactive</StatusChip>}
                    {row.account_is_postable === false && (
                      <StatusChip tone="warning" className="ml-2">Not postable!</StatusChip>
                    )}
                  </td>
                  {canUpdate && (
                    <td className="px-4 py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(row)}
                      >
                        Edit
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
              {list.data?.length === 0 && (
                <tr>
                  <td colSpan={canUpdate ? 6 : 5} className="px-4 py-8 text-center text-text-secondary">
                    No mappings configured yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
          {/* Lot F8-06 : pied toujours rendu, avec le décompte. */}
          <div className="border-t border-border-subtle px-4 py-2">
            <span className="font-data text-xs tabular-nums text-text-muted" data-testid="mappings-count">
              {formatNumber(list.data?.length ?? 0)} {list.data?.length === 1 ? 'mapping' : 'mappings'}
            </span>
          </div>
        </div>
      )}

      <MappingEditDialog
        open={Boolean(editing)}
        initial={editing}
        onClose={() => setEditing(undefined)}
      />
    </div>
  );
}
